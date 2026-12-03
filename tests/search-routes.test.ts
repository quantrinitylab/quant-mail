import { describe, expect, it } from 'vitest';
import { RouteError, type RouteContext } from '../src/route-context.js';
import { createSearchRoutes, type SearchRoutes, type SearchRoutesOptions } from '../src/search-routes.js';
import { CalendarStore } from '../src/calendar-engine.js';
import { PeopleStore } from '../src/people-engine.js';
import { SmartInboxEngine, type IngestEmailInput } from '../src/smart-inbox.js';

interface Res {
  status: number;
  body: any;
}

async function get(routes: SearchRoutes, ownerId: string, url: string, method = 'GET'): Promise<Res> {
  const parsed = new URL(url, 'http://localhost');
  let out: Res | null = null;
  const ctx: RouteContext = {
    method,
    pathname: parsed.pathname,
    query: parsed.searchParams,
    ownerId,
    req: {} as RouteContext['req'],
    res: {} as RouteContext['res'],
    readJson: async () => ({}),
    sendJson: (status, payload) => {
      out = { status, body: payload };
    },
    sendRaw: (status) => {
      out = { status, body: undefined };
    },
  };
  try {
    if (!(await routes.handle(ctx))) return { status: -1, body: undefined };
  } catch (err) {
    if (err instanceof RouteError) return { status: err.status, body: { error: { code: err.code, message: err.message } } };
    throw err;
  }
  if (!out) throw new Error('no response written');
  return out;
}

const NOW = new Date('2027-03-01T12:00:00Z');
let seq = 0;

function setup(overrides: Partial<SearchRoutesOptions> = {}) {
  const inbox = new SmartInboxEngine();
  const calendar = new CalendarStore({ dbPath: ':memory:', now: () => NOW });
  const people = new PeopleStore({ dbPath: ':memory:', now: () => NOW });
  const routes = createSearchRoutes({ inbox, calendar, people, now: () => NOW, ...overrides });
  const ingest = (over: Partial<IngestEmailInput> = {}) => {
    seq++;
    return inbox.ingestEmail({
      ownerId: 'u1',
      accountId: 'acc1',
      from: 'Alice <alice@partner.com>',
      to: 'me@quantmail.in',
      subject: `Note ${seq}`,
      body: 'Nothing special.',
      messageId: `<search${seq}@test>`,
      date: new Date(Date.UTC(2027, 1, 1, 9, seq)).toISOString(),
      ...over,
    });
  };
  return { inbox, calendar, people, routes, ingest };
}

describe('GET /v1/search', () => {
  it('searches mail, events, people and files', async () => {
    const { calendar, people, routes, ingest } = setup();
    ingest({ subject: 'Roadmap review', body: 'Agenda attached' });
    ingest({ subject: 'Lunch', attachments: [{ filename: 'roadmap-2027.pdf', contentType: 'application/pdf', sizeBytes: 1234 }] });
    ingest({ subject: 'Unrelated' });
    calendar.createEvent('u1', { title: 'Roadmap sync', start: '2027-03-05T09:00:00Z', end: '2027-03-05T10:00:00Z', location: 'Room 4' });
    calendar.createEvent('u1', { title: 'Standup', start: '2027-03-05T11:00:00Z', end: '2027-03-05T11:15:00Z' });
    people.create('u1', { displayName: 'Rhoda Roadmap', emails: ['rhoda@partner.com'] });
    people.create('u1', { displayName: 'Zed', emails: ['zed@partner.com'] });

    const res = await get(routes, 'u1', '/v1/search?q=roadmap');
    expect(res.status).toBe(200);
    expect(res.body.query).toBe('roadmap');
    expect(res.body.mail.some((t: any) => t.subject === 'Unrelated')).toBe(false);
    expect(res.body.mail.some((t: any) => t.subject === 'Roadmap review')).toBe(true);
    expect(res.body.mail.every((t: any) => t.messages === undefined)).toBe(true);
    expect(res.body.events).toEqual([
      expect.objectContaining({ title: 'Roadmap sync', start: '2027-03-05T09:00:00.000Z', end: '2027-03-05T10:00:00.000Z', location: 'Room 4' }),
    ]);
    expect(typeof res.body.events[0].id).toBe('string');
    expect(typeof res.body.events[0].calendarId).toBe('string');
    expect(res.body.people).toEqual([expect.objectContaining({ displayName: 'Rhoda Roadmap', emails: ['rhoda@partner.com'] })]);
    expect(res.body.files).toHaveLength(1);
    expect(res.body.files[0]).toMatchObject({ name: 'roadmap-2027.pdf', size: 1234, mimeType: 'application/pdf' });
    const decoded = Buffer.from(res.body.files[0].id, 'base64url').toString('utf8').split('\n');
    expect(decoded).toHaveLength(2);
    expect(decoded[0]!.length).toBeGreaterThan(0);
  });

  it('limits results to the requested scope', async () => {
    const { calendar, people, routes, ingest } = setup();
    ingest({ subject: 'Budget' });
    calendar.createEvent('u1', { title: 'Budget call', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' });
    people.create('u1', { displayName: 'Budget Bot', emails: ['bot@partner.com'] });

    const mail = await get(routes, 'u1', '/v1/search?q=budget&scope=mail');
    expect(mail.body.mail).toHaveLength(1);
    expect(mail.body.events).toEqual([]);
    expect(mail.body.people).toEqual([]);
    expect(mail.body.files).toEqual([]);

    const cal = await get(routes, 'u1', '/v1/search?q=budget&scope=calendar');
    expect(cal.body.mail).toEqual([]);
    expect(cal.body.events).toHaveLength(1);

    const ppl = await get(routes, 'u1', '/v1/search?q=budget&scope=people');
    expect(ppl.body.people).toHaveLength(1);
    expect(ppl.body.events).toEqual([]);
  });

  it('applies limit and validates parameters', async () => {
    const { routes, ingest } = setup();
    for (let i = 0; i < 5; i++) ingest({ subject: `Report ${i}` });
    expect((await get(routes, 'u1', '/v1/search?q=report&limit=2')).body.mail).toHaveLength(2);
    expect((await get(routes, 'u1', '/v1/search?q=report')).body.mail).toHaveLength(5);

    for (const url of ['/v1/search', '/v1/search?q=', '/v1/search?q=%20%20', `/v1/search?q=${'a'.repeat(201)}`]) {
      const res = await get(routes, 'u1', url);
      expect(res.status, url).toBe(400);
      expect(res.body.error.code).toBe('INVALID_QUERY');
    }
    expect((await get(routes, 'u1', `/v1/search?q=${'a'.repeat(200)}`)).status).toBe(200);
    const scope = await get(routes, 'u1', '/v1/search?q=x&scope=tasks');
    expect(scope.status).toBe(400);
    expect(scope.body.error.code).toBe('INVALID_SCOPE');
    for (const limit of ['0', '51', 'abc', '2.5', '-1']) {
      expect((await get(routes, 'u1', `/v1/search?q=x&limit=${limit}`)).status, limit).toBe(400);
    }
    expect((await get(routes, 'u1', '/v1/search?q=x&limit=50')).status).toBe(200);
    expect((await get(routes, 'u1', '/v1/search?q=x', 'POST')).status).toBe(405);
    expect((await get(routes, 'u1', '/v1/searchx?q=x')).status).toBe(-1);
  });

  it('returns empty arrays for missing sources', async () => {
    const routes = createSearchRoutes();
    const res = await get(routes, 'u1', '/v1/search?q=anything');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ query: 'anything', mail: [], events: [], people: [], files: [] });
  });

  it('isolates owners', async () => {
    const { calendar, people, routes, ingest } = setup();
    ingest({ ownerId: 'u2', subject: 'Secret plan', attachments: [{ filename: 'secret.txt', contentType: 'text/plain', sizeBytes: 5 }] });
    calendar.createEvent('u2', { title: 'Secret meeting', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' });
    people.create('u2', { displayName: 'Secret Agent', emails: ['agent@partner.com'] });
    const res = await get(routes, 'u1', '/v1/search?q=secret');
    expect(res.body).toEqual({ query: 'secret', mail: [], events: [], people: [], files: [] });
    const own = await get(routes, 'u2', '/v1/search?q=secret');
    expect(own.body.mail).toHaveLength(1);
    expect(own.body.events).toHaveLength(1);
    expect(own.body.people).toHaveLength(1);
    expect(own.body.files).toHaveLength(1);
  });

  it('excludes trash and spam attachments and events outside the window', async () => {
    const { inbox, calendar, routes, ingest } = setup();
    const trashed = ingest({ attachments: [{ filename: 'invoice-old.pdf', contentType: 'application/pdf', sizeBytes: 10 }] });
    inbox.updateThreadState('u1', trashed.thread.threadId, { folder: 'TRASH' });
    ingest({ attachments: [{ filename: 'invoice-new.pdf', contentType: 'application/pdf', sizeBytes: 10 }] });
    calendar.createEvent('u1', { title: 'Invoice review', start: '2028-06-01T09:00:00Z', end: '2028-06-01T10:00:00Z' });
    const res = await get(routes, 'u1', '/v1/search?q=invoice&scope=all');
    expect(res.body.files.map((f: any) => f.name)).toEqual(['invoice-new.pdf']);
    expect(res.body.events).toEqual([]);
  });

  it('keeps answering when one source throws', async () => {
    const { routes: _unused, ...rest } = setup();
    const routes = createSearchRoutes({
      inbox: rest.inbox,
      people: {
        list: () => {
          throw new Error('boom');
        },
      },
    });
    rest.ingest({ subject: 'Resilient' });
    const original = console.error;
    console.error = () => undefined;
    try {
      const res = await get(routes, 'u1', '/v1/search?q=resilient');
      expect(res.status).toBe(200);
      expect(res.body.mail).toHaveLength(1);
      expect(res.body.people).toEqual([]);
    } finally {
      console.error = original;
    }
  });
});
