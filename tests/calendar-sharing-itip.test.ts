import { afterEach, describe, expect, it } from 'vitest';
import type { CalendarMailMessage, CalendarRoutes } from '../src/calendar-routes.js';
import { ALICE, BOB, CAROL, errorCode, inviteIcs, makeRouter } from './calendar-harness.js';

const routers: CalendarRoutes[] = [];
afterEach(() => {
  while (routers.length > 0) routers.pop()?.close();
});

const IDENTITIES: Record<string, { emails: string[]; handle?: string; displayName?: string }> = {
  [ALICE]: { emails: [ALICE], displayName: 'Alice A' },
  [BOB]: { emails: [], handle: 'bob' },
  [CAROL]: { emails: [CAROL] },
};

function shareSetup() {
  const made = makeRouter({ resolveIdentity: (id) => IDENTITIES[id] });
  routers.push(made.router);
  return made;
}

interface CalendarsBody {
  calendars: { id: string; name: string; shared?: boolean; permission?: string; ownerName?: string }[];
}
interface EventsBody {
  events: { id: string; title: string; shared?: boolean; permission?: string }[];
}

async function teamCalendar(call: ReturnType<typeof shareSetup>['call'], permission: 'view' | 'edit' = 'view') {
  const created = await call('POST', '/v1/calendar/calendars', { name: 'Team' });
  const calendarId = (created.json as { calendar: { id: string } }).calendar.id;
  const ev = await call('POST', '/v1/calendar/events', {
    calendarId,
    title: 'Team sync',
    start: '2027-03-02T09:00:00Z',
    end: '2027-03-02T10:00:00Z',
  });
  const eventId = (ev.json as { event: { id: string } }).event.id;
  await call('PUT', `/v1/calendar/calendars/${calendarId}/shares`, { shares: [{ email: BOB, permission }] });
  return { calendarId, eventId };
}

const RANGE = 'start=2027-03-01T00:00:00Z&end=2027-03-08T00:00:00Z';

describe('shared calendars', () => {
  it('lists calendars shared with the user and their events', async () => {
    const { call } = shareSetup();
    const { calendarId, eventId } = await teamCalendar(call);

    const cals = (await call('GET', '/v1/calendar/calendars', undefined, BOB)).json as CalendarsBody;
    const shared = cals.calendars.filter((c) => c.shared);
    expect(shared).toHaveLength(1);
    expect(shared[0]).toMatchObject({ id: calendarId, name: 'Team', shared: true, permission: 'view', ownerName: 'Alice A' });
    expect(cals.calendars.filter((c) => !c.shared)).toHaveLength(1); // Bob's own default calendar

    const events = (await call('GET', `/v1/calendar/events?${RANGE}`, undefined, BOB)).json as EventsBody;
    expect(events.events.map((e) => e.id)).toEqual([eventId]);
    expect(events.events[0]).toMatchObject({ shared: true, permission: 'view' });

    const one = await call('GET', `/v1/calendar/events/${eventId}`, undefined, BOB);
    expect(one.status).toBe(200);
    // The owner does not see a "shared" marker on their own calendar.
    const own = (await call('GET', `/v1/calendar/calendars`, undefined, ALICE)).json as CalendarsBody;
    expect(own.calendars.some((c) => c.shared)).toBe(false);
  });

  it('does not expose calendars to other users', async () => {
    const { call } = shareSetup();
    await teamCalendar(call);
    const cals = (await call('GET', '/v1/calendar/calendars', undefined, CAROL)).json as CalendarsBody;
    expect(cals.calendars.some((c) => c.shared)).toBe(false);
    const events = (await call('GET', `/v1/calendar/events?${RANGE}`, undefined, CAROL)).json as EventsBody;
    expect(events.events).toHaveLength(0);
  });

  it('matches the grantee by handle address', async () => {
    const { call } = shareSetup();
    await teamCalendar(call); // shared with bob@quantmail.in; Bob's identity only has handle "bob"
    const cals = (await call('GET', '/v1/calendar/calendars', undefined, BOB)).json as CalendarsBody;
    expect(cals.calendars.some((c) => c.shared)).toBe(true);
  });

  it('returns nothing (and does not crash) without resolveIdentity', async () => {
    const plain = makeRouter();
    routers.push(plain.router);
    await teamCalendar(plain.call);
    const cals = (await plain.call('GET', '/v1/calendar/calendars', undefined, BOB)).json as CalendarsBody;
    expect(cals.calendars.some((c) => c.shared)).toBe(false);
    const events = (await plain.call('GET', `/v1/calendar/events?${RANGE}`, undefined, BOB)).json as EventsBody;
    expect(events.events).toHaveLength(0);
  });

  it('a view-only grantee gets 403 on create, update and delete', async () => {
    const { call } = shareSetup();
    const { calendarId, eventId } = await teamCalendar(call, 'view');
    const create = await call(
      'POST',
      '/v1/calendar/events',
      { calendarId, title: 'Sneaky', start: '2027-03-03T09:00:00Z', end: '2027-03-03T10:00:00Z' },
      BOB,
    );
    expect(create.status).toBe(403);
    expect(errorCode(create)).toBe('FORBIDDEN');
    expect((await call('PATCH', `/v1/calendar/events/${eventId}`, { title: 'x' }, BOB)).status).toBe(403);
    expect((await call('DELETE', `/v1/calendar/events/${eventId}`, undefined, BOB)).status).toBe(403);
    const after = (await call('GET', `/v1/calendar/events?${RANGE}`, undefined, ALICE)).json as EventsBody;
    expect(after.events.map((e) => e.title)).toEqual(['Team sync']);
  });

  it('an edit grantee may write, and the owner sees the change', async () => {
    const { call } = shareSetup();
    const { calendarId, eventId } = await teamCalendar(call, 'edit');
    const created = await call(
      'POST',
      '/v1/calendar/events',
      { calendarId, title: 'By Bob', start: '2027-03-03T09:00:00Z', end: '2027-03-03T10:00:00Z' },
      BOB,
    );
    expect(created.status).toBe(201);
    const patched = await call('PATCH', `/v1/calendar/events/${eventId}`, { title: 'Renamed' }, BOB);
    expect(patched.status).toBe(200);
    const ownerView = (await call('GET', `/v1/calendar/events?${RANGE}`, undefined, ALICE)).json as EventsBody;
    expect(ownerView.events.map((e) => e.title).sort()).toEqual(['By Bob', 'Renamed']);
    expect((await call('DELETE', `/v1/calendar/events/${eventId}`, undefined, BOB)).status).toBe(204);
  });

  it('revoking the share removes access immediately', async () => {
    const { call } = shareSetup();
    const { calendarId, eventId } = await teamCalendar(call, 'edit');
    expect((await call('PATCH', `/v1/calendar/events/${eventId}`, { title: 'ok' }, BOB)).status).toBe(200);

    await call('PUT', `/v1/calendar/calendars/${calendarId}/shares`, { shares: [] });

    const cals = (await call('GET', '/v1/calendar/calendars', undefined, BOB)).json as CalendarsBody;
    expect(cals.calendars.some((c) => c.shared)).toBe(false);
    const events = (await call('GET', `/v1/calendar/events?${RANGE}`, undefined, BOB)).json as EventsBody;
    expect(events.events).toHaveLength(0);
    expect((await call('PATCH', `/v1/calendar/events/${eventId}`, { title: 'again' }, BOB)).status).toBe(404);
    const create = await call(
      'POST',
      '/v1/calendar/events',
      { calendarId, title: 'Nope', start: '2027-03-03T09:00:00Z', end: '2027-03-03T10:00:00Z' },
      BOB,
    );
    expect(create.status).toBe(404);
  });

  it('exports a shared calendar for its grantee', async () => {
    const { call } = shareSetup();
    const { calendarId } = await teamCalendar(call);
    const res = await call('GET', `/v1/calendar/export.ics?calendarId=${calendarId}`, undefined, BOB);
    expect(res.status).toBe(200);
    expect(res.raw).toContain('SUMMARY:Team sync');
  });
});

describe('export.ics options', () => {
  async function seed(call: ReturnType<typeof shareSetup>['call']) {
    const cal = await call('POST', '/v1/calendar/calendars', { name: 'Work' });
    const calendarId = (cal.json as { calendar: { id: string } }).calendar.id;
    await call('POST', '/v1/calendar/events', { calendarId, title: 'In work', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' });
    await call('POST', '/v1/calendar/events', { title: 'In default', start: '2027-03-03T09:00:00Z', end: '2027-03-03T10:00:00Z' });
    return calendarId;
  }

  it('filters by calendarId and defaults to PUBLISH', async () => {
    const { call } = shareSetup();
    const calendarId = await seed(call);
    const all = await call('GET', '/v1/calendar/export.ics');
    expect(all.raw).toContain('METHOD:PUBLISH');
    expect(all.raw).toContain('SUMMARY:In work');
    expect(all.raw).toContain('SUMMARY:In default');
    expect(all.headers['X-QuantMail-Truncated']).toBeUndefined();

    const one = await call('GET', `/v1/calendar/export.ics?calendarId=${calendarId}`);
    expect(one.raw).toContain('SUMMARY:In work');
    expect(one.raw).not.toContain('SUMMARY:In default');
    expect(one.headers['content-disposition']).toContain('Work.ics');
  });

  it('supports METHOD=REQUEST and rejects unknown methods', async () => {
    const { call } = shareSetup();
    await seed(call);
    const req = await call('GET', '/v1/calendar/export.ics?method=request');
    expect(req.raw).toContain('METHOD:REQUEST');
    const bad = await call('GET', '/v1/calendar/export.ics?method=CANCEL');
    expect(bad.status).toBe(400);
    expect((await call('GET', '/v1/calendar/export.ics?calendarId=missing')).status).toBe(404);
  });

  it('exports past the old 5000 cap and flags truncation at the configured limit', async () => {
    const small = makeRouter({ exportLimit: 2 });
    routers.push(small.router);
    for (const n of [1, 2, 3]) {
      await small.call('POST', '/v1/calendar/events', { title: `E${n}`, start: `2027-03-0${n}T09:00:00Z`, end: `2027-03-0${n}T10:00:00Z` });
    }
    const res = await small.call('GET', '/v1/calendar/export.ics');
    expect(res.headers['X-QuantMail-Truncated']).toBe('true');
    expect(res.raw?.match(/BEGIN:VEVENT/g)).toHaveLength(2);

    const exact = makeRouter({ exportLimit: 3 });
    routers.push(exact.router);
    for (const n of [1, 2, 3]) {
      await exact.call('POST', '/v1/calendar/events', { title: `E${n}`, start: `2027-03-0${n}T09:00:00Z`, end: `2027-03-0${n}T10:00:00Z` });
    }
    const full = await exact.call('GET', '/v1/calendar/export.ics');
    expect(full.headers['X-QuantMail-Truncated']).toBeUndefined();
    expect(full.raw?.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  });
});

describe('respond sends an iTIP REPLY to an external organizer', () => {
  function replySetup() {
    const sent: { ownerId: string; message: CalendarMailMessage }[] = [];
    const made = makeRouter({
      resolveIdentity: (id) => IDENTITIES[id],
      sendMail: (ownerId, message) => {
        sent.push({ ownerId, message });
      },
    });
    routers.push(made.router);
    return { ...made, sent };
  }

  async function receiveInvite(setup: ReturnType<typeof replySetup>): Promise<string> {
    const result = setup.router.ingestInvite(ALICE, inviteIcs({ sequence: 2 }), { fromEmail: 'org@example.com' });
    expect(result.action).toBe('created');
    return result.eventId ?? '';
  }

  it('builds a METHOD:REPLY with PARTSTAT, UID, SEQUENCE, DTSTAMP and COMMENT', async () => {
    const setup = replySetup();
    const id = await receiveInvite(setup);
    const res = await setup.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'accepted', comment: 'See you there' });
    expect(res.status).toBe(200);
    const body = res.json as { event: { myResponse: string }; replySent: boolean };
    expect(body.replySent).toBe(true);
    expect(body.event.myResponse).toBe('accepted');

    expect(setup.sent).toHaveLength(1);
    const { ownerId, message } = setup.sent[0] ?? { ownerId: '', message: undefined };
    expect(ownerId).toBe(ALICE);
    expect(message?.to).toEqual(['org@example.com']);
    expect(message?.method).toBe('REPLY');
    expect(message?.contentType).toBe('text/calendar; method=REPLY; charset=utf-8');
    const ics = message?.ics ?? '';
    expect(ics).toContain('METHOD:REPLY');
    expect(ics).toContain('UID:ext-1@example.com');
    expect(ics).toContain('SEQUENCE:2');
    expect(ics).toContain('DTSTAMP:20270301T080000Z');
    expect(ics).toContain('ATTENDEE;CN=Alice A;PARTSTAT=ACCEPTED:mailto:alice@quantmail.in');
    expect(ics).toContain('ORGANIZER:mailto:org@example.com');
    expect(ics).toContain('COMMENT:See you there');
    expect(ics).toContain('\r\n');
  });

  it.each([
    ['tentative', 'TENTATIVE'],
    ['declined', 'DECLINED'],
  ])('uses PARTSTAT=%s', async (response, partstat) => {
    const setup = replySetup();
    const id = await receiveInvite(setup);
    await setup.call('POST', `/v1/calendar/events/${id}/respond`, { response });
    expect(setup.sent[0]?.message.ics).toContain(`PARTSTAT=${partstat}`);
  });

  it('skips the mail when sendResponse is false but still records the response', async () => {
    const setup = replySetup();
    const id = await receiveInvite(setup);
    const res = await setup.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'declined', sendResponse: false });
    expect((res.json as { replySent: boolean }).replySent).toBe(false);
    expect(setup.sent).toHaveLength(0);
    const ev = (await setup.call('GET', `/v1/calendar/events/${id}`)).json as { event: { myResponse: string } };
    expect(ev.event.myResponse).toBe('declined');
    expect((await setup.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'accepted', sendResponse: 'yes' })).status).toBe(400);
  });

  it('returns replySent:false without a send dependency and still records the response', async () => {
    const plain = makeRouter();
    routers.push(plain.router);
    const id = plain.router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'org@example.com' }).eventId ?? '';
    const res = await plain.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'accepted' });
    expect(res.status).toBe(200);
    expect((res.json as { replySent: boolean }).replySent).toBe(false);
    const ev = (await plain.call('GET', `/v1/calendar/events/${id}`)).json as { event: { myResponse: string } };
    expect(ev.event.myResponse).toBe('accepted');
  });

  it('records the response and reports replySent:false when sending fails', async () => {
    const failing = makeRouter({
      sendMail: () => {
        throw new Error('smtp down');
      },
    });
    routers.push(failing.router);
    const id = failing.router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'org@example.com' }).eventId ?? '';
    const res = await failing.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'accepted' });
    expect(res.status).toBe(200);
    expect((res.json as { replySent: boolean }).replySent).toBe(false);
  });

  it('does not mail a reply for events the owner organizes', async () => {
    const setup = replySetup();
    const created = await setup.call('POST', '/v1/calendar/events', {
      title: 'Mine',
      start: '2027-03-02T09:00:00Z',
      end: '2027-03-02T10:00:00Z',
    });
    const id = (created.json as { event: { id: string } }).event.id;
    const res = await setup.call('POST', `/v1/calendar/events/${id}/respond`, { response: 'tentative' });
    expect((res.json as { replySent: boolean }).replySent).toBe(false);
    expect(setup.sent).toHaveLength(0);
  });

  it('answers a single occurrence with a RECURRENCE-ID', async () => {
    const setup = replySetup();
    const text = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      'UID:weekly@example.com',
      'DTSTART:20270310T150000Z',
      'DTEND:20270310T160000Z',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'SUMMARY:Weekly',
      'ORGANIZER:mailto:org@example.com',
      `ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:${ALICE}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const id = setup.router.ingestInvite(ALICE, text, { fromEmail: 'org@example.com' }).eventId ?? '';
    await setup.call('POST', `/v1/calendar/events/${id}:2027-03-17T15:00:00.000Z/respond`, { response: 'declined' });
    expect(setup.sent[0]?.message.ics).toContain('RECURRENCE-ID:20270317T150000Z');
    expect(setup.sent[0]?.message.ics).toContain('PARTSTAT=DECLINED');
  });
});

describe('ingestInvite', () => {
  function inviteSetup() {
    const made = makeRouter({ resolveIdentity: (id) => IDENTITIES[id] });
    routers.push(made.router);
    return made;
  }
  const getEvent = async (call: ReturnType<typeof inviteSetup>['call'], id: string) =>
    ((await call('GET', `/v1/calendar/events/${id}`)).json as {
      event: { title: string; status: string; myResponse: string; showAs: string; calendarId: string; attendees: { email: string; response: string }[]; organizer: { email: string } };
    }).event;

  it('creates a tentative event in the default calendar for METHOD:REQUEST', async () => {
    const { router, call } = inviteSetup();
    const result = router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'org@example.com' });
    expect(result.action).toBe('created');
    const ev = await getEvent(call, result.eventId ?? '');
    const defaultId = ((await call('GET', '/v1/calendar/calendars')).json as CalendarsBody).calendars.find((c) => !c.shared)?.id;
    expect(ev).toMatchObject({ title: 'Planning', status: 'confirmed', myResponse: 'none', showAs: 'tentative', calendarId: defaultId });
    expect(ev.organizer.email).toBe('org@example.com');
    expect(ev.attendees).toEqual([{ email: ALICE, type: 'required', response: 'none' }]);
    const listed = (await call('GET', `/v1/calendar/events?start=2027-03-09T00:00:00Z&end=2027-03-12T00:00:00Z`)).json as EventsBody;
    expect(listed.events.map((e) => e.title)).toEqual(['Planning']);
  });

  it('adds the owner as attendee when the invite lists a different address (alias/handle)', async () => {
    const { router, call } = inviteSetup();
    const text = inviteIcs({ attendee: 'bob@quantmail.in' });
    const id = router.ingestInvite(BOB, text, { fromEmail: 'org@example.com' }).eventId ?? '';
    const ev = ((await call('GET', `/v1/calendar/events/${id}`, undefined, BOB)).json as { event: { attendees: { email: string; response: string }[] } }).event;
    expect(ev.attendees).toEqual([{ email: BOB, type: 'required', response: 'none' }]);
  });

  it('updates only when SEQUENCE is higher', async () => {
    const { router, call } = inviteSetup();
    const first = router.ingestInvite(ALICE, inviteIcs({ sequence: 1 }), { fromEmail: 'org@example.com' });
    const id = first.eventId ?? '';
    expect(router.ingestInvite(ALICE, inviteIcs({ sequence: 1, title: 'Same seq' }), { fromEmail: 'org@example.com' })).toEqual({ action: 'ignored' });
    expect(router.ingestInvite(ALICE, inviteIcs({ sequence: 0, title: 'Older' }), { fromEmail: 'org@example.com' })).toEqual({ action: 'ignored' });
    expect((await getEvent(call, id)).title).toBe('Planning');

    await call('POST', `/v1/calendar/events/${id}/respond`, { response: 'accepted' });
    const updated = router.ingestInvite(ALICE, inviteIcs({ sequence: 2, title: 'Planning v2' }), { fromEmail: 'org@example.com' });
    expect(updated).toEqual({ action: 'updated', eventId: id });
    const ev = await getEvent(call, id);
    expect(ev.title).toBe('Planning v2');
    expect(ev.myResponse).toBe('accepted'); // an update keeps the user's earlier answer
  });

  it('marks the event cancelled for METHOD:CANCEL', async () => {
    const { router, call } = inviteSetup();
    const id = router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'org@example.com' }).eventId ?? '';
    const cancelled = router.ingestInvite(ALICE, inviteIcs({ method: 'CANCEL', sequence: 1 }), { fromEmail: 'org@example.com' });
    expect(cancelled).toEqual({ action: 'cancelled', eventId: id });
    expect((await getEvent(call, id)).status).toBe('cancelled');
    const listed = (await call('GET', `/v1/calendar/events?start=2027-03-09T00:00:00Z&end=2027-03-12T00:00:00Z`)).json as EventsBody;
    expect(listed.events).toHaveLength(0);
    expect(router.ingestInvite(ALICE, inviteIcs({ method: 'CANCEL' }), { fromEmail: 'org@example.com' }).action).toBe('cancelled');
    expect(router.ingestInvite(ALICE, inviteIcs({ method: 'CANCEL', uid: 'unknown@x' }), { fromEmail: 'org@example.com' })).toEqual({ action: 'ignored' });
  });

  it('applies an attendee REPLY to an event the owner organizes', async () => {
    const { router, call } = inviteSetup();
    const created = await call('POST', '/v1/calendar/events', {
      title: 'Lunch',
      start: '2027-03-10T12:00:00Z',
      end: '2027-03-10T13:00:00Z',
      attendees: ['ext@example.com', 'other@example.com'],
    });
    const id = (created.json as { event: { id: string } }).event.id;
    const ics = (await call('GET', `/v1/calendar/events/${id}/ics`)).raw ?? '';
    const uid = /UID:(\S+)/.exec(ics)?.[1] ?? '';

    const reply = inviteIcs({ method: 'REPLY', uid, organizer: ALICE, attendee: 'ext@example.com', partstat: 'ACCEPTED', comment: 'yes' });
    expect(router.ingestInvite(ALICE, reply, { fromEmail: 'ext@example.com' })).toEqual({ action: 'reply-applied', eventId: id });
    const ev = await getEvent(call, id);
    expect(ev.attendees.find((a) => a.email === 'ext@example.com')?.response).toBe('accepted');
    expect(ev.attendees.find((a) => a.email === 'other@example.com')?.response).toBe('none');

    const declined = inviteIcs({ method: 'REPLY', uid, organizer: ALICE, attendee: 'ext@example.com', partstat: 'DECLINED' });
    expect(router.ingestInvite(ALICE, declined, { fromEmail: 'ext@example.com' }).action).toBe('reply-applied');
    expect((await getEvent(call, id)).attendees.find((a) => a.email === 'ext@example.com')?.response).toBe('declined');
  });

  it('ignores spoofed, unknown and malformed messages', async () => {
    const { router, call } = inviteSetup();
    // Sender does not match the organizer.
    expect(router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'evil@example.com' })).toEqual({ action: 'ignored' });

    const created = await call('POST', '/v1/calendar/events', {
      title: 'Mine',
      start: '2027-03-10T12:00:00Z',
      end: '2027-03-10T13:00:00Z',
      attendees: ['ext@example.com'],
    });
    const id = (created.json as { event: { id: string } }).event.id;
    const uid = /UID:(\S+)/.exec((await call('GET', `/v1/calendar/events/${id}/ics`)).raw ?? '')?.[1] ?? '';
    // REPLY sent by someone other than the attendee it describes.
    const forged = inviteIcs({ method: 'REPLY', uid, organizer: ALICE, attendee: 'ext@example.com', partstat: 'ACCEPTED' });
    expect(router.ingestInvite(ALICE, forged, { fromEmail: 'evil@example.com' })).toEqual({ action: 'ignored' });
    // REPLY from a non-attendee.
    const stranger = inviteIcs({ method: 'REPLY', uid, organizer: ALICE, attendee: 'nobody@example.com', partstat: 'ACCEPTED' });
    expect(router.ingestInvite(ALICE, stranger, { fromEmail: 'nobody@example.com' })).toEqual({ action: 'ignored' });
    // A REQUEST cannot overwrite an event the owner organizes.
    const takeover = inviteIcs({ uid, sequence: 9, title: 'Hijacked', organizer: 'ext@example.com' });
    expect(router.ingestInvite(ALICE, takeover, { fromEmail: 'ext@example.com' })).toEqual({ action: 'ignored' });
    expect((await getEvent(call, id)).title).toBe('Mine');

    expect(router.ingestInvite(ALICE, '')).toEqual({ action: 'ignored' });
    expect(router.ingestInvite(ALICE, 'not a calendar')).toEqual({ action: 'ignored' });
    expect(router.ingestInvite(ALICE, inviteIcs({ method: 'PUBLISH' }), { fromEmail: 'org@example.com' })).toEqual({ action: 'ignored' });
    expect(router.ingestInvite(ALICE, inviteIcs().replace('DTSTART:20270310T150000Z', 'DTSTART:nonsense'))).toEqual({ action: 'ignored' });
  });

  it('keeps invites of different owners separate', async () => {
    const { router, call } = inviteSetup();
    router.ingestInvite(ALICE, inviteIcs(), { fromEmail: 'org@example.com' });
    router.ingestInvite(BOB, inviteIcs({ attendee: BOB }), { fromEmail: 'org@example.com' });
    const range = 'start=2027-03-09T00:00:00Z&end=2027-03-12T00:00:00Z';
    expect(((await call('GET', `/v1/calendar/events?${range}`, undefined, ALICE)).json as EventsBody).events).toHaveLength(1);
    expect(((await call('GET', `/v1/calendar/events?${range}`, undefined, BOB)).json as EventsBody).events).toHaveLength(1);
  });
});

describe('organizer identity', () => {
  it('uses the owner mail address, not the user id, as organizer', async () => {
    const USER_ID = 'usr_3f1c-organizer';
    const made = makeRouter({
      resolveIdentity: (id) => (id === USER_ID ? { emails: ['dana@quantmail.in'], displayName: 'Dana D' } : undefined),
    });
    routers.push(made.router);
    const res = await made.call(
      'POST',
      '/v1/calendar/events',
      { title: 'Planning', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' },
      USER_ID,
    );
    expect(res.status).toBe(201);
    const event = (res.json as { event: { organizer: { email: string; name?: string } } }).event;
    expect(event.organizer).toEqual({ email: 'dana@quantmail.in', name: 'Dana D' });
  });

  it('prefers the quantmail.in mailbox over an outside signup address', async () => {
    const USER_ID = 'usr_9a2b-recovery';
    const made = makeRouter({
      resolveIdentity: (id) => (id === USER_ID ? { emails: ['dana.personal@example.com'], handle: 'dana' } : undefined),
    });
    routers.push(made.router);
    const res = await made.call(
      'POST',
      '/v1/calendar/events',
      { title: 'Review', start: '2027-03-02T11:00:00Z', end: '2027-03-02T12:00:00Z' },
      USER_ID,
    );
    expect((res.json as { event: { organizer: { email: string } } }).event.organizer.email).toBe('dana@quantmail.in');
  });

  it('falls back to the owner id without an identity', async () => {
    const made = makeRouter();
    routers.push(made.router);
    const res = await made.call('POST', '/v1/calendar/events', { title: 'Solo', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' });
    expect((res.json as { event: { organizer: { email: string } } }).event.organizer.email).toBe(ALICE.toLowerCase());
  });

  it('stamps imported events with the mailbox address and recognises it as an attendee', async () => {
    const USER_ID = 'usr_5e7d-import';
    const made = makeRouter({
      resolveIdentity: (id) => (id === USER_ID ? { emails: ['dana.personal@example.com'], handle: 'dana', displayName: 'Dana D' } : undefined),
    });
    routers.push(made.router);
    const vevent = (uid: string, title: string, extra: string[]): string[] => [
      'BEGIN:VEVENT',
      `UID:${uid}`,
      'DTSTAMP:20270301T000000Z',
      'DTSTART:20270305T090000Z',
      'DTEND:20270305T100000Z',
      `SUMMARY:${title}`,
      ...extra,
      'END:VEVENT',
    ];
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//test//EN',
      ...vevent('import-own@test', 'Own', []),
      ...vevent('import-invited@test', 'Invited', ['ORGANIZER:mailto:org@example.com', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:dana@quantmail.in']),
      'END:VCALENDAR',
      '',
    ].join('\r\n');
    const imported = await made.call('POST', '/v1/calendar/import', { ics }, USER_ID);
    expect(imported.json).toEqual({ imported: 2, skipped: 0 });

    const listed = (await made.call('GET', '/v1/calendar/events?start=2027-03-05T00:00:00Z&end=2027-03-06T00:00:00Z', undefined, USER_ID))
      .json as EventsBody;
    const byTitle = async (title: string) => {
      const id = listed.events.find((e) => e.title === title)?.id ?? '';
      return ((await made.call('GET', `/v1/calendar/events/${id}`, undefined, USER_ID)).json as {
        event: { organizer: { email: string; name?: string }; myResponse: string };
      }).event;
    };
    const own = await byTitle('Own');
    expect(own.organizer).toEqual({ email: 'dana@quantmail.in', name: 'Dana D' });
    expect(own.myResponse).toBe('accepted');
    const invited = await byTitle('Invited');
    expect(invited.organizer.email).toBe('org@example.com');
    expect(invited.myResponse).toBe('accepted');
  });
});
