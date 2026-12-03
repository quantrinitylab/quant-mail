/**
 * Suite-wide search (GET /v1/search) plus the client-side search history.
 * History lives in localStorage only; nothing about it is sent to the server.
 */
import { request } from './api';
import type { MailThread } from './api-mail';

export type SearchScope = 'all' | 'mail' | 'calendar' | 'people' | 'files';

export interface SearchEventHit {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  location?: string;
}

export interface SearchPersonHit {
  id: string;
  displayName: string;
  emails: Array<string | { address?: string }>;
}

export interface SearchFileHit {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  updatedAt: string;
}

export interface SuiteSearchResult {
  query: string;
  mail: MailThread[];
  events: SearchEventHit[];
  people: SearchPersonHit[];
  files: SearchFileHit[];
}

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_GROUP_LIMIT = 5;

export async function suiteSearch(
  q: string,
  options: { scope?: SearchScope; limit?: number; includeDeleted?: boolean } = {},
): Promise<SuiteSearchResult> {
  const params = new URLSearchParams({ q: q.trim().slice(0, 200) });
  params.set('scope', options.scope ?? 'all');
  params.set('limit', String(options.limit ?? SEARCH_GROUP_LIMIT));
  if (options.includeDeleted) params.set('includeDeleted', 'true');
  const data = await request<Partial<SuiteSearchResult>>(`/v1/search?${params.toString()}`);
  const list = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
  return {
    query: typeof data?.query === 'string' ? data.query : q,
    mail: list(data?.mail),
    events: list(data?.events),
    people: list(data?.people),
    files: list(data?.files),
  };
}

export function personEmail(person: SearchPersonHit): string {
  const first = person.emails?.[0];
  if (!first) return '';
  return typeof first === 'string' ? first : (first.address ?? '');
}

/* ------------------------------------------------------------------ */
/* History                                                             */
/* ------------------------------------------------------------------ */

export const SEARCH_HISTORY_KEY = 'quantmail.searchHistory';
const HISTORY_MAX = 10;

export function readSearchHistory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(SEARCH_HISTORY_KEY) ?? '[]') as unknown;
    return Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, HISTORY_MAX)
      : [];
  } catch {
    return [];
  }
}

export function addSearchHistory(query: string): string[] {
  const value = query.trim();
  if (value.length < SEARCH_MIN_CHARS) return readSearchHistory();
  const next = [value, ...readSearchHistory().filter((item) => item.toLowerCase() !== value.toLowerCase())].slice(
    0,
    HISTORY_MAX,
  );
  try {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Storage can be blocked or full; history is a convenience only.
  }
  return next;
}

export function removeSearchHistory(query: string): string[] {
  const next = readSearchHistory().filter((item) => item !== query);
  try {
    window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearSearchHistory(): void {
  try {
    window.localStorage.removeItem(SEARCH_HISTORY_KEY);
  } catch {
    // ignore
  }
}
