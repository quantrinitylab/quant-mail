/**
 * Calendar REST routes: /v1/calendar/*. Owned by the calendar backend workstream.
 * Contract: $TEMP/kilo/qm-engines-contract.md section "Calendar API".
 */
import { CalendarStore, ownerEmail, toPublicEvent } from './calendar-engine.js';
import type { CalendarEvent, CalendarEventRecord, EditScope, EventOccurrence } from './calendar-engine.js';
import { buildIcs, parseIcs } from './ics.js';
import type { IcsMethod } from './ics.js';
import { RouteError, decodeSegment } from './route-context.js';
import type { DomainRoutes, RouteContext } from './route-context.js';

export type CalendarNotifyKind = 'request' | 'update' | 'cancel';

/**
 * Called after the owner (as organizer) creates, changes or cancels an event that has attendees.
 * `ics` is a full VCALENDAR (METHOD REQUEST or CANCEL); `recipients` excludes the organizer.
 * Errors thrown by the notifier are swallowed so they never fail the API call.
 */
export type CalendarNotifier = (
  ownerId: string,
  kind: CalendarNotifyKind,
  event: CalendarEvent | EventOccurrence,
  ics: string,
  recipients: string[],
) => void;

export interface CalendarRoutesOptions {
  /** SQLite file path or ':memory:'. */
  dbPath: string;
  now?: () => Date;
  notifier?: CalendarNotifier;
}

const PREFIX = '/v1/calendar/';
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const SCOPES: readonly EditScope[] = ['this', 'following', 'all'];

function methodNotAllowed(allowed: string[]): RouteError {
  return new RouteError('METHOD_NOT_ALLOWED', 405, `Method not allowed; use ${allowed.join(', ')}`);
}

function parseScope(ctx: RouteContext): EditScope {
  const raw = ctx.query.get('scope');
  if (raw === null || raw === '') return 'all';
  if (!(SCOPES as readonly string[]).includes(raw)) {
    throw new RouteError('INVALID_INPUT', 400, `scope must be one of: ${SCOPES.join(', ')}`);
  }
  return raw as EditScope;
}

function optionalQuery(ctx: RouteContext, key: string): string | undefined {
  const v = ctx.query.get(key);
  return v === null || v === '' ? undefined : v;
}

function safeFileName(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return clean.length > 0 ? clean : 'calendar';
}

/** Original occurrence start ISO when `id` is an occurrenceId of a recurring series. */
function occurrenceKey(id: string, rec: CalendarEventRecord): string | undefined {
  const idx = id.indexOf(':');
  if (idx < 0 || !rec.recurrence) return undefined;
  const ms = Date.parse(id.slice(idx + 1));
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

export function createCalendarRoutes(options: CalendarRoutesOptions): DomainRoutes {
  const store = new CalendarStore(options.now ? { dbPath: options.dbPath, now: options.now } : { dbPath: options.dbPath });
  const notifier = options.notifier;

  const ics = (records: CalendarEventRecord[], method: IcsMethod, onlyOccurrence?: string): string =>
    buildIcs(records, onlyOccurrence === undefined ? { method, now: store.now() } : { method, now: store.now(), onlyOccurrence });

  const recipientsOf = (ownerId: string, attendees: { email: string }[]): string[] => {
    const me = ownerEmail(ownerId);
    return [...new Set(attendees.map((a) => a.email.toLowerCase()))].filter((e) => e !== me);
  };

  const notify = (
    ownerId: string,
    kind: CalendarNotifyKind,
    rec: CalendarEventRecord,
    event: CalendarEvent | EventOccurrence,
    recipients: string[],
    onlyOccurrence?: string,
  ): void => {
    if (!notifier || recipients.length === 0) return;
    if (rec.organizer.email.toLowerCase() !== ownerEmail(ownerId)) return;
    try {
      notifier(ownerId, kind, event, ics([rec], kind === 'cancel' ? 'CANCEL' : 'REQUEST', onlyOccurrence), recipients);
    } catch {
      // Delivery problems must not fail the calendar write.
    }
  };

  async function handleCalendars(ctx: RouteContext, parts: string[]): Promise<boolean> {
    const { method, ownerId } = ctx;
    if (parts.length === 1) {
      if (method === 'GET') {
        ctx.sendJson(200, { calendars: store.listCalendars(ownerId) });
        return true;
      }
      if (method === 'POST') {
        ctx.sendJson(201, { calendar: store.createCalendar(ownerId, await ctx.readJson()) });
        return true;
      }
      throw methodNotAllowed(['GET', 'POST']);
    }
    const id = decodeSegment(parts[1]);
    if (parts.length === 2) {
      if (method === 'GET') {
        ctx.sendJson(200, { calendar: store.getCalendar(ownerId, id) });
        return true;
      }
      if (method === 'PATCH') {
        ctx.sendJson(200, { calendar: store.updateCalendar(ownerId, id, await ctx.readJson()) });
        return true;
      }
      if (method === 'DELETE') {
        store.deleteCalendar(ownerId, id);
        ctx.sendRaw(204, '', {});
        return true;
      }
      throw methodNotAllowed(['GET', 'PATCH', 'DELETE']);
    }
    if (parts.length === 3 && parts[2] === 'shares') {
      if (method !== 'PUT') throw methodNotAllowed(['PUT']);
      const body = await ctx.readJson();
      ctx.sendJson(200, { calendar: store.setShares(ownerId, id, body.shares) });
      return true;
    }
    return false;
  }

  async function handleEvents(ctx: RouteContext, parts: string[]): Promise<boolean> {
    const { method, ownerId } = ctx;
    if (parts.length === 1) {
      if (method === 'GET') {
        const events = store.listEvents(ownerId, {
          start: optionalQuery(ctx, 'start'),
          end: optionalQuery(ctx, 'end'),
          calendarId: optionalQuery(ctx, 'calendarId') ?? null,
          q: optionalQuery(ctx, 'q') ?? null,
        });
        ctx.sendJson(200, { events });
        return true;
      }
      if (method === 'POST') {
        const rec = store.createEvent(ownerId, await ctx.readJson());
        const event = toPublicEvent(rec);
        notify(ownerId, 'request', rec, event, recipientsOf(ownerId, rec.attendees));
        ctx.sendJson(201, { event });
        return true;
      }
      throw methodNotAllowed(['GET', 'POST']);
    }
    const id = decodeSegment(parts[1]);
    if (parts.length === 2) {
      if (method === 'GET') {
        ctx.sendJson(200, { event: store.getEvent(ownerId, id) });
        return true;
      }
      if (method === 'PATCH') {
        const scope = parseScope(ctx);
        const body = await ctx.readJson();
        const result = store.updateEvent(ownerId, id, body, scope);
        const { record, previous } = result;
        if (result.truncated) {
          const head = result.truncated;
          notify(ownerId, 'update', head, toPublicEvent(head), recipientsOf(ownerId, head.attendees));
          notify(ownerId, 'request', record, result.event, recipientsOf(ownerId, record.attendees));
        } else {
          const current = recipientsOf(ownerId, result.event.attendees);
          notify(ownerId, 'update', record, result.event, current, result.occurrenceIso);
          const before =
            result.occurrenceIso !== undefined
              ? (previous.overrides[result.occurrenceIso]?.attendees ?? previous.attendees)
              : previous.attendees;
          const removed = recipientsOf(ownerId, before).filter((e) => !current.includes(e));
          if (removed.length > 0) {
            const cancelled = structuredClone(record);
            cancelled.status = 'cancelled';
            notify(ownerId, 'cancel', cancelled, result.event, removed, result.occurrenceIso);
          }
        }
        ctx.sendJson(200, { event: result.event });
        return true;
      }
      if (method === 'DELETE') {
        const scope = parseScope(ctx);
        const result = store.deleteEvent(ownerId, id, scope);
        const rec = result.record;
        if (result.scope === 'following') {
          notify(ownerId, 'update', rec, toPublicEvent(rec), recipientsOf(ownerId, rec.attendees));
        } else if (result.scope === 'this' && result.occurrenceIso !== undefined) {
          notify(ownerId, 'cancel', rec, toPublicEvent(rec), recipientsOf(ownerId, rec.attendees), result.occurrenceIso);
        } else {
          notify(ownerId, 'cancel', rec, toPublicEvent(rec), recipientsOf(ownerId, rec.attendees));
        }
        ctx.sendRaw(204, '', {});
        return true;
      }
      throw methodNotAllowed(['GET', 'PATCH', 'DELETE']);
    }
    if (parts.length === 3 && parts[2] === 'respond') {
      if (method !== 'POST') throw methodNotAllowed(['POST']);
      const { event } = store.respond(ownerId, id, await ctx.readJson());
      ctx.sendJson(200, { event });
      return true;
    }
    if (parts.length === 3 && parts[2] === 'ics') {
      if (method !== 'GET') throw methodNotAllowed(['GET']);
      const rec = store.getEventRecord(ownerId, id);
      const body = ics([rec], 'PUBLISH', occurrenceKey(id, rec));
      ctx.sendRaw(200, body, {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="${safeFileName(rec.title)}.ics"`,
      });
      return true;
    }
    return false;
  }

  async function handle(ctx: RouteContext): Promise<boolean> {
    if (!ctx.pathname.startsWith(PREFIX)) return false;
    const parts = ctx.pathname.slice(PREFIX.length).split('/');
    if (parts[parts.length - 1] === '') parts.pop();
    const head = parts[0];
    const { method, ownerId } = ctx;

    if (head === 'calendars') return handleCalendars(ctx, parts);
    if (head === 'events') return handleEvents(ctx, parts);
    if (parts.length !== 1) return false;

    switch (head) {
      case 'availability': {
        if (method !== 'GET') throw methodNotAllowed(['GET']);
        const result = store.availability(ownerId, {
          start: optionalQuery(ctx, 'start'),
          end: optionalQuery(ctx, 'end'),
          durationMinutes: optionalQuery(ctx, 'durationMinutes') ?? null,
          workStart: optionalQuery(ctx, 'workStart') ?? null,
          workEnd: optionalQuery(ctx, 'workEnd') ?? null,
          timeZone: optionalQuery(ctx, 'timeZone') ?? null,
        });
        ctx.sendJson(200, result);
        return true;
      }
      case 'reminders': {
        if (method !== 'GET') throw methodNotAllowed(['GET']);
        ctx.sendJson(200, { reminders: store.reminders(ownerId, optionalQuery(ctx, 'within') ?? null) });
        return true;
      }
      case 'export.ics': {
        if (method !== 'GET') throw methodNotAllowed(['GET']);
        const calendarId = optionalQuery(ctx, 'calendarId');
        const calendar = calendarId === undefined ? undefined : store.getCalendar(ownerId, calendarId);
        const records = store.listEventRecords(ownerId, calendar?.id);
        const body = buildIcs(records, {
          method: 'PUBLISH',
          now: store.now(),
          calendarName: calendar?.name ?? 'QuantMail Calendar',
        });
        ctx.sendRaw(200, body, {
          'content-type': 'text/calendar; charset=utf-8',
          'content-disposition': `attachment; filename="${safeFileName(calendar?.name ?? 'calendar')}.ics"`,
        });
        return true;
      }
      case 'import': {
        if (method !== 'POST') throw methodNotAllowed(['POST']);
        const body = await ctx.readJson(MAX_IMPORT_BYTES);
        if (typeof body.ics !== 'string' || body.ics.trim() === '') {
          throw new RouteError('INVALID_INPUT', 400, 'ics must be a non-empty iCalendar string');
        }
        const calendarId = typeof body.calendarId === 'string' && body.calendarId !== '' ? body.calendarId : undefined;
        ctx.sendJson(200, store.importEvents(ownerId, parseIcs(body.ics), calendarId));
        return true;
      }
      default:
        return false;
    }
  }

  return {
    handle,
    close(): void {
      store.close();
    },
  };
}
