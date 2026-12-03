import { createCalendarRoutes } from '../src/calendar-routes.js';
import type { CalendarRoutes, CalendarRoutesOptions } from '../src/calendar-routes.js';
import { RouteError } from '../src/route-context.js';
import type { RouteContext } from '../src/route-context.js';

export const ALICE = 'alice@quantmail.in';
export const BOB = 'bob@quantmail.in';
export const CAROL = 'carol@quantmail.in';
export const NOW = new Date('2027-03-01T08:00:00.000Z');

export interface Sent {
  status: number;
  json?: unknown;
  raw?: string;
  headers: Record<string, string>;
  handled: boolean;
}

export function makeRouter(options: Partial<CalendarRoutesOptions> = {}): {
  router: CalendarRoutes;
  call: (method: string, path: string, body?: Record<string, unknown>, ownerId?: string) => Promise<Sent>;
} {
  const router = createCalendarRoutes({ dbPath: ':memory:', now: () => NOW, ...options });
  async function call(method: string, path: string, body?: Record<string, unknown>, ownerId = ALICE): Promise<Sent> {
    const url = new URL(path, 'http://localhost');
    let sent: Omit<Sent, 'handled'> = { status: 0, headers: {} };
    const ctx = {
      method,
      pathname: url.pathname,
      query: url.searchParams,
      ownerId,
      req: {} as RouteContext['req'],
      res: {} as RouteContext['res'],
      readJson: async () => body ?? {},
      sendJson: (status: number, payload: unknown, extraHeaders?: Record<string, string>) => {
        sent = { status, json: payload, headers: extraHeaders ?? {} };
      },
      sendRaw: (status: number, raw: Buffer | string, headers: Record<string, string>) => {
        sent = { status, raw: raw.toString(), headers };
      },
    } satisfies RouteContext;
    try {
      const handled = await router.handle(ctx);
      return { ...sent, handled };
    } catch (error) {
      if (!(error instanceof RouteError)) throw error;
      return { status: error.status, json: { error: { code: error.code, message: error.message } }, headers: {}, handled: true };
    }
  }
  return { router, call };
}

export const errorCode = (res: Sent): string | undefined => (res.json as { error?: { code: string } }).error?.code;

interface InviteOptions {
  method?: string;
  uid?: string;
  sequence?: number;
  title?: string;
  organizer?: string;
  attendee?: string;
  partstat?: string;
  comment?: string;
}

/** Minimal iTIP message used by the inbound tests. */
export function inviteIcs(o: InviteOptions = {}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Other//Mail//EN',
    `METHOD:${o.method ?? 'REQUEST'}`,
    'BEGIN:VEVENT',
    `UID:${o.uid ?? 'ext-1@example.com'}`,
    'DTSTAMP:20270301T080000Z',
    'DTSTART:20270310T150000Z',
    'DTEND:20270310T160000Z',
    `SEQUENCE:${o.sequence ?? 0}`,
    `SUMMARY:${o.title ?? 'Planning'}`,
    `ORGANIZER:mailto:${o.organizer ?? 'org@example.com'}`,
    `ATTENDEE;PARTSTAT=${o.partstat ?? 'NEEDS-ACTION'}:mailto:${o.attendee ?? ALICE}`,
  ];
  if (o.comment) lines.push(`COMMENT:${o.comment}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
