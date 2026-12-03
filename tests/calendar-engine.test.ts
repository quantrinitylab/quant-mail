import { afterEach, describe, expect, it } from 'vitest';
import { CalendarStore, type EventOccurrence } from '../src/calendar-engine.js';
import { buildIcs, escapeText, foldLine, parseIcs } from '../src/ics.js';
import { RouteError } from '../src/route-context.js';

const ALICE = 'alice@quantmail.in';
const BOB = 'bob@quantmail.in';
const NOW = new Date('2027-03-01T08:00:00.000Z');
const stores: CalendarStore[] = [];

afterEach(() => {
  while (stores.length > 0) stores.pop()?.close();
});

function open(now: Date = NOW): CalendarStore {
  const store = new CalendarStore({ dbPath: ':memory:', now: () => now });
  stores.push(store);
  return store;
}

function codeOf(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    if (error instanceof RouteError) return `${error.status} ${error.code}`;
    throw error;
  }
  throw new Error('expected a RouteError');
}

const list = (store: CalendarStore, start: string, end: string, owner = ALICE): EventOccurrence[] =>
  store.listEvents(owner, { start, end });

describe('calendar engine', () => {
  it('auto-creates the default calendar and refuses to delete it', () => {
    const store = open();
    const [cal] = store.listCalendars(ALICE);
    expect(cal).toMatchObject({ name: 'Calendar', color: 'blue', isDefault: true, visible: true, shares: [] });
    expect(codeOf(() => store.deleteCalendar(ALICE, cal?.id ?? ''))).toBe('409 DEFAULT_CALENDAR');
  });

  it('deleting a calendar deletes its events', () => {
    const store = open();
    const work = store.createCalendar(ALICE, { name: 'Work', color: 'green' });
    store.createEvent(ALICE, { calendarId: work.id, title: 'Standup', start: '2027-03-02T09:00:00Z', end: '2027-03-02T09:15:00Z' });
    expect(list(store, '2027-03-01T00:00:00Z', '2027-03-08T00:00:00Z')).toHaveLength(1);
    store.deleteCalendar(ALICE, work.id);
    expect(list(store, '2027-03-01T00:00:00Z', '2027-03-08T00:00:00Z')).toHaveLength(0);
  });

  it('creates events with defaults and isolates owners', () => {
    const store = open();
    const rec = store.createEvent(ALICE, {
      title: 'Lunch',
      start: '2027-03-02T12:00:00Z',
      end: '2027-03-02T13:00:00Z',
      onlineMeeting: true,
    });
    expect(rec).toMatchObject({ reminderMinutes: 15, showAs: 'busy', myResponse: 'accepted', organizer: { email: ALICE } });
    expect(rec.onlineMeetingUrl).toMatch(/^https:\/\/quantmail\.in\/meet\/[A-Za-z0-9_-]+$/);
    expect(codeOf(() => store.getEvent(BOB, rec.id))).toBe('404 NOT_FOUND');
    expect(list(store, '2027-03-01T00:00:00Z', '2027-03-08T00:00:00Z', BOB)).toHaveLength(0);
  });

  it('validates input', () => {
    const store = open();
    expect(codeOf(() => store.createEvent(ALICE, { title: 'x', start: '2027-03-02T12:00:00Z', end: '2027-03-02T11:00:00Z' }))).toBe(
      '400 INVALID_INPUT',
    );
    expect(codeOf(() => store.createEvent(ALICE, { title: 'x', start: '2027-03-02T12:00:00Z', end: '2027-03-03T12:00:00Z', isAllDay: true }))).toBe(
      '400 INVALID_INPUT',
    );
    expect(codeOf(() => store.createEvent(ALICE, { title: 'x', start: 'tomorrow', end: '2027-03-03' }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => list(store, '2027-01-01T00:00:00Z', '2028-06-01T00:00:00Z'))).toBe('400 RANGE_TOO_LARGE');
  });

  it('expands weekly byDay series', () => {
    const store = open();
    store.createEvent(ALICE, {
      title: 'Gym',
      start: '2027-03-01T18:00:00Z',
      end: '2027-03-01T19:00:00Z',
      recurrence: { freq: 'WEEKLY', interval: 1, byDay: ['MO', 'WE', 'FR'], count: 6 },
    });
    const occ = list(store, '2027-02-01T00:00:00Z', '2027-05-01T00:00:00Z');
    expect(occ.map((o) => o.occurrenceStart.slice(0, 10))).toEqual([
      '2027-03-01',
      '2027-03-03',
      '2027-03-05',
      '2027-03-08',
      '2027-03-10',
      '2027-03-12',
    ]);
  });

  it('keeps the local wall-clock time across a DST change', () => {
    const store = open();
    store.createEvent(ALICE, {
      title: 'Sync',
      start: '2027-03-08T14:00:00Z', // Mon 09:00 EST
      end: '2027-03-08T14:30:00Z',
      timeZone: 'America/New_York',
      recurrence: { freq: 'WEEKLY', interval: 1 },
    });
    const occ = list(store, '2027-03-01T00:00:00Z', '2027-03-23T00:00:00Z');
    expect(occ.map((o) => o.occurrenceStart)).toEqual([
      '2027-03-08T14:00:00.000Z',
      '2027-03-15T13:00:00.000Z', // Mon 09:00 EDT after DST starts on March 14
      '2027-03-22T13:00:00.000Z',
    ]);
  });

  it('edits and deletes single occurrences (scope=this)', () => {
    const store = open();
    const rec = store.createEvent(ALICE, {
      title: 'Daily',
      start: '2027-03-01T10:00:00Z',
      end: '2027-03-01T10:30:00Z',
      recurrence: { freq: 'DAILY', interval: 1, count: 5 },
    });
    const second = `${rec.id}:2027-03-02T10:00:00.000Z`;
    const third = `${rec.id}:2027-03-03T10:00:00.000Z`;
    const updated = store.updateEvent(ALICE, second, { title: 'Moved', start: '2027-03-02T15:00:00Z' }, 'this');
    expect(updated.event).toMatchObject({ title: 'Moved', start: '2027-03-02T15:00:00.000Z', end: '2027-03-02T15:30:00.000Z' });
    store.deleteEvent(ALICE, third, 'this');
    const occ = list(store, '2027-03-01T00:00:00Z', '2027-03-10T00:00:00Z');
    expect(occ.map((o) => [o.title, o.occurrenceStart])).toEqual([
      ['Daily', '2027-03-01T10:00:00.000Z'],
      ['Moved', '2027-03-02T15:00:00.000Z'],
      ['Daily', '2027-03-04T10:00:00.000Z'],
      ['Daily', '2027-03-05T10:00:00.000Z'],
    ]);
    expect(occ[1]?.isException).toBe(true);
    expect(codeOf(() => store.getEvent(ALICE, third))).toBe('404 NOT_FOUND');
  });

  it('splits a series for scope=following', () => {
    const store = open();
    const rec = store.createEvent(ALICE, {
      title: 'Review',
      start: '2027-03-01T10:00:00Z',
      end: '2027-03-01T11:00:00Z',
      recurrence: { freq: 'DAILY', interval: 1, count: 6 },
    });
    const result = store.updateEvent(ALICE, `${rec.id}:2027-03-04T10:00:00.000Z`, { title: 'Review v2' }, 'following');
    expect(result.truncated?.recurrence?.count).toBe(3);
    expect(result.record.recurrence?.count).toBe(3);
    const titles = list(store, '2027-03-01T00:00:00Z', '2027-03-10T00:00:00Z').map((o) => o.title);
    expect(titles).toEqual(['Review', 'Review', 'Review', 'Review v2', 'Review v2', 'Review v2']);

    store.deleteEvent(ALICE, `${result.record.id}:2027-03-05T10:00:00.000Z`, 'following');
    expect(list(store, '2027-03-01T00:00:00Z', '2027-03-10T00:00:00Z')).toHaveLength(4);
  });

  it('records RSVP responses', () => {
    const store = open();
    const rec = store.createEvent(ALICE, {
      title: 'Planning',
      start: '2027-03-02T10:00:00Z',
      end: '2027-03-02T11:00:00Z',
      attendees: [{ email: BOB }],
    });
    const { event } = store.respond(ALICE, rec.id, { response: 'tentative' });
    expect(event.myResponse).toBe('tentative');
    expect(codeOf(() => store.respond(ALICE, rec.id, { response: 'maybe' }))).toBe('400 INVALID_INPUT');
  });

  it('computes availability inside work hours on weekdays', () => {
    const store = open();
    store.createEvent(ALICE, { title: 'Busy', start: '2027-03-01T09:00:00Z', end: '2027-03-01T10:00:00Z' });
    store.createEvent(ALICE, { title: 'Free', start: '2027-03-01T10:00:00Z', end: '2027-03-01T11:00:00Z', showAs: 'free' });
    const { busy, free } = store.availability(ALICE, {
      start: '2027-03-01T00:00:00Z',
      end: '2027-03-02T00:00:00Z',
      durationMinutes: '60',
      workStart: '09:00',
      workEnd: '12:00',
    });
    expect(busy).toEqual([{ start: '2027-03-01T09:00:00.000Z', end: '2027-03-01T10:00:00.000Z' }]);
    expect(free.map((s) => s.start)).toEqual(['2027-03-01T10:00:00.000Z', '2027-03-01T11:00:00.000Z']);
    // Saturday has no working hours.
    expect(store.availability(ALICE, { start: '2027-03-06T00:00:00Z', end: '2027-03-07T00:00:00Z' }).free).toEqual([]);
  });

  it('lists due reminders', () => {
    const store = open(new Date('2027-03-02T09:00:00Z'));
    store.createEvent(ALICE, { title: 'Soon', start: '2027-03-02T09:30:00Z', end: '2027-03-02T10:00:00Z' });
    store.createEvent(ALICE, { title: 'Later', start: '2027-03-02T15:00:00Z', end: '2027-03-02T16:00:00Z' });
    const reminders = store.reminders(ALICE, '60');
    expect(reminders).toEqual([
      expect.objectContaining({ title: 'Soon', remindAt: '2027-03-02T09:15:00.000Z', occurrenceStart: '2027-03-02T09:30:00.000Z' }),
    ]);
  });
});

describe('ics', () => {
  it('escapes text and folds long lines on UTF-8 boundaries', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    const folded = foldLine(`SUMMARY:${'é'.repeat(60)}`);
    for (const line of folded.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(60)}`);
  });

  it('exports RRULE, EXDATE, VTIMEZONE and overrides, and round-trips through import', () => {
    const store = open();
    const rec = store.createEvent(ALICE, {
      title: 'Team, weekly; sync',
      start: '2027-03-08T14:00:00Z',
      end: '2027-03-08T14:30:00Z',
      timeZone: 'America/New_York',
      attendees: [{ email: BOB, name: 'Bob' }],
      recurrence: { freq: 'WEEKLY', interval: 1, count: 4 },
    });
    store.deleteEvent(ALICE, `${rec.id}:2027-03-15T13:00:00.000Z`, 'this');
    store.updateEvent(ALICE, `${rec.id}:2027-03-22T13:00:00.000Z`, { title: 'Special' }, 'this');
    const record = store.getEventRecord(ALICE, rec.id);
    const text = buildIcs([record], { method: 'REQUEST', now: NOW });

    expect(text.endsWith('\r\n')).toBe(true);
    expect(text).not.toMatch(/[^\r]\n/);
    expect(text).toContain('PRODID:-//QuantMail//Calendar//EN');
    expect(text).toContain('METHOD:REQUEST');
    expect(text).toContain('BEGIN:VTIMEZONE');
    expect(text).toContain('DTSTART;TZID=America/New_York:20270308T090000');
    expect(text).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4');
    expect(text).toContain('EXDATE;TZID=America/New_York:20270315T090000');
    expect(text).toContain('RECURRENCE-ID;TZID=America/New_York:20270322T090000');
    expect(text).toContain('SUMMARY:Team\\, weekly\\; sync');
    for (const line of text.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(text.replace(/\r\n /g, '')).toContain('ATTENDEE;CN=Bob;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:bob@quantmail.in');
    expect(text).toContain('TRIGGER:-PT15M');

    const [parsed] = parseIcs(text);
    expect(parsed).toMatchObject({
      uid: record.uid,
      title: 'Team, weekly; sync',
      start: '2027-03-08T14:00:00.000Z',
      timeZone: 'America/New_York',
      recurrence: { freq: 'WEEKLY', interval: 1, count: 4 },
      exdates: ['2027-03-15T13:00:00.000Z'],
      reminderMinutes: 15,
      organizer: { email: ALICE },
    });
    expect(parsed?.overrides).toEqual([{ recurrenceId: '2027-03-22T13:00:00.000Z', title: 'Special' }]);

    const other = open();
    expect(other.importEvents(BOB, parseIcs(text))).toEqual({ imported: 1, skipped: 0 });
    const occ = list(other, '2027-03-01T00:00:00Z', '2027-04-30T00:00:00Z', BOB);
    expect(occ.map((o) => [o.title, o.occurrenceStart])).toEqual([
      ['Team, weekly; sync', '2027-03-08T14:00:00.000Z'],
      ['Special', '2027-03-22T13:00:00.000Z'],
      ['Team, weekly; sync', '2027-03-29T13:00:00.000Z'],
    ]);
    expect(occ[0]?.myResponse).toBe('none');
  });

  it('imports all-day events and updates by UID', () => {
    const store = open();
    const ics = (title: string, seq: number) =>
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'BEGIN:VEVENT',
        'UID:holiday-1@example.com',
        `SEQUENCE:${seq}`,
        'DTSTART;VALUE=DATE:20270310',
        'DTEND;VALUE=DATE:20270311',
        `SUMMARY:${title}`,
        'DESCRIPTION:Line one\\nLine two that is long enough to be folded by a sender at seventy-five oc',
        ' tets',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n');
    store.importEvents(ALICE, parseIcs(ics('Holiday', 0)));
    store.importEvents(ALICE, parseIcs(ics('Holiday (moved)', 1)));
    const occ = list(store, '2027-03-01T00:00:00Z', '2027-03-31T00:00:00Z');
    expect(occ).toHaveLength(1);
    expect(occ[0]).toMatchObject({ title: 'Holiday (moved)', isAllDay: true, start: '2027-03-10T00:00:00.000Z', showAs: 'free' });
    expect(occ[0]?.description).toBe('Line one\nLine two that is long enough to be folded by a sender at seventy-five octets');
  });
});
