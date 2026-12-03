'use client';

/** Full event editor dialog, including the scheduling assistant. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Lock, MapPin, Repeat, Users, Video, X, CalendarSearch, Clock, AlignLeft, Tag, Bell } from 'lucide-react';
import {
  WEEKDAY_CODES,
  describeCalendarError,
  generateMeetUrl,
  getAvailability,
  isValidEmail,
  suggestAttendees,
  type Attendee,
  type AttendeeSuggestion,
  type Availability,
  type Calendar,
  type CalendarEvent,
  type CalendarPrefs,
  type EventInput,
  type Recurrence,
  type RecurrenceFreq,
  type ShowAs,
  type WeekdayCode,
} from '@/lib/api-calendar';
import {
  DAY_NAMES,
  addDays,
  colorVar,
  dayKey,
  describeRecurrence,
  detectPreset,
  fmtDate,
  fmtDuration,
  fmtTime,
  listTimeZones,
  parseDayKey,
  parseHHMM,
  presetRecurrence,
  utcToZoned,
  weekdayCode,
  weekdayNarrow,
  zonedToUtc,
  type RepeatPreset,
} from './cal-utils';
import { Modal } from './cal-ui';
import { RsvpIcon } from './EventPeek';

export interface EditorDraft {
  /** Existing event, when editing. */
  event?: CalendarEvent;
  /** For an occurrence of a series being edited as "this event". */
  occurrenceStart?: Date;
  occurrenceEnd?: Date;
  start: Date;
  end: Date;
  isAllDay: boolean;
  calendarId: string;
  title?: string;
  /** "this" edits cannot change recurrence. */
  scope?: 'this' | 'all';
  /** Start with a QuantMail Meet link. */
  online?: boolean;
}

interface EventEditorProps {
  draft: EditorDraft;
  calendars: Calendar[];
  prefs: CalendarPrefs;
  ownerEmail: string;
  onClose: () => void;
  onSave: (input: EventInput) => Promise<void>;
  onDelete?: () => void;
  onEmailAttendees?: (attendees: Attendee[], title: string) => void;
}

const REMINDERS: { value: string; label: string }[] = [
  { value: 'none', label: 'Don\u2019t remind me' },
  { value: '0', label: 'At time of event' },
  { value: '5', label: '5 minutes before' },
  { value: '15', label: '15 minutes before' },
  { value: '30', label: '30 minutes before' },
  { value: '60', label: '1 hour before' },
  { value: '120', label: '2 hours before' },
  { value: '1440', label: '1 day before' },
  { value: '10080', label: '1 week before' },
];

const SHOW_AS: { value: ShowAs; label: string }[] = [
  { value: 'free', label: 'Free' },
  { value: 'tentative', label: 'Tentative' },
  { value: 'busy', label: 'Busy' },
  { value: 'oof', label: 'Away' },
  { value: 'workingElsewhere', label: 'Working elsewhere' },
];

const CATEGORY_SUGGESTIONS = ['Work', 'Personal', 'Travel', 'Focus', 'Important', 'Family'];

const TIME_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4);
  const m = (i % 4) * 15;
  const v = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return { value: v, label: fmtTime(new Date(2000, 0, 1, h, m)) };
});

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const has = TIME_OPTIONS.some((o) => o.value === value);
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!has ? <option value={value}>{fmtTime(new Date(2000, 0, 1, Math.floor(parseHHMM(value) / 60), parseHHMM(value) % 60))}</option> : null}
      {TIME_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Attendee input with chips and contact autocomplete. */
function AttendeePicker({ value, onChange, ownerEmail }: { value: Attendee[]; onChange: (v: Attendee[]) => void; ownerEmail: string }) {
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<AttendeeSuggestion[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const reqId = useRef(0);

  useEffect(() => {
    const q = text.trim();
    if (q.length < 1) {
      setSuggestions([]);
      return;
    }
    const id = ++reqId.current;
    const t = window.setTimeout(() => {
      suggestAttendees(q)
        .then((list) => {
          if (id !== reqId.current) return;
          const taken = new Set(value.map((a) => a.email.toLowerCase()));
          setSuggestions(list.filter((s) => !taken.has(s.email.toLowerCase())));
          setActive(0);
        })
        .catch(() => {
          if (id === reqId.current) setSuggestions([]);
        });
    }, 180);
    return () => window.clearTimeout(t);
  }, [text, value]);

  const add = (email: string, name?: string) => {
    const e = email.trim().replace(/^<|>$/g, '');
    if (!isValidEmail(e)) {
      setError(`\u201c${e}\u201d isn\u2019t a valid email address.`);
      return false;
    }
    if (e.toLowerCase() === ownerEmail.trim().toLowerCase()) {
      setText('');
      return true;
    }
    if (value.some((a) => a.email.toLowerCase() === e.toLowerCase())) {
      setText('');
      return true;
    }
    if (value.length >= 200) {
      setError('An event can have up to 200 attendees.');
      return false;
    }
    onChange([...value, { email: e, name: name?.trim() || undefined, type: 'required', response: 'none' }]);
    setText('');
    setSuggestions([]);
    setError(null);
    return true;
  };

  const commitText = () => {
    const parts = text.split(/[,;\s]+/).filter(Boolean);
    for (const p of parts) if (!add(p)) return;
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' && suggestions.length) {
      e.preventDefault();
      setActive((a) => (a + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp' && suggestions.length) {
      e.preventDefault();
      setActive((a) => (a - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === 'Enter' || e.key === ',' || e.key === ';' || e.key === 'Tab') {
      if (!text.trim()) return;
      e.preventDefault();
      const s = suggestions[active];
      if (s && e.key !== ',' && e.key !== ';') add(s.email, s.name);
      else commitText();
    } else if (e.key === 'Backspace' && !text && value.length) {
      onChange(value.slice(0, -1));
    } else if (e.key === 'Escape' && suggestions.length) {
      e.stopPropagation();
      setSuggestions([]);
    }
  };

  return (
    <div className="qm-cal-attendees">
      <div className="qm-cal-chips-input">
        {value.map((a) => (
          <span key={a.email} className={`qm-cal-person-chip ${a.type === 'optional' ? 'optional' : ''}`} title={a.email}>
            <RsvpIcon r={a.response} />
            <span>{a.name || a.email}</span>
            <button
              type="button"
              className="qm-cal-chip-toggle"
              onClick={() => onChange(value.map((x) => (x.email === a.email ? { ...x, type: x.type === 'optional' ? 'required' : 'optional' } : x)))}
              title={a.type === 'optional' ? 'Make required' : 'Make optional'}
            >
              {a.type === 'optional' ? 'Optional' : 'Required'}
            </button>
            <button type="button" aria-label={`Remove ${a.email}`} onClick={() => onChange(value.filter((x) => x.email !== a.email))}>
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          value={text}
          placeholder={value.length ? '' : 'Invite attendees'}
          aria-label="Invite attendees"
          aria-autocomplete="list"
          aria-expanded={suggestions.length > 0}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={onKey}
          onBlur={() => {
            window.setTimeout(() => {
              if (text.trim() && isValidEmail(text.trim())) add(text.trim());
              setSuggestions([]);
            }, 150);
          }}
        />
      </div>
      {suggestions.length ? (
        <ul className="qm-cal-suggest" role="listbox">
          {suggestions.map((s, i) => (
            <li key={s.email}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(s.email, s.name);
                }}
              >
                <span className="qm-cal-avatar" aria-hidden>
                  {(s.name || s.email).slice(0, 1).toUpperCase()}
                </span>
                <span className="qm-cal-suggest-text">
                  <span>{s.name || s.email}</span>
                  {s.name ? <span className="qm-cal-muted">{s.email}</span> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? (
        <p className="qm-cal-form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function CustomRepeat({ value, onChange, startDate }: { value: Recurrence; onChange: (r: Recurrence) => void; startDate: Date }) {
  const endMode: 'never' | 'until' | 'count' = value.count ? 'count' : value.until ? 'until' : 'never';
  return (
    <div className="qm-cal-custom-repeat">
      <div className="qm-cal-inline">
        <span>Repeat every</span>
        <input
          type="number"
          min={1}
          max={99}
          value={value.interval}
          aria-label="Interval"
          onChange={(e) => onChange({ ...value, interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
        />
        <select
          aria-label="Frequency"
          value={value.freq}
          onChange={(e) => {
            const freq = e.target.value as RecurrenceFreq;
            onChange({
              freq,
              interval: value.interval,
              count: value.count,
              until: value.until,
              byDay: freq === 'WEEKLY' ? (value.byDay?.length ? value.byDay : [weekdayCode(startDate)]) : undefined,
              byMonthDay: freq === 'MONTHLY' ? startDate.getDate() : undefined,
            });
          }}
        >
          <option value="DAILY">{value.interval > 1 ? 'days' : 'day'}</option>
          <option value="WEEKLY">{value.interval > 1 ? 'weeks' : 'week'}</option>
          <option value="MONTHLY">{value.interval > 1 ? 'months' : 'month'}</option>
          <option value="YEARLY">{value.interval > 1 ? 'years' : 'year'}</option>
        </select>
      </div>
      {value.freq === 'WEEKLY' ? (
        <div className="qm-cal-weekdays" role="group" aria-label="Days of week">
          {WEEKDAY_CODES.map((c: WeekdayCode) => {
            const on = value.byDay?.includes(c) ?? false;
            return (
              <button
                key={c}
                type="button"
                aria-pressed={on}
                className={on ? 'on' : ''}
                onClick={() => {
                  const set = new Set(value.byDay ?? []);
                  if (on) set.delete(c);
                  else set.add(c);
                  const byDay = WEEKDAY_CODES.filter((x) => set.has(x));
                  onChange({ ...value, byDay: byDay.length ? byDay : [weekdayCode(startDate)] });
                }}
              >
                {weekdayNarrow(DAY_NAMES[c])}
              </button>
            );
          })}
        </div>
      ) : null}
      {value.freq === 'MONTHLY' ? (
        <div className="qm-cal-inline">
          <span>On day</span>
          <input
            type="number"
            min={1}
            max={31}
            value={value.byMonthDay ?? startDate.getDate()}
            aria-label="Day of month"
            onChange={(e) => onChange({ ...value, byMonthDay: Math.max(1, Math.min(31, Number(e.target.value) || 1)) })}
          />
        </div>
      ) : null}
      <div className="qm-cal-inline">
        <span>Ends</span>
        <select
          aria-label="Ends"
          value={endMode}
          onChange={(e) => {
            const m = e.target.value;
            if (m === 'never') onChange({ ...value, count: undefined, until: undefined });
            else if (m === 'count') onChange({ ...value, count: 10, until: undefined });
            else onChange({ ...value, count: undefined, until: addDays(startDate, 90).toISOString() });
          }}
        >
          <option value="never">Never</option>
          <option value="until">On date</option>
          <option value="count">After</option>
        </select>
        {endMode === 'until' && value.until ? (
          <input
            type="date"
            aria-label="End date"
            value={dayKey(new Date(value.until))}
            min={dayKey(startDate)}
            onChange={(e) => {
              if (!e.target.value) return;
              const d = parseDayKey(e.target.value);
              d.setHours(23, 59, 59, 0);
              onChange({ ...value, until: d.toISOString() });
            }}
          />
        ) : null}
        {endMode === 'count' ? (
          <>
            <input
              type="number"
              min={1}
              max={999}
              aria-label="Occurrences"
              value={value.count ?? 10}
              onChange={(e) => onChange({ ...value, count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })}
            />
            <span>occurrences</span>
          </>
        ) : null}
      </div>
      <p className="qm-cal-muted">{describeRecurrence(value)}</p>
    </div>
  );
}

/** Scheduling assistant: your busy times for the chosen day plus suggested free slots. */
function SchedulingAssistant({
  date,
  startTime,
  durationMin,
  timeZone,
  prefs,
  attendees,
  onPick,
}: {
  date: string;
  startTime: string;
  durationMin: number;
  timeZone: string;
  prefs: CalendarPrefs;
  attendees: Attendee[];
  onPick: (date: string, time: string) => void;
}) {
  const [state, setState] = useState<{ status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: Availability }>({ status: 'loading' });
  const [nonce, setNonce] = useState(0);
  const dayStart = useMemo(() => zonedToUtc(date, '00:00', timeZone), [date, timeZone]);
  const dayEnd = useMemo(() => zonedToUtc(dayKey(addDays(parseDayKey(date), 1)), '00:00', timeZone), [date, timeZone]);

  useEffect(() => {
    let live = true;
    setState({ status: 'loading' });
    getAvailability({ start: dayStart, end: dayEnd, durationMinutes: durationMin, workStart: prefs.workStart, workEnd: prefs.workEnd, timeZone })
      .then((data) => live && setState({ status: 'ok', data }))
      .catch((e) => live && setState({ status: 'error', message: describeCalendarError(e) }));
    return () => {
      live = false;
    };
  }, [dayStart, dayEnd, durationMin, prefs.workStart, prefs.workEnd, timeZone, nonce]);

  const from = Math.max(0, Math.floor(parseHHMM(prefs.workStart, 540) / 60) - 1);
  const to = Math.min(24, Math.ceil(parseHHMM(prefs.workEnd, 1020) / 60) + 1);
  const span = (to - from) * 60;
  const pct = (iso: string) => {
    const z = utcToZoned(new Date(iso), timeZone);
    const m = z.date < date ? 0 : z.date > date ? 1440 : parseHHMM(z.time);
    return Math.max(0, Math.min(100, ((m - from * 60) / span) * 100));
  };
  const selStart = parseHHMM(startTime);

  const slots =
    state.status === 'ok'
      ? state.data.free
          .filter((f) => new Date(f.end).getTime() - new Date(f.start).getTime() >= durationMin * 60_000)
          .slice(0, 6)
      : [];

  return (
    <div className="qm-cal-sched">
      <div className="qm-cal-sched-head">
        <strong>{fmtDate(parseDayKey(date), { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
        <span className="qm-cal-muted">
          {fmtDuration(durationMin)} · {timeZone}
        </span>
      </div>
      <div className="qm-cal-sched-hours" aria-hidden>
        {Array.from({ length: to - from }, (_, i) => (
          <span key={i} style={{ left: `${(i / (to - from)) * 100}%` }}>
            {fmtTime(new Date(2000, 0, 1, from + i))}
          </span>
        ))}
      </div>
      <div className="qm-cal-sched-row">
        <span className="qm-cal-sched-label">You</span>
        <div className="qm-cal-sched-track">
          {state.status === 'ok'
            ? state.data.busy.map((b, i) => {
                const l = pct(b.start);
                const r = pct(b.end);
                return <span key={i} className="qm-cal-sched-busy" style={{ left: `${l}%`, width: `${Math.max(0.5, r - l)}%` }} title={`Busy ${fmtTime(new Date(b.start))} – ${fmtTime(new Date(b.end))}`} />;
              })
            : null}
          <span
            className="qm-cal-sched-sel"
            style={{ left: `${Math.max(0, ((selStart - from * 60) / span) * 100)}%`, width: `${(durationMin / span) * 100}%` }}
            aria-hidden
          />
        </div>
      </div>
      {attendees.length ? (
        <p className="qm-cal-muted qm-cal-sched-note">
          <Users size={12} aria-hidden /> Free/busy for {attendees.length === 1 ? 'your attendee' : `${attendees.length} attendees`} isn&rsquo;t shared with QuantMail yet. Suggestions use your calendar.
        </p>
      ) : null}
      {state.status === 'loading' ? <p className="qm-cal-muted">Checking availability…</p> : null}
      {state.status === 'error' ? (
        <div className="qm-cal-inline-error" role="alert">
          <span>{state.message}</span>
          <button type="button" className="qm-cal-btn sm" onClick={() => setNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      ) : null}
      {state.status === 'ok' ? (
        slots.length ? (
          <div className="qm-cal-sched-slots">
            <span className="qm-cal-muted">Suggested times</span>
            <div className="qm-cal-sched-slot-list">
              {slots.map((s) => {
                const z = utcToZoned(new Date(s.start), timeZone);
                return (
                  <button key={s.start} type="button" className={`qm-cal-btn sm ${z.time === startTime && z.date === date ? 'on' : ''}`} onClick={() => onPick(z.date, z.time)}>
                    {fmtTime(new Date(s.start))}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="qm-cal-muted">No free {fmtDuration(durationMin)} slot in working hours on this day.</p>
        )
      ) : null}
    </div>
  );
}

export function EventEditor({ draft, calendars, prefs, ownerEmail, onClose, onSave, onDelete, onEmailAttendees }: EventEditorProps) {
  const ev = draft.event;
  const initialTz = ev?.timeZone || prefs.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const init = useMemo(() => {
    if (draft.isAllDay) {
      const lastDay = addDays(draft.end, -1);
      return { sd: dayKey(draft.start), st: '09:00', ed: dayKey(lastDay < draft.start ? draft.start : lastDay), et: '09:30' };
    }
    const s = utcToZoned(draft.start, initialTz);
    const e = utcToZoned(draft.end, initialTz);
    return { sd: s.date, st: s.time, ed: e.date, et: e.time };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [title, setTitle] = useState(ev?.title ?? draft.title ?? '');
  const [calendarId, setCalendarId] = useState(ev?.calendarId ?? draft.calendarId);
  const [attendees, setAttendees] = useState<Attendee[]>(ev?.attendees ?? []);
  const [startDate, setStartDate] = useState(init.sd);
  const [startTime, setStartTime] = useState(init.st);
  const [endDate, setEndDate] = useState(init.ed);
  const [endTime, setEndTime] = useState(init.et);
  const [isAllDay, setIsAllDay] = useState(draft.isAllDay);
  const [timeZone, setTimeZone] = useState(initialTz);
  const startForRule = parseDayKey(startDate);
  const [preset, setPreset] = useState<RepeatPreset>(() => detectPreset(ev?.recurrence, startForRule));
  const [custom, setCustom] = useState<Recurrence>(() => ev?.recurrence ?? { freq: 'WEEKLY', interval: 1, byDay: [weekdayCode(startForRule)] });
  const [location, setLocation] = useState(ev?.location ?? '');
  const [meetUrl, setMeetUrl] = useState(() => ev?.onlineMeetingUrl ?? (draft.online ? generateMeetUrl() : ''));
  const [reminder, setReminder] = useState(ev ? (ev.reminderMinutes == null ? 'none' : String(ev.reminderMinutes)) : '15');
  const [showAs, setShowAs] = useState<ShowAs>(ev?.showAs ?? 'busy');
  const [categories, setCategories] = useState<string[]>(ev?.categories ?? []);
  const [catText, setCatText] = useState('');
  const [isPrivate, setIsPrivate] = useState(ev?.sensitivity === 'private');
  const [description, setDescription] = useState(ev?.description ?? '');
  const [tab, setTab] = useState<'details' | 'schedule'>('details');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const zones = useMemo(() => listTimeZones(initialTz), [initialTz]);

  const scopeThis = draft.scope === 'this';
  const calendar = calendars.find((c) => c.id === calendarId);

  const durationMin = useMemo(() => {
    if (isAllDay) return 30;
    const s = zonedToUtc(startDate, startTime, timeZone);
    const e = zonedToUtc(endDate, endTime, timeZone);
    return Math.max(15, Math.round((e.getTime() - s.getTime()) / 60_000));
  }, [isAllDay, startDate, startTime, endDate, endTime, timeZone]);

  /** Keep the duration when the start moves. */
  const moveStart = (date: string, time: string) => {
    if (isAllDay) {
      const days = Math.round((parseDayKey(endDate).getTime() - parseDayKey(startDate).getTime()) / 86_400_000);
      setStartDate(date);
      setEndDate(dayKey(addDays(parseDayKey(date), Math.max(0, days))));
      return;
    }
    const oldS = zonedToUtc(startDate, startTime, timeZone);
    const oldE = zonedToUtc(endDate, endTime, timeZone);
    const dur = Math.max(15 * 60_000, oldE.getTime() - oldS.getTime());
    const ns = zonedToUtc(date, time, timeZone);
    const ne = utcToZoned(new Date(ns.getTime() + dur), timeZone);
    setStartDate(date);
    setStartTime(time);
    setEndDate(ne.date);
    setEndTime(ne.time);
  };

  const addCategory = (raw: string) => {
    const c = raw.trim().slice(0, 40);
    if (!c || categories.some((x) => x.toLowerCase() === c.toLowerCase()) || categories.length >= 10) return;
    setCategories([...categories, c]);
    setCatText('');
  };

  const buildInput = (): EventInput | string => {
    const t = title.trim();
    if (t.length > 300) return 'Use 300 characters or fewer for the title.';
    if (!startDate || !endDate) return 'Choose a start and end date.';
    let start: string;
    let end: string;
    if (isAllDay) {
      const s = parseDayKey(startDate);
      const e = addDays(parseDayKey(endDate), 1);
      if (e <= s) return 'The end date can\u2019t be before the start date.';
      start = `${startDate}T00:00:00.000Z`;
      end = `${dayKey(e)}T00:00:00.000Z`;
    } else {
      const s = zonedToUtc(startDate, startTime, timeZone);
      const e = zonedToUtc(endDate, endTime, timeZone);
      if (e <= s) return 'The end time must be after the start time.';
      if (e.getTime() - s.getTime() > 14 * 86_400_000) return 'An event can last up to 14 days.';
      start = s.toISOString();
      end = e.toISOString();
    }
    const recurrence = scopeThis ? undefined : preset === 'custom' ? custom : presetRecurrence(preset, parseDayKey(startDate));
    const input: EventInput = {
      calendarId,
      title: t || '(No title)',
      start,
      end,
      timeZone,
      isAllDay,
      location: location.trim().slice(0, 500),
      description: description.slice(0, 20000),
      onlineMeetingUrl: meetUrl || null,
      attendees,
      reminderMinutes: reminder === 'none' ? null : Number(reminder),
      showAs,
      categories,
      sensitivity: isPrivate ? 'private' : 'normal',
    };
    if (!scopeThis) input.recurrence = recurrence ?? null;
    return input;
  };

  const save = async () => {
    const input = buildInput();
    if (typeof input === 'string') {
      setError(input);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(input);
    } catch (e) {
      setError(describeCalendarError(e));
      setSaving(false);
    }
  };

  const titleText = ev ? (scopeThis ? 'Edit occurrence' : 'Edit event') : 'New event';

  return (
    <Modal
      title={titleText}
      onClose={onClose}
      className="lg qm-cal-editor"
      headerExtra={
        <div className="qm-cal-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'details'} className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>
            Details
          </button>
          <button type="button" role="tab" aria-selected={tab === 'schedule'} className={tab === 'schedule' ? 'on' : ''} onClick={() => setTab('schedule')}>
            <CalendarSearch size={14} aria-hidden /> Scheduling assistant
          </button>
        </div>
      }
      footer={
        <>
          {ev && onDelete ? (
            <button type="button" className="qm-cal-btn danger-text" onClick={onDelete} disabled={saving}>
              Delete
            </button>
          ) : null}
          {attendees.length && onEmailAttendees ? (
            <button type="button" className="qm-cal-btn" onClick={() => onEmailAttendees(attendees, title)}>
              Email attendees
            </button>
          ) : null}
          <span className="qm-cal-grow" />
          <button type="button" className="qm-cal-btn" onClick={onClose} disabled={saving}>
            Discard
          </button>
          <button type="button" className="qm-cal-btn primary" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : attendees.length && !ev ? 'Send' : 'Save'}
          </button>
        </>
      }
    >
      <form
        className="qm-cal-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="qm-cal-editor-top">
          <input
            data-autofocus
            className="qm-cal-title-input"
            placeholder="Add a title"
            aria-label="Title"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
          />
          <label className="qm-cal-cal-select" style={{ ['--qm-cal-c' as string]: colorVar(calendar?.color) }}>
            <span className="qm-cal-dot" aria-hidden />
            <select aria-label="Calendar" value={calendarId} onChange={(e) => setCalendarId(e.target.value)}>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="qm-cal-editor-row">
          <Users size={16} aria-hidden />
          <AttendeePicker value={attendees} onChange={setAttendees} ownerEmail={ownerEmail} />
        </div>

        <div className="qm-cal-editor-row">
          <Clock size={16} aria-hidden />
          <div className="qm-cal-when">
            <div className="qm-cal-inline wrap">
              <input type="date" aria-label="Start date" value={startDate} onChange={(e) => e.target.value && moveStart(e.target.value, startTime)} />
              {!isAllDay ? <TimeSelect label="Start time" value={startTime} onChange={(v) => moveStart(startDate, v)} /> : null}
              <span className="qm-cal-muted">to</span>
              <input type="date" aria-label="End date" value={endDate} min={startDate} onChange={(e) => e.target.value && setEndDate(e.target.value)} />
              {!isAllDay ? <TimeSelect label="End time" value={endTime} onChange={setEndTime} /> : null}
              <label className="qm-cal-switch">
                <input type="checkbox" checked={isAllDay} onChange={(e) => setIsAllDay(e.target.checked)} />
                <span className="qm-cal-switch-track" aria-hidden />
                <span>All day</span>
              </label>
            </div>
            <div className="qm-cal-inline wrap">
              {!isAllDay ? (
                <select aria-label="Time zone" value={timeZone} onChange={(e) => setTimeZone(e.target.value)} className="qm-cal-tz">
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              ) : null}
              {!isAllDay ? <span className="qm-cal-muted">{fmtDuration(durationMin)}</span> : null}
            </div>
          </div>
        </div>

        {tab === 'schedule' ? (
          <SchedulingAssistant
            date={startDate}
            startTime={isAllDay ? prefs.workStart : startTime}
            durationMin={durationMin}
            timeZone={timeZone}
            prefs={prefs}
            attendees={attendees}
            onPick={(d, t) => {
              if (isAllDay) setIsAllDay(false);
              moveStart(d, t);
            }}
          />
        ) : (
          <>
            <div className="qm-cal-editor-row">
              <Repeat size={16} aria-hidden />
              {scopeThis ? (
                <span className="qm-cal-muted">This change applies to this occurrence only.</span>
              ) : (
                <div className="qm-cal-when">
                  <select
                    aria-label="Repeat"
                    value={preset}
                    onChange={(e) => {
                      const p = e.target.value as RepeatPreset;
                      setPreset(p);
                      if (p === 'custom' && !ev?.recurrence) setCustom({ freq: 'WEEKLY', interval: 1, byDay: [weekdayCode(parseDayKey(startDate))] });
                    }}
                  >
                    <option value="none">Don&rsquo;t repeat</option>
                    <option value="daily">Every day</option>
                    <option value="weekdays">Every weekday</option>
                    <option value="weekly">Every week on {fmtDate(parseDayKey(startDate), { weekday: 'long' })}</option>
                    <option value="monthly">Every month on day {parseDayKey(startDate).getDate()}</option>
                    <option value="yearly">Every year on {fmtDate(parseDayKey(startDate), { month: 'long', day: 'numeric' })}</option>
                    <option value="custom">Custom…</option>
                  </select>
                  {preset === 'custom' ? <CustomRepeat value={custom} onChange={setCustom} startDate={parseDayKey(startDate)} /> : null}
                </div>
              )}
            </div>

            <div className="qm-cal-editor-row">
              <MapPin size={16} aria-hidden />
              <input placeholder="Add a location" aria-label="Location" value={location} maxLength={500} onChange={(e) => setLocation(e.target.value)} />
            </div>

            <div className="qm-cal-editor-row">
              <Video size={16} aria-hidden />
              <div className="qm-cal-when">
                <label className="qm-cal-switch">
                  <input
                    type="checkbox"
                    checked={Boolean(meetUrl)}
                    onChange={(e) => setMeetUrl(e.target.checked ? meetUrl || generateMeetUrl() : '')}
                  />
                  <span className="qm-cal-switch-track" aria-hidden />
                  <span>QuantMail Meet</span>
                </label>
                {meetUrl ? <span className="qm-cal-muted qm-cal-wrap">{meetUrl}</span> : null}
              </div>
            </div>

            <div className="qm-cal-editor-row">
              <Bell size={16} aria-hidden />
              <div className="qm-cal-inline wrap">
                <select aria-label="Reminder" value={reminder} onChange={(e) => setReminder(e.target.value)}>
                  {REMINDERS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <select aria-label="Show as" value={showAs} onChange={(e) => setShowAs(e.target.value as ShowAs)}>
                  {SHOW_AS.map((s) => (
                    <option key={s.value} value={s.value}>
                      Show as: {s.label}
                    </option>
                  ))}
                </select>
                <label className="qm-cal-switch">
                  <input type="checkbox" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
                  <span className="qm-cal-switch-track" aria-hidden />
                  <Lock size={12} aria-hidden />
                  <span>Private</span>
                </label>
              </div>
            </div>

            <div className="qm-cal-editor-row">
              <Tag size={16} aria-hidden />
              <div className="qm-cal-when">
                <div className="qm-cal-chips-input">
                  {categories.map((c) => (
                    <span key={c} className="qm-cal-cat-chip">
                      {c}
                      <button type="button" aria-label={`Remove ${c}`} onClick={() => setCategories(categories.filter((x) => x !== c))}>
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                  <input
                    placeholder={categories.length ? '' : 'Add a category'}
                    aria-label="Categories"
                    value={catText}
                    maxLength={40}
                    list="qm-cal-cat-list"
                    onChange={(e) => setCatText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ',') && catText.trim()) {
                        e.preventDefault();
                        addCategory(catText);
                      } else if (e.key === 'Backspace' && !catText && categories.length) {
                        setCategories(categories.slice(0, -1));
                      }
                    }}
                    onBlur={() => catText.trim() && addCategory(catText)}
                  />
                  <datalist id="qm-cal-cat-list">
                    {CATEGORY_SUGGESTIONS.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>

            <div className="qm-cal-editor-row top">
              <AlignLeft size={16} aria-hidden />
              <textarea
                placeholder="Add a description or attach documents"
                aria-label="Description"
                rows={6}
                value={description}
                maxLength={20000}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>
          </>
        )}
        {error ? (
          <p className="qm-cal-form-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
