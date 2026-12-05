/**
 * Minimal RFC 5545 iCalendar export/import for the QuantMail calendar.
 * Owned by the calendar backend workstream. Contract: $TEMP/kilo/qm-engines-contract.md "Calendar API".
 *
 * Export: CRLF line endings, 75-octet folding (never splits a UTF-8 character), escaped text values,
 * RRULE/EXDATE/RECURRENCE-ID, VTIMEZONE for recurring zoned events, VALARM reminders.
 * Import: unfolds lines, reads TZID / UTC / floating / DATE values, RRULE subset, EXDATE, overrides.
 */
import { randomUUID } from 'node:crypto';
import { WEEKDAYS, isValidTimeZone, normalizeByDayToken, parseByDayToken, tzOffsetMs, zonedParts, zonedToUtc } from './calendar-engine.js';
import type {
  Attendee,
  ByDayToken,
  AttendeeType,
  CalendarEventRecord,
  EventStatus,
  OccurrenceOverride,
  Recurrence,
  RecurrenceFreq,
  Rsvp,
  Sensitivity,
  ShowAs,
  Weekday,
} from './calendar-engine.js';

export type IcsMethod = 'REQUEST' | 'CANCEL' | 'PUBLISH' | 'REPLY';

export interface ParsedIcsOverride {
  recurrenceId: string;
  start?: string;
  end?: string;
  title?: string;
  location?: string;
  description?: string;
  status?: EventStatus;
}

export interface ParsedIcsEvent {
  uid: string;
  title?: string;
  start: string;
  end: string;
  timeZone?: string;
  isAllDay?: boolean;
  location?: string;
  description?: string;
  onlineMeetingUrl?: string;
  attendees?: { email: string; name?: string; type?: AttendeeType; response?: Rsvp }[];
  recurrence?: Recurrence;
  reminderMinutes?: number | null;
  showAs?: ShowAs;
  categories?: string[];
  sensitivity?: Sensitivity;
  status?: EventStatus;
  organizer?: { email: string; name?: string };
  /** COMMENT of an iTIP REPLY. */
  comment?: string;
  exdates: string[];
  overrides: ParsedIcsOverride[];
  sequence: number;
}

const CRLF = '\r\n';
const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const MAX_EVENTS = 2000;
const MAX_LINES = 200_000;

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

export function escapeText(value: string): string {
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_m, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

/** Folds one content line at 75 octets; continuation lines start with a space. */
export function foldLine(line: string): string {
  if (Buffer.byteLength(line, 'utf8') <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > limit) {
      parts.push(current);
      current = '';
      bytes = 0;
      limit = 74; // the leading space counts toward the 75 octets
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join(`${CRLF} `);
}

function paramValue(value: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/["\u0000-\u001F\u007F]/g, '');
  return /[:;,]/.test(clean) ? `"${clean}"` : clean;
}

/**
 * For property values written without TEXT escaping (UID, URL, TZID, METHOD, mailto).
 * A CR or LF in one of these would end the content line and let the value inject
 * arbitrary properties (ATTENDEE, ORGANIZER, METHOD) into the calendar object.
 */
export function rawValue(value: string | number | undefined | null): string {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '');
}

// ---------------------------------------------------------------------------
// Date formatting
// ---------------------------------------------------------------------------

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

function floatStamp(ms: number): string {
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(
    d.getUTCMinutes(),
  )}${pad(d.getUTCSeconds())}`;
}

const utcStamp = (ms: number): string => `${floatStamp(ms)}Z`;
const dateStamp = (ms: number): string => floatStamp(ms).slice(0, 8);

function localStamp(ms: number, timeZone: string): string {
  const w = zonedParts(ms, timeZone);
  return `${pad(w.year, 4)}${pad(w.month)}${pad(w.day)}T${pad(w.hour)}${pad(w.minute)}${pad(w.second)}`;
}

type TimeForm = { kind: 'date' } | { kind: 'utc' } | { kind: 'tz'; tz: string };

function formFor(rec: CalendarEventRecord): TimeForm {
  if (rec.isAllDay) return { kind: 'date' };
  if (rec.recurrence && rec.timeZone !== 'UTC') return { kind: 'tz', tz: rec.timeZone };
  return { kind: 'utc' };
}

function timeProp(name: string, ms: number, form: TimeForm): string {
  switch (form.kind) {
    case 'date':
      return `${name};VALUE=DATE:${dateStamp(ms)}`;
    case 'tz':
      return `${name};TZID=${paramValue(form.tz)}:${localStamp(ms, form.tz)}`;
    default:
      return `${name}:${utcStamp(ms)}`;
  }
}

function offsetText(ms: number): string {
  const sign = ms < 0 ? '-' : '+';
  const total = Math.round(Math.abs(ms) / MINUTE_MS);
  return `${sign}${pad(Math.floor(total / 60))}${pad(total % 60)}`;
}

/** VTIMEZONE with one observance per offset change found in [fromMs, toMs]. */
function vtimezone(tz: string, fromMs: number, toMs: number): string[] {
  const lines = ['BEGIN:VTIMEZONE', `TZID:${rawValue(tz)}`];
  const begin = Math.floor(fromMs / DAY_MS) * DAY_MS;
  const firstOffset = tzOffsetMs(begin, tz);
  const transitions: { at: number; from: number; to: number }[] = [];
  let prev = firstOffset;
  for (let t = begin + DAY_MS; t <= toMs && transitions.length < 100; t += DAY_MS) {
    const offset = tzOffsetMs(t, tz);
    if (offset === prev) continue;
    let lo = t - DAY_MS;
    let hi = t;
    while (hi - lo > MINUTE_MS) {
      const mid = lo + Math.floor((hi - lo) / 2 / MINUTE_MS) * MINUTE_MS;
      if (tzOffsetMs(mid, tz) === prev) lo = mid;
      else hi = mid;
    }
    transitions.push({ at: hi, from: prev, to: offset });
    prev = offset;
  }
  const observance = (type: string, startLocal: string, from: number, to: number): void => {
    lines.push(`BEGIN:${type}`, `DTSTART:${startLocal}`, `TZOFFSETFROM:${offsetText(from)}`, `TZOFFSETTO:${offsetText(to)}`, `END:${type}`);
  };
  const first = transitions[0];
  const firstType = first && first.to > first.from ? 'STANDARD' : 'DAYLIGHT';
  observance(transitions.length === 0 ? 'STANDARD' : firstType, '19700101T000000', firstOffset, firstOffset);
  for (const tr of transitions) {
    observance(tr.to > tr.from ? 'DAYLIGHT' : 'STANDARD', floatStamp(tr.at + tr.from), tr.from, tr.to);
  }
  lines.push('END:VTIMEZONE');
  return lines;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface BuildIcsOptions {
  method: IcsMethod;
  now: Date;
  calendarName?: string;
  /** Original start ISO of one occurrence: emit only that instance (with RECURRENCE-ID). */
  onlyOccurrence?: string;
}

interface EventView {
  title: string;
  startMs: number;
  endMs: number;
  location?: string | undefined;
  description?: string | undefined;
  onlineMeetingUrl?: string | undefined;
  attendees: Attendee[];
  status: EventStatus;
  showAs: ShowAs;
  sensitivity: Sensitivity;
  categories: string[];
  reminderMinutes: number | null;
}

function masterView(rec: CalendarEventRecord): EventView {
  return {
    title: rec.title,
    startMs: Date.parse(rec.start),
    endMs: Date.parse(rec.end),
    location: rec.location,
    description: rec.description,
    onlineMeetingUrl: rec.onlineMeetingUrl,
    attendees: rec.attendees,
    status: rec.status,
    showAs: rec.showAs,
    sensitivity: rec.sensitivity,
    categories: rec.categories,
    reminderMinutes: rec.reminderMinutes,
  };
}

function instanceView(rec: CalendarEventRecord, key: string): EventView {
  const view = masterView(rec);
  const duration = view.endMs - view.startMs;
  const orig = Date.parse(key);
  view.startMs = orig;
  view.endMs = orig + duration;
  const ov: OccurrenceOverride | undefined = rec.overrides[key];
  if (!ov) return view;
  if (ov.title !== undefined) view.title = ov.title;
  if (ov.start !== undefined) view.startMs = Date.parse(ov.start);
  if (ov.end !== undefined) view.endMs = Date.parse(ov.end);
  if (ov.location !== undefined) view.location = ov.location ?? undefined;
  if (ov.description !== undefined) view.description = ov.description ?? undefined;
  if (ov.onlineMeetingUrl !== undefined) view.onlineMeetingUrl = ov.onlineMeetingUrl ?? undefined;
  if (ov.attendees !== undefined) view.attendees = ov.attendees;
  if (ov.status !== undefined) view.status = ov.status;
  if (ov.showAs !== undefined) view.showAs = ov.showAs;
  if (ov.sensitivity !== undefined) view.sensitivity = ov.sensitivity;
  if (ov.categories !== undefined) view.categories = ov.categories;
  if (ov.reminderMinutes !== undefined) view.reminderMinutes = ov.reminderMinutes;
  return view;
}

function rruleText(r: Recurrence, isAllDay: boolean): string {
  const parts = [`FREQ=${r.freq}`, `INTERVAL=${r.interval}`];
  if (r.byMonth && r.byMonth.length > 0) parts.push(`BYMONTH=${r.byMonth.join(',')}`);
  if (r.byDay && r.byDay.length > 0) parts.push(`BYDAY=${r.byDay.join(',')}`);
  if (r.byMonthDay !== undefined) parts.push(`BYMONTHDAY=${r.byMonthDay}`);
  if (r.bySetPos && r.bySetPos.length > 0) parts.push(`BYSETPOS=${r.bySetPos.join(',')}`);
  if (r.count !== undefined) parts.push(`COUNT=${r.count}`);
  if (r.until !== undefined) {
    const until = Date.parse(r.until);
    parts.push(`UNTIL=${isAllDay ? dateStamp(until) : utcStamp(until)}`);
  }
  return `RRULE:${parts.join(';')}`;
}

const PARTSTAT: Record<Rsvp, string> = { none: 'NEEDS-ACTION', accepted: 'ACCEPTED', tentative: 'TENTATIVE', declined: 'DECLINED' };

function veventLines(
  rec: CalendarEventRecord,
  view: EventView,
  opts: BuildIcsOptions,
  form: TimeForm,
  recurrenceId: string | undefined,
): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${rawValue(rec.uid)}`, `DTSTAMP:${utcStamp(opts.now.getTime())}`];
  if (recurrenceId !== undefined) lines.push(timeProp('RECURRENCE-ID', Date.parse(recurrenceId), form));
  lines.push(timeProp('DTSTART', view.startMs, form), timeProp('DTEND', view.endMs, form));
  if (recurrenceId === undefined && rec.recurrence) {
    lines.push(rruleText(rec.recurrence, rec.isAllDay));
    for (const ex of rec.exdates) lines.push(timeProp('EXDATE', Date.parse(ex), form));
  }
  lines.push(
    `SEQUENCE:${rec.sequence}`,
    `CREATED:${utcStamp(Date.parse(rec.createdAt))}`,
    `LAST-MODIFIED:${utcStamp(Date.parse(rec.updatedAt))}`,
    `SUMMARY:${escapeText(view.title)}`,
  );
  if (view.location) lines.push(`LOCATION:${escapeText(view.location)}`);
  if (view.description) lines.push(`DESCRIPTION:${escapeText(view.description)}`);
  if (view.onlineMeetingUrl) lines.push(`URL:${rawValue(view.onlineMeetingUrl)}`);
  const org = rec.organizer;
  lines.push(`ORGANIZER${org.name ? `;CN=${paramValue(org.name)}` : ''}:mailto:${org.email}`);
  for (const a of view.attendees) {
    const params = [
      a.name ? `CN=${paramValue(a.name)}` : '',
      `ROLE=${a.type === 'optional' ? 'OPT-PARTICIPANT' : 'REQ-PARTICIPANT'}`,
      `PARTSTAT=${PARTSTAT[a.response]}`,
      `RSVP=${a.response === 'none' ? 'TRUE' : 'FALSE'}`,
    ].filter((p) => p !== '');
    lines.push(`ATTENDEE;${params.join(';')}:mailto:${rawValue(a.email)}`);
  }
  const cancelled = opts.method === 'CANCEL' || view.status === 'cancelled';
  lines.push(
    `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    `TRANSP:${view.showAs === 'free' ? 'TRANSPARENT' : 'OPAQUE'}`,
    `CLASS:${view.sensitivity === 'private' ? 'PRIVATE' : 'PUBLIC'}`,
  );
  if (view.categories.length > 0) lines.push(`CATEGORIES:${view.categories.map(escapeText).join(',')}`);
  if (view.reminderMinutes !== null && !cancelled) {
    lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', `TRIGGER:-PT${view.reminderMinutes}M`, 'END:VALARM');
  }
  lines.push('END:VEVENT');
  return lines;
}

/** Builds a VCALENDAR document for series records (masters plus override instances). */
export function buildIcs(records: CalendarEventRecord[], opts: BuildIcsOptions): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QuantMail//Calendar//EN', 'CALSCALE:GREGORIAN', `METHOD:${rawValue(opts.method)}`];
  if (opts.calendarName) lines.push(`X-WR-CALNAME:${escapeText(opts.calendarName)}`);

  const zones = new Map<string, { from: number; to: number }>();
  for (const rec of records) {
    const form = formFor(rec);
    if (form.kind !== 'tz') continue;
    const start = Date.parse(rec.start);
    const range = zones.get(form.tz) ?? { from: start, to: start };
    range.from = Math.min(range.from, start);
    range.to = Math.max(range.to, start + 3 * 366 * DAY_MS);
    zones.set(form.tz, range);
  }
  for (const [tz, range] of zones) lines.push(...vtimezone(tz, range.from - DAY_MS, range.to));

  const only = opts.onlyOccurrence === undefined ? undefined : new Date(Date.parse(opts.onlyOccurrence)).toISOString();
  for (const rec of records) {
    const form = formFor(rec);
    if (only !== undefined && rec.recurrence) {
      lines.push(...veventLines(rec, instanceView(rec, only), opts, form, only));
      continue;
    }
    lines.push(...veventLines(rec, masterView(rec), opts, form, undefined));
    if (!rec.recurrence || opts.method === 'CANCEL') continue;
    for (const key of Object.keys(rec.overrides).sort()) {
      if (rec.exdates.includes(key)) continue;
      lines.push(...veventLines(rec, instanceView(rec, key), opts, form, key));
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

export interface ReplyIcsInput {
  attendeeEmail: string;
  attendeeName?: string | undefined;
  response: 'accepted' | 'tentative' | 'declined';
  comment?: string | undefined;
  now: Date;
  /** Original start ISO of the occurrence being answered (adds RECURRENCE-ID). */
  occurrenceIso?: string | undefined;
}

/** iTIP METHOD:REPLY for one attendee: same UID and SEQUENCE as the invitation, one ATTENDEE with PARTSTAT. */
export function buildReplyIcs(rec: CalendarEventRecord, input: ReplyIcsInput): string {
  const form = formFor(rec);
  const only = input.occurrenceIso === undefined ? undefined : new Date(Date.parse(input.occurrenceIso)).toISOString();
  const view = only !== undefined && rec.recurrence ? instanceView(rec, only) : masterView(rec);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//QuantMail//Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:REPLY'];
  if (form.kind === 'tz') lines.push(...vtimezone(form.tz, view.startMs - DAY_MS, view.endMs + DAY_MS));
  lines.push('BEGIN:VEVENT', `UID:${rawValue(rec.uid)}`, `DTSTAMP:${utcStamp(input.now.getTime())}`);
  if (only !== undefined && rec.recurrence) lines.push(timeProp('RECURRENCE-ID', Date.parse(only), form));
  lines.push(timeProp('DTSTART', view.startMs, form), timeProp('DTEND', view.endMs, form), `SEQUENCE:${rec.sequence}`);
  const org = rec.organizer;
  lines.push(`ORGANIZER${org.name ? `;CN=${paramValue(org.name)}` : ''}:mailto:${org.email}`);
  const cn = input.attendeeName ? `CN=${paramValue(input.attendeeName)};` : '';
  lines.push(`ATTENDEE;${cn}PARTSTAT=${PARTSTAT[input.response]}:mailto:${rawValue(input.attendeeEmail)}`);
  lines.push(`SUMMARY:${escapeText(view.title)}`);
  if (input.comment) lines.push(`COMMENT:${escapeText(input.comment)}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.map(foldLine).join(CRLF) + CRLF;
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

function splitOutsideQuotes(text: string, sep: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === sep && !quoted) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}

function parseLine(line: string): Prop | null {
  let quoted = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === ':' && !quoted) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const segments = splitOutsideQuotes(line.slice(0, colon), ';');
  const params: Record<string, string> = {};
  for (const seg of segments.slice(1)) {
    const eq = seg.indexOf('=');
    if (eq < 0) continue;
    params[seg.slice(0, eq).trim().toUpperCase()] = seg.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: (segments[0] ?? '').trim().toUpperCase(), params, value: line.slice(colon + 1) };
}

interface DateValue {
  ms: number;
  isDate: boolean;
  tz?: string;
}

function parseDateValue(value: string, params: Record<string, string>): DateValue | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (m[4] === undefined || params.VALUE?.toUpperCase() === 'DATE') {
    return { ms: Date.UTC(year, month - 1, day), isDate: true };
  }
  const wall = { year, month, day, hour: Number(m[4]), minute: Number(m[5]), second: Number(m[6] ?? 0) };
  if (m[7] === 'Z') return { ms: Date.UTC(year, month - 1, day, wall.hour, wall.minute, wall.second), isDate: false };
  const tzid = params.TZID?.replace(/^\//, '');
  if (tzid && isValidTimeZone(tzid)) return { ms: zonedToUtc(wall, tzid), isDate: false, tz: tzid };
  // Floating time or an unknown TZID: read as UTC.
  return { ms: Date.UTC(year, month - 1, day, wall.hour, wall.minute, wall.second), isDate: false };
}

function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim().toUpperCase());
  if (!m) return null;
  const ms =
    (Number(m[2] ?? 0) * 7 + Number(m[3] ?? 0)) * DAY_MS +
    Number(m[4] ?? 0) * 3_600_000 +
    Number(m[5] ?? 0) * MINUTE_MS +
    Number(m[6] ?? 0) * 1000;
  return m[1] === '-' ? -ms : ms;
}

const FREQS: readonly RecurrenceFreq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

function parseRrule(value: string, isAllDay: boolean): Recurrence | undefined {
  const parts: Record<string, string> = {};
  for (const kv of value.split(';')) {
    const eq = kv.indexOf('=');
    if (eq > 0) parts[kv.slice(0, eq).trim().toUpperCase()] = kv.slice(eq + 1).trim();
  }
  const freq = parts.FREQ?.toUpperCase() as RecurrenceFreq | undefined;
  if (!freq || !FREQS.includes(freq)) return undefined;
  const interval = Number.parseInt(parts.INTERVAL ?? '1', 10);
  const r: Recurrence = { freq, interval: Number.isFinite(interval) ? Math.min(99, Math.max(1, interval)) : 1 };
  if (parts.BYDAY && freq !== 'DAILY') {
    if (freq === 'WEEKLY') {
      const days = parts.BYDAY.split(',')
        .map((d) => d.replace(/^[+-]?\d+/, '').trim().toUpperCase())
        .filter((d): d is Weekday => (WEEKDAYS as readonly string[]).includes(d));
      if (days.length > 0) r.byDay = WEEKDAYS.filter((d) => days.includes(d));
    } else {
      const maxOrd = freq === 'MONTHLY' ? 5 : 53;
      const tokens: ByDayToken[] = [];
      for (const raw of parts.BYDAY.split(',')) {
        const tok = normalizeByDayToken(raw);
        if (tok === null) continue;
        const { ord } = parseByDayToken(tok);
        if (Math.abs(ord) > maxOrd) continue;
        if (!tokens.includes(tok)) tokens.push(tok);
      }
      if (tokens.length > 0) r.byDay = tokens.slice(0, 14);
    }
  }
  if (parts.BYMONTHDAY && (freq === 'MONTHLY' || freq === 'YEARLY')) {
    const n = Number.parseInt(parts.BYMONTHDAY.split(',')[0] ?? '', 10);
    if (n !== 0 && n >= -31 && n <= 31) r.byMonthDay = n;
  }
  if (parts.BYMONTH && freq === 'YEARLY') {
    const months = [...new Set(parts.BYMONTH.split(',').map((m) => Number.parseInt(m, 10)))].filter((m) => m >= 1 && m <= 12);
    if (months.length > 0) r.byMonth = months.sort((a, b) => a - b);
  }
  if (parts.BYSETPOS && (freq === 'MONTHLY' || freq === 'YEARLY') && (r.byDay || r.byMonthDay !== undefined)) {
    const pos = [...new Set(parts.BYSETPOS.split(',').map((m) => Number.parseInt(m, 10)))].filter(
      (n) => Number.isFinite(n) && n !== 0 && n >= -366 && n <= 366,
    );
    if (pos.length > 0) r.bySetPos = pos.slice(0, 10);
  }
  if (parts.COUNT) {
    const n = Number.parseInt(parts.COUNT, 10);
    if (Number.isFinite(n)) r.count = Math.min(730, Math.max(1, n));
  } else if (parts.UNTIL) {
    const until = parseDateValue(parts.UNTIL, {});
    if (until) {
      // A date-only UNTIL on a timed series includes that whole day.
      const ms = until.isDate && !isAllDay ? until.ms + DAY_MS - 1000 : until.ms;
      r.until = new Date(ms).toISOString();
    }
  }
  return r;
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+$/;

function mailto(value: string): string | null {
  const email = value.trim().replace(/^mailto:/i, '').toLowerCase();
  return EMAIL_RE.test(email) ? email : null;
}

const RSVP_BY_PARTSTAT: Record<string, Rsvp> = { ACCEPTED: 'accepted', TENTATIVE: 'tentative', DECLINED: 'declined' };

function splitList(value: string): string[] {
  return value
    .split(/(?<!\\),/)
    .map((v) => unescapeText(v).trim())
    .filter((v) => v.length > 0);
}

interface RawEvent {
  props: Prop[];
  triggers: Prop[];
}

function first(raw: RawEvent, name: string): Prop | undefined {
  return raw.props.find((p) => p.name === name);
}

interface Converted {
  event: ParsedIcsEvent;
  recurrenceId?: string;
  hasEnd: boolean;
}

function convert(raw: RawEvent): Converted | null {
  const dtstart = first(raw, 'DTSTART');
  const start = dtstart ? parseDateValue(dtstart.value, dtstart.params) : null;
  if (!start) return null;
  let endMs: number | null = null;
  const dtend = first(raw, 'DTEND');
  if (dtend) endMs = parseDateValue(dtend.value, dtend.params)?.ms ?? null;
  if (endMs === null) {
    const dur = first(raw, 'DURATION');
    const ms = dur ? parseDuration(dur.value) : null;
    if (ms !== null && ms > 0) endMs = start.ms + ms;
  }
  const hasEnd = endMs !== null;
  // No end: a date lasts one day; a date-time gets 30 minutes (zero-length events are not stored).
  if (endMs === null) endMs = start.ms + (start.isDate ? DAY_MS : 30 * MINUTE_MS);

  const text = (name: string): string | undefined => {
    const p = first(raw, name);
    if (!p) return undefined;
    const v = unescapeText(p.value).trim();
    return v.length > 0 ? v : undefined;
  };

  // UID and URL are identifiers; an escaped `\n` in an imported invite must not survive
  // into a stored value that is later written back out unescaped.
  const identifier = (name: string): string | undefined => {
    const v = text(name);
    if (v === undefined) return undefined;
    const clean = rawValue(v).trim();
    return clean.length > 0 ? clean : undefined;
  };

  const event: ParsedIcsEvent = {
    uid: identifier('UID') ?? `${randomUUID()}@quantmail.in`,
    start: new Date(start.ms).toISOString(),
    end: new Date(endMs).toISOString(),
    timeZone: start.tz ?? 'UTC',
    isAllDay: start.isDate,
    exdates: [],
    overrides: [],
    sequence: 0,
  };
  const title = text('SUMMARY');
  if (title) event.title = title.slice(0, 255);
  const comment = text('COMMENT');
  if (comment) event.comment = comment.slice(0, 2000);
  const location = text('LOCATION');
  if (location) event.location = location.slice(0, 500);
  const description = text('DESCRIPTION');
  if (description) event.description = description.slice(0, 20_000);
  const url = identifier('URL');
  if (url && /^https:\/\//i.test(url)) event.onlineMeetingUrl = url;

  const seq = Number.parseInt(text('SEQUENCE') ?? '0', 10);
  event.sequence = Number.isFinite(seq) && seq >= 0 ? seq : 0;
  const status = text('STATUS')?.toUpperCase();
  event.status = status === 'CANCELLED' ? 'cancelled' : 'confirmed';
  const transp = text('TRANSP')?.toUpperCase();
  if (transp === 'TRANSPARENT') event.showAs = 'free';
  else if (transp === 'OPAQUE') event.showAs = 'busy';
  const cls = text('CLASS')?.toUpperCase();
  if (cls) event.sensitivity = cls === 'PRIVATE' || cls === 'CONFIDENTIAL' ? 'private' : 'normal';

  const categories: string[] = [];
  for (const p of raw.props) if (p.name === 'CATEGORIES') categories.push(...splitList(p.value));
  if (categories.length > 0) event.categories = [...new Set(categories.map((c) => c.slice(0, 50)))].slice(0, 20);

  const organizer = first(raw, 'ORGANIZER');
  const orgEmail = organizer ? mailto(organizer.value) : null;
  if (organizer && orgEmail) {
    event.organizer = { email: orgEmail };
    if (organizer.params.CN) event.organizer.name = organizer.params.CN.slice(0, 200);
  }

  const attendees: NonNullable<ParsedIcsEvent['attendees']> = [];
  for (const p of raw.props) {
    if (p.name !== 'ATTENDEE' || attendees.length >= 500) continue;
    const email = mailto(p.value);
    if (!email) continue;
    const attendee: (typeof attendees)[number] = {
      email,
      type: p.params.ROLE?.toUpperCase() === 'OPT-PARTICIPANT' ? 'optional' : 'required',
      response: RSVP_BY_PARTSTAT[p.params.PARTSTAT?.toUpperCase() ?? ''] ?? 'none',
    };
    if (p.params.CN) attendee.name = p.params.CN.slice(0, 200);
    attendees.push(attendee);
  }
  if (attendees.length > 0) event.attendees = attendees;

  const rrule = first(raw, 'RRULE');
  if (rrule) {
    const r = parseRrule(rrule.value, start.isDate);
    if (r) event.recurrence = r;
  }
  for (const p of raw.props) {
    if (p.name !== 'EXDATE') continue;
    for (const v of p.value.split(',')) {
      const d = parseDateValue(v, p.params);
      if (d) event.exdates.push(new Date(d.ms).toISOString());
    }
  }

  event.reminderMinutes = null;
  for (const trig of raw.triggers) {
    if (trig.params.VALUE?.toUpperCase() === 'DATE-TIME' || trig.params.RELATED?.toUpperCase() === 'END') continue;
    const ms = parseDuration(trig.value);
    if (ms !== null && ms <= 0) {
      event.reminderMinutes = Math.min(40_320, Math.round(-ms / MINUTE_MS));
      break;
    }
  }

  const out: Converted = { event, hasEnd };
  const rid = first(raw, 'RECURRENCE-ID');
  if (rid) {
    const d = parseDateValue(rid.value, rid.params);
    if (d) out.recurrenceId = new Date(d.ms).toISOString();
  }
  return out;
}

/** The iTIP METHOD of a VCALENDAR (REQUEST, CANCEL, REPLY, PUBLISH, ...), uppercased; undefined when absent. */
export function parseIcsMethod(text: string): string | undefined {
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).slice(0, 200)) {
    const m = /^METHOD(?:;[^:]*)?:(.*)$/i.exec(line.trim());
    if (m) return (m[1] ?? '').trim().toUpperCase() || undefined;
    if (/^BEGIN:VEVENT/i.test(line.trim())) break;
  }
  return undefined;
}

/** Parses VEVENTs; instances with RECURRENCE-ID become overrides of their series master (same UID). */
export function parseIcs(text: string): ParsedIcsEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).slice(0, MAX_LINES);
  const raws: RawEvent[] = [];
  let current: RawEvent | null = null;
  let inAlarm = false;
  let depth = 0; // nesting inside the VEVENT other than VALARM
  for (const line of lines) {
    if (line.trim() === '') continue;
    const prop = parseLine(line);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      const comp = prop.value.trim().toUpperCase();
      if (comp === 'VEVENT' && !current) {
        if (raws.length >= MAX_EVENTS) break;
        current = { props: [], triggers: [] };
      } else if (current && comp === 'VALARM') inAlarm = true;
      else if (current) depth += 1;
      continue;
    }
    if (prop.name === 'END') {
      const comp = prop.value.trim().toUpperCase();
      if (comp === 'VEVENT' && current) {
        raws.push(current);
        current = null;
        inAlarm = false;
        depth = 0;
      } else if (current && comp === 'VALARM') inAlarm = false;
      else if (current && depth > 0) depth -= 1;
      continue;
    }
    if (!current || depth > 0) continue;
    if (inAlarm) {
      if (prop.name === 'TRIGGER') current.triggers.push(prop);
      continue;
    }
    current.props.push(prop);
  }

  const masters = new Map<string, ParsedIcsEvent>();
  const result: ParsedIcsEvent[] = [];
  const instances: Converted[] = [];
  for (const raw of raws) {
    const c = convert(raw);
    if (!c) continue;
    if (c.recurrenceId !== undefined) {
      instances.push(c);
      continue;
    }
    if (!masters.has(c.event.uid)) {
      masters.set(c.event.uid, c.event);
      result.push(c.event);
    }
  }
  for (const inst of instances) {
    const rid = inst.recurrenceId ?? '';
    const master = masters.get(inst.event.uid);
    if (!master || !master.recurrence) {
      // Orphan instance: import it as a standalone event.
      result.push({ ...inst.event, uid: `${inst.event.uid}#${rid}` });
      continue;
    }
    const duration = Date.parse(master.end) - Date.parse(master.start);
    const ov: ParsedIcsOverride = { recurrenceId: rid };
    if (inst.event.start !== rid) ov.start = inst.event.start;
    const end = inst.hasEnd ? inst.event.end : new Date(Date.parse(inst.event.start) + duration).toISOString();
    if (end !== new Date(Date.parse(rid) + duration).toISOString() || ov.start) ov.end = end;
    if (inst.event.title && inst.event.title !== master.title) ov.title = inst.event.title;
    if (inst.event.location && inst.event.location !== master.location) ov.location = inst.event.location;
    if (inst.event.description && inst.event.description !== master.description) ov.description = inst.event.description;
    if (inst.event.status === 'cancelled') {
      if (!master.exdates.includes(rid)) master.exdates.push(rid);
      continue;
    }
    master.overrides.push(ov);
  }
  return result;
}
