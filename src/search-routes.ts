/**
 * Global search: GET /v1/search?q=&scope=all|mail|calendar|people|files&limit=1..50.
 *
 * Every source is optional; a missing source yields []. Response:
 * { query, mail: ThreadSummary[] (without messages), events, people, files }.
 */
import { badRequest, RouteError, type DomainRoutes, type RouteContext } from './route-context.js';
import { CalendarStore, type EventOccurrence } from './calendar-engine.js';
import { PeopleStore, type ListContactsOptions, type ListContactsResult } from './people-engine.js';
import { encodeFileId } from './files-routes.js';
import type { MailThreadSummary, SmartInboxEngine, ThreadQueryFilters } from './smart-inbox.js';

export const SEARCH_SCOPES = ['all', 'mail', 'calendar', 'people', 'files'] as const;
export type SearchScope = (typeof SEARCH_SCOPES)[number];

const MAX_QUERY_LENGTH = 200;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Calendar search window: 183 days back and forward (366 days total, the CalendarStore maximum). */
const CALENDAR_HALF_WINDOW_DAYS = 183;
const FILE_EXCLUDED_FOLDERS = new Set(['TRASH', 'SPAM']);

export type SearchMailThread = Omit<MailThreadSummary, 'messages'>;

export interface SearchEvent {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  location?: string;
}

export interface SearchPerson {
  id: string;
  displayName: string;
  emails: string[];
}

export interface SearchFile {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  updatedAt: string;
}

export interface SearchResponse {
  query: string;
  mail: SearchMailThread[];
  events: SearchEvent[];
  people: SearchPerson[];
  files: SearchFile[];
}

/** Structural subset of CalendarStore used by search. */
export interface SearchCalendarSource {
  listEvents(ownerId: string, filters: { start: unknown; end: unknown; q?: string | null }): EventOccurrence[];
}

/** Structural subset of PeopleStore used by search. */
export interface SearchPeopleSource {
  list(ownerId: string, opts?: ListContactsOptions): ListContactsResult;
}

export interface SearchRoutesOptions {
  /** Mail threads and mail attachments (files). */
  inbox?: SmartInboxEngine;
  /** Loads persisted threads into the inbox before searching. */
  ensureOwnerLoaded?: (ownerId: string) => void;
  /** Calendar source. Takes precedence over calendarDbPath. */
  calendar?: SearchCalendarSource;
  /** Opens a private CalendarStore on this SQLite file (the same file calendar routes use). */
  calendarDbPath?: string;
  /** People source. Takes precedence over peopleDbPath. */
  people?: SearchPeopleSource;
  /** Opens a private PeopleStore on this SQLite file (the same file people routes use). */
  peopleDbPath?: string;
  /** Set false to leave files out even when inbox is present (default true). */
  files?: boolean;
  now?: () => Date;
}

export interface SearchRoutes extends DomainRoutes {
  search(ownerId: string, q: string, scope?: SearchScope, limit?: number): SearchResponse;
}

function parseQuery(raw: string | null): string {
  const q = (raw ?? '').trim();
  if (!q) throw badRequest('q is required', 'INVALID_QUERY');
  if (q.length > MAX_QUERY_LENGTH) throw badRequest(`q must be at most ${MAX_QUERY_LENGTH} characters`, 'INVALID_QUERY');
  return q;
}

function parseScope(raw: string | null): SearchScope {
  if (raw === null || raw === '') return 'all';
  if (!(SEARCH_SCOPES as readonly string[]).includes(raw)) {
    throw badRequest(`scope must be one of: ${SEARCH_SCOPES.join(', ')}`, 'INVALID_SCOPE');
  }
  return raw as SearchScope;
}

function parseLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  if (!/^\d+$/.test(raw)) throw badRequest(`limit must be an integer from 1 to ${MAX_LIMIT}`);
  const n = Number(raw);
  if (n < 1 || n > MAX_LIMIT) throw badRequest(`limit must be an integer from 1 to ${MAX_LIMIT}`);
  return n;
}

function logSourceError(source: string, error: unknown): void {
  console.error(`[quant-mail] search ${source} failed: ${error instanceof Error ? error.message : String(error)}`);
}

export function createSearchRoutes(options: SearchRoutesOptions = {}): SearchRoutes {
  const clock = options.now ?? (() => new Date());
  const owned: Array<{ close(): void }> = [];

  let calendar: SearchCalendarSource | undefined = options.calendar;
  if (!calendar && options.calendarDbPath) {
    const store = new CalendarStore({ dbPath: options.calendarDbPath, now: clock });
    owned.push(store);
    calendar = store;
  }
  let people: SearchPeopleSource | undefined = options.people;
  if (!people && options.peopleDbPath) {
    const store = new PeopleStore({ dbPath: options.peopleDbPath, now: clock });
    owned.push(store);
    people = store;
  }
  const inbox = options.inbox;
  const filesEnabled = options.files !== false;

  const searchMail = (ownerId: string, q: string, limit: number): SearchMailThread[] => {
    if (!inbox) return [];
    const filters: ThreadQueryFilters = { q, limit };
    return inbox.listThreads(ownerId, filters).map(({ messages: _messages, ...summary }) => summary);
  };

  const searchEvents = (ownerId: string, q: string, limit: number): SearchEvent[] => {
    if (!calendar) return [];
    const nowMs = clock().getTime();
    const start = new Date(nowMs - CALENDAR_HALF_WINDOW_DAYS * DAY_MS).toISOString();
    const end = new Date(nowMs + CALENDAR_HALF_WINDOW_DAYS * DAY_MS).toISOString();
    const occurrences = calendar.listEvents(ownerId, { start, end, q });
    // Nearest to now first: upcoming events in start order, then past events newest first.
    const upcoming = occurrences.filter((o) => Date.parse(o.occurrenceEnd) >= nowMs);
    const past = occurrences.filter((o) => Date.parse(o.occurrenceEnd) < nowMs);
    upcoming.sort((a, b) => Date.parse(a.occurrenceStart) - Date.parse(b.occurrenceStart));
    past.sort((a, b) => Date.parse(b.occurrenceStart) - Date.parse(a.occurrenceStart));
    return [...upcoming, ...past].slice(0, limit).map((o) => ({
      id: o.occurrenceId,
      calendarId: o.calendarId,
      title: o.title,
      start: o.occurrenceStart,
      end: o.occurrenceEnd,
      ...(o.location ? { location: o.location } : {}),
    }));
  };

  const searchPeople = (ownerId: string, q: string, limit: number): SearchPerson[] => {
    if (!people) return [];
    return people.list(ownerId, { q, limit }).contacts.slice(0, limit).map((c) => ({
      id: c.id,
      displayName: c.displayName,
      emails: c.emails.map((e) => e.address),
    }));
  };

  const searchFiles = (ownerId: string, q: string, limit: number): SearchFile[] => {
    if (!inbox || !filesEnabled) return [];
    const needle = q.toLowerCase();
    const out: Array<SearchFile & { sortMs: number }> = [];
    for (const thread of inbox.listThreads(ownerId)) {
      for (const message of thread.messages) {
        if (FILE_EXCLUDED_FOLDERS.has(message.folder)) continue;
        for (const att of message.attachments ?? []) {
          if (att.inline && att.contentId) continue; // embedded body images are not files
          if (!att.filename.toLowerCase().includes(needle)) continue;
          const sortMs = Date.parse(message.date);
          out.push({
            id: encodeFileId(message.id, att.id),
            name: att.filename,
            size: att.sizeBytes,
            mimeType: att.contentType,
            updatedAt: message.date,
            sortMs: Number.isNaN(sortMs) ? 0 : sortMs,
          });
        }
      }
    }
    out.sort((a, b) => b.sortMs - a.sortMs || a.name.localeCompare(b.name));
    return out.slice(0, limit).map(({ sortMs: _sortMs, ...file }) => file);
  };

  /** Runs one source; a failing source logs and yields [] so the other sources still answer. */
  const safe = <T>(name: string, fn: () => T[]): T[] => {
    try {
      return fn();
    } catch (error) {
      if (!(error instanceof RouteError) || error.status >= 500) logSourceError(name, error);
      return [];
    }
  };

  const search = (ownerId: string, q: string, scope: SearchScope = 'all', limit = DEFAULT_LIMIT): SearchResponse => {
    const wants = (s: SearchScope): boolean => scope === 'all' || scope === s;
    if (inbox && (wants('mail') || wants('files'))) options.ensureOwnerLoaded?.(ownerId);
    return {
      query: q,
      mail: wants('mail') ? safe('mail', () => searchMail(ownerId, q, limit)) : [],
      events: wants('calendar') ? safe('calendar', () => searchEvents(ownerId, q, limit)) : [],
      people: wants('people') ? safe('people', () => searchPeople(ownerId, q, limit)) : [],
      files: wants('files') ? safe('files', () => searchFiles(ownerId, q, limit)) : [],
    };
  };

  return {
    async handle(ctx: RouteContext): Promise<boolean> {
      if (ctx.pathname !== '/v1/search' && ctx.pathname !== '/v1/search/') return false;
      if (ctx.method !== 'GET') throw new RouteError('METHOD_NOT_ALLOWED', 405, 'Method not allowed; use GET');
      const q = parseQuery(ctx.query.get('q'));
      const scope = parseScope(ctx.query.get('scope'));
      const limit = parseLimit(ctx.query.get('limit'));
      ctx.sendJson(200, search(ctx.ownerId, q, scope, limit));
      return true;
    },
    search,
    close(): void {
      for (const store of owned.splice(0)) {
        try {
          store.close();
        } catch {
          // already closed
        }
      }
    },
  };
}
