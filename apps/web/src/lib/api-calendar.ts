/**
 * Calendar API client (web). Consumes the `/v1/calendar/*` routes described in the
 * suite contract. Auth, base URL and the error envelope are handled by `request`.
 */
import { ApiError, getOwnerId, request } from '@/lib/api';

export const CALENDAR_COLORS = ['blue', 'green', 'orange', 'red', 'purple', 'teal', 'pink', 'yellow', 'gray'] as const;
export type CalendarColor = (typeof CALENDAR_COLORS)[number];

export type SharePermission = 'view' | 'edit';
export interface CalendarShare {
  email: string;
  permission: SharePermission;
}

export interface Calendar {
  id: string;
  ownerId: string;
  name: string;
  color: CalendarColor;
  isDefault: boolean;
  visible: boolean;
  createdAt: string;
  updatedAt: string;
  shares: CalendarShare[];
  /** True for a calendar another person shared with me. */
  shared?: boolean;
  ownerName?: string;
  /** My permission on a shared calendar. */
  permission?: SharePermission;
}

export type Rsvp = 'none' | 'accepted' | 'tentative' | 'declined';
export type AttendeeType = 'required' | 'optional';
export interface Attendee {
  email: string;
  name?: string;
  type: AttendeeType;
  response: Rsvp;
}

export const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];
export type RecurrenceFreq = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface Recurrence {
  freq: RecurrenceFreq;
  interval: number;
  byDay?: WeekdayCode[];
  byMonthDay?: number;
  count?: number;
  until?: string;
}

export type ShowAs = 'free' | 'tentative' | 'busy' | 'oof' | 'workingElsewhere';
export type Sensitivity = 'normal' | 'private';

export interface CalendarEvent {
  id: string;
  ownerId: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  timeZone: string;
  isAllDay: boolean;
  location?: string;
  description?: string;
  onlineMeetingUrl?: string;
  attendees: Attendee[];
  organizer: { email: string; name?: string };
  recurrence?: Recurrence;
  reminderMinutes: number | null;
  showAs: ShowAs;
  categories: string[];
  sensitivity: Sensitivity;
  status: 'confirmed' | 'cancelled';
  myResponse: Rsvp;
  createdAt: string;
  updatedAt: string;
}

export interface EventOccurrence extends CalendarEvent {
  occurrenceId: string;
  seriesId?: string;
  occurrenceStart: string;
  occurrenceEnd: string;
  isException: boolean;
  color: CalendarColor;
}

/** Fields accepted by create / patch. `null` clears an optional field on patch. */
export interface EventInput {
  calendarId?: string;
  title?: string;
  start?: string;
  end?: string;
  timeZone?: string;
  isAllDay?: boolean;
  location?: string;
  description?: string;
  onlineMeetingUrl?: string | null;
  attendees?: Attendee[];
  recurrence?: Recurrence | null;
  reminderMinutes?: number | null;
  showAs?: ShowAs;
  categories?: string[];
  sensitivity?: Sensitivity;
}

export type EditScope = 'this' | 'all';

export interface TimeRange {
  start: string;
  end: string;
}

export interface Availability {
  busy: TimeRange[];
  free: TimeRange[];
}

export type CalendarView = 'day' | 'workweek' | 'week' | 'month';

export interface CalendarPrefs {
  weekStart: number;
  workDays: number[];
  workStart: string;
  workEnd: string;
  defaultView: CalendarView;
  timeZone?: string;
}

export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = {
  weekStart: 0,
  workDays: [1, 2, 3, 4, 5],
  workStart: '09:00',
  workEnd: '17:00',
  defaultView: 'week',
};

export interface AttendeeSuggestion {
  name: string;
  email: string;
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

export function isValidEmail(value: string): boolean {
  const v = value.trim();
  return v.length > 3 && v.length <= 254 && EMAIL_RE.test(v);
}

function opts(extra: { method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; body?: unknown } = {}) {
  return { ...extra, ownerOverride: getOwnerId() || undefined };
}

const seg = (id: string) => encodeURIComponent(id);

/* ------------------------------------------------------------------ */
/* Calendars                                                           */
/* ------------------------------------------------------------------ */

export async function listCalendars(): Promise<Calendar[]> {
  const data = await request<{ calendars?: Calendar[] }>('/v1/calendar/calendars', opts());
  return Array.isArray(data?.calendars) ? data.calendars : [];
}

export async function createCalendar(name: string, color: CalendarColor): Promise<Calendar> {
  const data = await request<{ calendar: Calendar }>(
    '/v1/calendar/calendars',
    opts({ method: 'POST', body: { name: name.trim().slice(0, 120), color } }),
  );
  return data.calendar;
}

export async function patchCalendar(
  id: string,
  patch: { name?: string; color?: CalendarColor; visible?: boolean },
): Promise<Calendar> {
  const data = await request<{ calendar: Calendar }>(
    `/v1/calendar/calendars/${seg(id)}`,
    opts({ method: 'PATCH', body: patch }),
  );
  return data.calendar;
}

export async function deleteCalendar(id: string): Promise<void> {
  await request(`/v1/calendar/calendars/${seg(id)}`, opts({ method: 'DELETE' }));
}

export async function putCalendarShares(id: string, shares: CalendarShare[]): Promise<Calendar> {
  const data = await request<{ calendar: Calendar }>(
    `/v1/calendar/calendars/${seg(id)}/shares`,
    opts({ method: 'PUT', body: { shares } }),
  );
  return data.calendar;
}

/** Adds (or updates) one share by email, keeping the existing shares. */
export function addCalendarShare(calendar: Calendar, email: string, permission: SharePermission): Promise<Calendar> {
  const target = email.trim().toLowerCase();
  const rest = (calendar.shares ?? []).filter((s) => s.email.toLowerCase() !== target);
  return putCalendarShares(calendar.id, [...rest, { email: target, permission }]);
}

export function removeCalendarShare(calendar: Calendar, email: string): Promise<Calendar> {
  const target = email.trim().toLowerCase();
  return putCalendarShares(
    calendar.id,
    (calendar.shares ?? []).filter((s) => s.email.toLowerCase() !== target),
  );
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

export async function listEvents(range: { start: Date; end: Date; q?: string; calendarId?: string }): Promise<EventOccurrence[]> {
  const params = new URLSearchParams({ start: range.start.toISOString(), end: range.end.toISOString() });
  const q = range.q?.trim();
  if (q) params.set('q', q.slice(0, 200));
  if (range.calendarId) params.set('calendarId', range.calendarId);
  const data = await request<{ events?: EventOccurrence[] }>(`/v1/calendar/events?${params.toString()}`, opts());
  return Array.isArray(data?.events) ? data.events : [];
}

export async function getEvent(id: string): Promise<CalendarEvent> {
  const data = await request<{ event: CalendarEvent }>(`/v1/calendar/events/${seg(id)}`, opts());
  return data.event;
}

export async function createEvent(input: EventInput): Promise<CalendarEvent> {
  const data = await request<{ event: CalendarEvent }>('/v1/calendar/events', opts({ method: 'POST', body: input }));
  return data.event;
}

export async function patchEvent(id: string, patch: EventInput, scope: EditScope = 'all'): Promise<CalendarEvent> {
  const data = await request<{ event: CalendarEvent }>(
    `/v1/calendar/events/${seg(id)}?scope=${scope}`,
    opts({ method: 'PATCH', body: patch }),
  );
  return data.event;
}

export async function deleteEvent(id: string, scope: EditScope = 'all'): Promise<void> {
  await request(`/v1/calendar/events/${seg(id)}?scope=${scope}`, opts({ method: 'DELETE' }));
}

export async function respondToEvent(
  id: string,
  response: Exclude<Rsvp, 'none'>,
  comment?: string,
): Promise<CalendarEvent> {
  const data = await request<{ event: CalendarEvent }>(
    `/v1/calendar/events/${seg(id)}/respond`,
    opts({ method: 'POST', body: comment ? { response, comment: comment.slice(0, 2000) } : { response } }),
  );
  return data.event;
}

export async function getAvailability(input: {
  start: Date;
  end: Date;
  durationMinutes: number;
  workStart?: string;
  workEnd?: string;
  timeZone?: string;
}): Promise<Availability> {
  const params = new URLSearchParams({
    start: input.start.toISOString(),
    end: input.end.toISOString(),
    durationMinutes: String(Math.max(5, Math.min(1440, Math.round(input.durationMinutes)))),
  });
  if (input.workStart) params.set('workStart', input.workStart);
  if (input.workEnd) params.set('workEnd', input.workEnd);
  if (input.timeZone) params.set('timeZone', input.timeZone);
  const data = await request<Partial<Availability>>(`/v1/calendar/availability?${params.toString()}`, opts());
  return {
    busy: Array.isArray(data?.busy) ? data.busy : [],
    free: Array.isArray(data?.free) ? data.free : [],
  };
}

/* ------------------------------------------------------------------ */
/* Contacts (attendee autocomplete) + prefs                            */
/* ------------------------------------------------------------------ */

export async function suggestAttendees(query: string, limit = 8): Promise<AttendeeSuggestion[]> {
  const q = query.trim().slice(0, 120);
  if (!q) return [];
  const params = new URLSearchParams({ q, limit: String(limit) });
  const data = await request<{ contacts?: unknown; data?: unknown }>(`/v1/contacts?${params.toString()}`, opts());
  const raw: unknown[] = Array.isArray(data?.contacts) ? data.contacts : Array.isArray(data?.data) ? data.data : [];
  const out: AttendeeSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    let email = typeof rec.email === 'string' ? rec.email.trim() : '';
    if (!email && Array.isArray(rec.emails)) {
      const first = rec.emails[0] as { address?: unknown } | undefined;
      if (first && typeof first.address === 'string') email = first.address.trim();
    }
    if (!isValidEmail(email)) continue;
    const name =
      typeof rec.name === 'string' ? rec.name : typeof rec.displayName === 'string' ? rec.displayName : '';
    out.push({ name: name.trim().slice(0, 120), email });
    if (out.length >= limit) break;
  }
  return out;
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Reads `prefs.calendar` from GET /v1/prefs. Missing or invalid values fall back to defaults. */
export async function getCalendarPrefs(): Promise<CalendarPrefs> {
  let raw: Record<string, unknown> = {};
  try {
    const data = await request<{ prefs?: Record<string, unknown> }>('/v1/prefs', opts());
    const cal = data?.prefs?.calendar;
    if (cal && typeof cal === 'object') raw = cal as Record<string, unknown>;
  } catch (cause) {
    if (!(cause instanceof ApiError)) throw cause;
    return { ...DEFAULT_CALENDAR_PREFS };
  }
  const prefs: CalendarPrefs = { ...DEFAULT_CALENDAR_PREFS };
  if (typeof raw.weekStart === 'number' && raw.weekStart >= 0 && raw.weekStart <= 6) prefs.weekStart = Math.floor(raw.weekStart);
  if (Array.isArray(raw.workDays)) {
    const days = raw.workDays.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6);
    if (days.length) prefs.workDays = Array.from(new Set(days)).sort((a, b) => a - b);
  }
  if (typeof raw.workStart === 'string' && HHMM.test(raw.workStart)) prefs.workStart = raw.workStart;
  if (typeof raw.workEnd === 'string' && HHMM.test(raw.workEnd)) prefs.workEnd = raw.workEnd;
  if (raw.defaultView === 'day' || raw.defaultView === 'workweek' || raw.defaultView === 'week' || raw.defaultView === 'month') {
    prefs.defaultView = raw.defaultView;
  }
  if (typeof raw.timeZone === 'string' && raw.timeZone) prefs.timeZone = raw.timeZone;
  return prefs;
}

/** Random QuantMail Meet link for an online meeting. */
export function generateMeetUrl(): string {
  const alphabet = 'abcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let id = '';
  bytes.forEach((b, i) => {
    id += alphabet[b % alphabet.length];
    if (i === 3 || i === 7) id += '-';
  });
  return `https://quantmail.in/meet/${id}`;
}

export function describeCalendarError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return 'Can\u2019t reach QuantMail. Check your connection.';
    if (error.status === 404) return 'The calendar service isn\u2019t available yet.';
    if (error.status >= 500) return 'The calendar service had a problem. Try again in a moment.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}
