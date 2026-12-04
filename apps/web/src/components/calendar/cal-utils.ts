/**
 * Date, time-zone and layout helpers for the calendar module. Grid display uses the
 * browser's local time; editor inputs are wall-clock values in the event's time zone.
 */
import type {
  CalendarColor,
  CalendarEvent,
  CalendarPrefs,
  EventOccurrence,
  Recurrence,
  WeekdayCode,
} from '@/lib/api-calendar';
import { WEEKDAY_CODES } from '@/lib/api-calendar';

export const HOUR_PX = 48;
export const MIN_PX = HOUR_PX / 60;
export const SNAP_MIN = 15;
export const SCROLL_TO_HOUR = 8;

export type DesktopView = 'day' | 'workweek' | 'week' | 'month';
export type MobileView = 'agenda' | 'day' | '3day' | 'month';
export type ViewKey = DesktopView | MobileView;

/* ------------------------------------------------------------------ */
/* Basic date math (local time)                                        */
/* ------------------------------------------------------------------ */

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());
}

export function addMinutes(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 60_000);
}

export function addMonths(d: Date, n: number): Date {
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(d.getDate(), last));
}

export function startOfWeek(d: Date, weekStart: number): Date {
  const s = startOfDay(d);
  const diff = (s.getDay() - weekStart + 7) % 7;
  return addDays(s, -diff);
}

export function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

export function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function minutesOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function timeKey(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseDayKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function parseHHMM(value: string, fallback = 0): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value);
  if (!m) return fallback;
  return Math.min(1439, Number(m[1]) * 60 + Number(m[2]));
}

/** Next half hour from `d`, used as the default start for new events. */
export function nextHalfHour(d: Date): Date {
  const s = new Date(d);
  s.setSeconds(0, 0);
  const m = s.getMinutes();
  s.setMinutes(m < 30 ? 30 : 60);
  return s;
}

/* ------------------------------------------------------------------ */
/* Formatting                                                          */
/* ------------------------------------------------------------------ */

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const hourFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export function fmtTime(d: Date): string {
  return timeFmt.format(d);
}

export function fmtHour(h: number): string {
  return hourFmt.format(new Date(2000, 0, 1, h));
}

export function fmtDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(undefined, opts).format(d);
}

export function weekdayShort(day: number): string {
  // 2023-01-01 was a Sunday.
  return fmtDate(new Date(2023, 0, 1 + day), { weekday: 'short' });
}

export function weekdayNarrow(day: number): string {
  return fmtDate(new Date(2023, 0, 1 + day), { weekday: 'narrow' });
}

export function fmtRangeTitle(view: ViewKey, anchor: Date, days: Date[]): string {
  if (view === 'month') return fmtDate(anchor, { month: 'long', year: 'numeric' });
  const first = days[0] ?? anchor;
  const last = days[days.length - 1] ?? anchor;
  if (view === 'day' || days.length <= 1) return fmtDate(first, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  if (view === 'agenda') return fmtDate(anchor, { month: 'long', year: 'numeric' });
  const sameMonth = first.getMonth() === last.getMonth() && first.getFullYear() === last.getFullYear();
  if (sameMonth) {
    return `${fmtDate(first, { month: 'long', day: 'numeric' })} \u2013 ${last.getDate()}, ${last.getFullYear()}`;
  }
  const sameYear = first.getFullYear() === last.getFullYear();
  return `${fmtDate(first, { month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })} \u2013 ${fmtDate(last, {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })}`;
}

export function fmtEventWhen(span: Span): string {
  if (span.allDay) {
    const lastDay = addDays(span.end, -1);
    const first = fmtDate(span.start, { weekday: 'short', month: 'short', day: 'numeric' });
    if (sameDay(span.start, lastDay) || lastDay < span.start) return `${first} \u00b7 All day`;
    return `${first} \u2013 ${fmtDate(lastDay, { weekday: 'short', month: 'short', day: 'numeric' })} \u00b7 All day`;
  }
  const day = fmtDate(span.start, { weekday: 'short', month: 'short', day: 'numeric' });
  if (sameDay(span.start, span.end) || (minutesOfDay(span.end) === 0 && sameDay(span.start, addDays(span.end, -1)))) {
    return `${day} \u00b7 ${fmtTime(span.start)} \u2013 ${fmtTime(span.end)}`;
  }
  return `${day} ${fmtTime(span.start)} \u2013 ${fmtDate(span.end, { weekday: 'short', month: 'short', day: 'numeric' })} ${fmtTime(span.end)}`;
}

export function fmtDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

export function visibleDays(view: ViewKey, anchor: Date, prefs: CalendarPrefs): Date[] {
  const a = startOfDay(anchor);
  switch (view) {
    case 'day':
      return [a];
    case '3day':
      return [a, addDays(a, 1), addDays(a, 2)];
    case 'agenda':
      return Array.from({ length: 14 }, (_, i) => addDays(a, i));
    case 'week': {
      const s = startOfWeek(a, prefs.weekStart);
      return Array.from({ length: 7 }, (_, i) => addDays(s, i));
    }
    case 'workweek': {
      const s = startOfWeek(a, prefs.weekStart);
      const work = prefs.workDays.length ? prefs.workDays : [1, 2, 3, 4, 5];
      const days = Array.from({ length: 7 }, (_, i) => addDays(s, i)).filter((d) => work.includes(d.getDay()));
      if (!days.length) return [a];
      // On a day after the week's last work day (e.g. Saturday), show the coming work week.
      if (a > days[days.length - 1]) return days.map((d) => addDays(d, 7));
      return days;
    }
    case 'month': {
      const s = startOfWeek(startOfMonth(a), prefs.weekStart);
      return Array.from({ length: 42 }, (_, i) => addDays(s, i));
    }
  }
}

export function shiftAnchor(view: ViewKey, anchor: Date, dir: 1 | -1): Date {
  switch (view) {
    case 'day':
      return addDays(anchor, dir);
    case '3day':
      return addDays(anchor, 3 * dir);
    case 'agenda':
    case 'week':
    case 'workweek':
      return addDays(anchor, 7 * dir);
    case 'month':
      return addMonths(anchor, dir);
  }
}

/* ------------------------------------------------------------------ */
/* Occurrence spans                                                    */
/* ------------------------------------------------------------------ */

export interface Span {
  start: Date;
  end: Date;
  allDay: boolean;
}

/** All-day values are date-aligned; read the calendar date, not the instant. */
export function allDayDate(iso: string, timeZone: string): Date {
  if (/T00:00(:00(\.0+)?)?(Z|[+-]00:?00)?$/.test(iso) || /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return parseDayKey(iso.slice(0, 10));
  }
  const parts = partsInTz(new Date(iso), timeZone);
  return new Date(parts.y, parts.m - 1, parts.d);
}

export function occurrenceSpan(occ: EventOccurrence): Span {
  if (occ.isAllDay) {
    const start = allDayDate(occ.occurrenceStart, occ.timeZone);
    let end = allDayDate(occ.occurrenceEnd, occ.timeZone);
    if (end <= start) end = addDays(start, 1);
    return { start, end, allDay: true };
  }
  return { start: new Date(occ.occurrenceStart), end: new Date(occ.occurrenceEnd), allDay: false };
}

/** Timed events of 24h or longer are shown in the all-day row. */
export function isAllDayRow(span: Span): boolean {
  return span.allDay || span.end.getTime() - span.start.getTime() >= 24 * 3_600_000;
}

export function overlapsDay(span: Span, day: Date): boolean {
  const ds = startOfDay(day);
  const de = addDays(ds, 1);
  return span.start < de && span.end > ds;
}

export function isRecurring(occ: Pick<EventOccurrence, 'seriesId' | 'recurrence'>): boolean {
  return Boolean(occ.seriesId || occ.recurrence);
}

export function seriesIdOf(occ: EventOccurrence): string {
  return occ.seriesId ?? occ.id;
}

export function colorVar(color: CalendarColor | undefined): string {
  return `var(--qm-cal-${color ?? 'blue'})`;
}

/* ------------------------------------------------------------------ */
/* Overlap layout                                                      */
/* ------------------------------------------------------------------ */

export interface LayoutItem {
  key: string;
  start: number;
  end: number;
}

export interface LayoutSlot {
  col: number;
  cols: number;
}

/** Greedy column packing per overlap cluster (side-by-side events). */
export function layoutColumns(items: LayoutItem[]): Map<string, LayoutSlot> {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = new Map<string, LayoutSlot>();
  let cluster: { key: string; col: number }[] = [];
  let colEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    for (const c of cluster) out.set(c.key, { col: c.col, cols: colEnds.length });
    cluster = [];
    colEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -Infinity;
    }
    const end = Math.max(item.end, item.start + 15);
    let col = colEnds.findIndex((e) => e <= item.start);
    if (col === -1) {
      col = colEnds.length;
      colEnds.push(end);
    } else {
      colEnds[col] = end;
    }
    cluster.push({ key: item.key, col });
    clusterEnd = Math.max(clusterEnd, end);
  }
  flush();
  return out;
}

/* ------------------------------------------------------------------ */
/* Time zones                                                          */
/* ------------------------------------------------------------------ */

export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function listTimeZones(current: string): string[] {
  let zones: string[] = [];
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  try {
    zones = intl.supportedValuesOf ? intl.supportedValuesOf('timeZone') : [];
  } catch {
    zones = [];
  }
  if (!zones.length) zones = ['UTC', 'Asia/Kolkata', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney'];
  if (current && !zones.includes(current)) zones = [current, ...zones];
  return zones;
}

interface Parts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
}

const tzFormatters = new Map<string, Intl.DateTimeFormat>();

function partsInTz(date: Date, timeZone: string): Parts {
  let f = tzFormatters.get(timeZone);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return { y: date.getFullYear(), m: date.getMonth() + 1, d: date.getDate(), h: date.getHours(), mi: date.getMinutes() };
    }
    tzFormatters.set(timeZone, f);
  }
  const parts = f.formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute') };
}

function tzOffsetMs(ts: number, timeZone: string): number {
  const p = partsInTz(new Date(ts), timeZone);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ts / 60_000) * 60_000;
}

const DAY_MS = 86_400_000;

/**
 * Wall-clock date + time in `timeZone` → UTC instant. Around DST changes this matches
 * Temporal's "compatible" rule: a repeated time picks the earlier instant, and a skipped
 * time moves forward by the length of the gap (02:30 on a spring-forward day becomes 03:30).
 */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const mins = parseHHMM(time);
  const guess = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1, Math.floor(mins / 60), mins % 60);
  // A day either side of the wall time sees the offsets in force before and after any change.
  const before = tzOffsetMs(guess - DAY_MS, timeZone);
  const after = tzOffsetMs(guess + DAY_MS, timeZone);
  const valid = [...new Set([before, after])]
    .map((offset) => guess - offset)
    .filter((ts) => tzOffsetMs(ts, timeZone) === guess - ts);
  return new Date(valid.length ? Math.min(...valid) : guess - before);
}

/** UTC instant → wall-clock date + time in `timeZone`. */
export function utcToZoned(instant: Date, timeZone: string): { date: string; time: string } {
  const p = partsInTz(instant, timeZone);
  return { date: `${p.y}-${pad(p.m)}-${pad(p.d)}`, time: `${pad(p.h)}:${pad(p.mi)}` };
}

/* ------------------------------------------------------------------ */
/* Recurrence                                                          */
/* ------------------------------------------------------------------ */

export type RepeatPreset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';

export function weekdayCode(d: Date): WeekdayCode {
  return WEEKDAY_CODES[d.getDay()] ?? 'MO';
}

export function presetRecurrence(preset: RepeatPreset, start: Date): Recurrence | undefined {
  switch (preset) {
    case 'daily':
      return { freq: 'DAILY', interval: 1 };
    case 'weekdays':
      return { freq: 'WEEKLY', interval: 1, byDay: ['MO', 'TU', 'WE', 'TH', 'FR'] };
    case 'weekly':
      return { freq: 'WEEKLY', interval: 1, byDay: [weekdayCode(start)] };
    case 'monthly':
      return { freq: 'MONTHLY', interval: 1, byMonthDay: start.getDate() };
    case 'yearly':
      return { freq: 'YEARLY', interval: 1 };
    default:
      return undefined;
  }
}

export function detectPreset(r: Recurrence | undefined, start: Date): RepeatPreset {
  if (!r) return 'none';
  if (r.count || r.until || r.interval !== 1) return 'custom';
  const days = (r.byDay ?? []).slice().sort().join(',');
  if (r.freq === 'DAILY' && !days) return 'daily';
  if (r.freq === 'WEEKLY' && days === 'FR,MO,TH,TU,WE') return 'weekdays';
  if (r.freq === 'WEEKLY' && (days === '' || days === weekdayCode(start))) return 'weekly';
  if (r.freq === 'MONTHLY' && (!r.byMonthDay || r.byMonthDay === start.getDate()) && !days) return 'monthly';
  if (r.freq === 'YEARLY' && !days) return 'yearly';
  return 'custom';
}

const DAY_NAMES: Record<WeekdayCode, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export function describeRecurrence(r: Recurrence): string {
  const n = r.interval > 1 ? `${r.interval} ` : '';
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[r.freq];
  let text = r.interval > 1 ? `Every ${n}${unit}s` : `Every ${unit}`;
  if (r.freq === 'WEEKLY' && r.byDay?.length) {
    const sorted = [...r.byDay].sort((a, b) => DAY_NAMES[a] - DAY_NAMES[b]);
    if (sorted.join(',') === 'MO,TU,WE,TH,FR') text = r.interval > 1 ? `${text} on weekdays` : 'Every weekday';
    else text += ` on ${sorted.map((c) => weekdayShort(DAY_NAMES[c])).join(', ')}`;
  }
  if (r.freq === 'MONTHLY' && r.byMonthDay) text += ` on day ${r.byMonthDay}`;
  if (r.count) text += `, ${r.count} times`;
  else if (r.until) text += `, until ${fmtDate(new Date(r.until), { month: 'short', day: 'numeric', year: 'numeric' })}`;
  return text;
}

export { DAY_NAMES };

/** Attendee emails to address from "Email attendees" (organizer included, self excluded). */
export function attendeeAddresses(ev: CalendarEvent, ownerEmail: string): string[] {
  const me = ownerEmail.trim().toLowerCase();
  const set = new Set<string>();
  for (const email of [ev.organizer?.email, ...ev.attendees.map((a) => a.email)]) {
    const e = (email ?? '').trim();
    // Older events stored the owner's user id (no "@") as organizer; it is not an address.
    if (e.includes('@') && e.toLowerCase() !== me) set.add(e);
  }
  return [...set];
}
