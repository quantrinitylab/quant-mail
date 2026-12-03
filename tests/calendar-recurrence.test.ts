import { afterEach, describe, expect, it } from 'vitest';
import { CalendarStore, expandSeries, parseRecurrence } from '../src/calendar-engine.js';
import type { CalendarEventRecord, EventOccurrence } from '../src/calendar-engine.js';
import { buildIcs, parseIcs } from '../src/ics.js';
import { RouteError } from '../src/route-context.js';

const ALICE = 'alice@quantmail.in';
const NOW = new Date('2027-03-01T08:00:00.000Z');
const stores: CalendarStore[] = [];

afterEach(() => {
  while (stores.length > 0) stores.pop()?.close();
});

function open(): CalendarStore {
  const store = new CalendarStore({ dbPath: ':memory:', now: () => NOW });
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

const day = (o: EventOccurrence): string => o.occurrenceStart.slice(0, 10);

function create(store: CalendarStore, start: string, recurrence: Record<string, unknown>): CalendarEventRecord {
  const end = new Date(Date.parse(start) + 3_600_000).toISOString();
  return store.createEvent(ALICE, { title: 'Series', start, end, recurrence });
}

function occurrences(store: CalendarStore, from: string, to: string): string[] {
  return store.listEvents(ALICE, { start: from, end: to }).map(day);
}

describe('recurrence: ordinal BYDAY, BYSETPOS, BYMONTH, negative BYMONTHDAY', () => {
  it('expands the 2nd Monday of each month (2MO)', () => {
    const store = open();
    create(store, '2027-03-08T10:00:00Z', { freq: 'MONTHLY', byDay: ['2MO'], count: 3 });
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-08-01T00:00:00Z')).toEqual(['2027-03-08', '2027-04-12', '2027-05-10']);
  });

  it('expands the last Friday of each month (-1FR)', () => {
    const store = open();
    create(store, '2027-03-26T10:00:00Z', { freq: 'MONTHLY', byDay: ['-1FR'], count: 3 });
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-08-01T00:00:00Z')).toEqual(['2027-03-26', '2027-04-30', '2027-05-28']);
  });

  it('expands the last weekday of the month with BYSETPOS=-1', () => {
    const store = open();
    create(store, '2027-03-31T10:00:00Z', {
      freq: 'MONTHLY',
      byDay: ['MO', 'TU', 'WE', 'TH', 'FR'],
      bySetPos: [-1],
      count: 3,
    });
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-08-01T00:00:00Z')).toEqual(['2027-03-31', '2027-04-30', '2027-05-31']);
  });

  it('supports BYSETPOS=1 and several positions', () => {
    const store = open();
    create(store, '2027-03-01T10:00:00Z', { freq: 'MONTHLY', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPos: [1, -1], count: 4 });
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-08-01T00:00:00Z')).toEqual([
      '2027-03-01',
      '2027-03-31',
      '2027-04-01',
      '2027-04-30',
    ]);
  });

  it('treats a negative BYMONTHDAY as counted from the end of the month', () => {
    const store = open();
    create(store, '2027-01-31T10:00:00Z', { freq: 'MONTHLY', byMonthDay: -1, count: 4 });
    expect(occurrences(store, '2027-01-01T00:00:00Z', '2027-06-01T00:00:00Z')).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    const second = open();
    create(second, '2027-01-30T10:00:00Z', { freq: 'MONTHLY', byMonthDay: -2, count: 2 });
    expect(occurrences(second, '2027-01-01T00:00:00Z', '2027-04-01T00:00:00Z')).toEqual(['2027-01-30', '2027-02-27']);
  });

  it('expands YEARLY with BYMONTH and an ordinal BYDAY (US Thanksgiving)', () => {
    const rec = create(open(), '2027-11-25T10:00:00Z', { freq: 'YEARLY', byMonth: [11], byDay: ['4TH'], count: 3 });
    const starts = expandSeries(rec, Date.UTC(2027, 0, 1), Date.UTC(2030, 0, 1)).map((ms) => new Date(ms).toISOString().slice(0, 10));
    expect(starts).toEqual(['2027-11-25', '2028-11-23', '2029-11-22']);
  });

  it('expands YEARLY with several months and a BYMONTHDAY', () => {
    const rec = create(open(), '2027-01-15T10:00:00Z', { freq: 'YEARLY', byMonth: [1, 7], byMonthDay: 15, count: 4 });
    const starts = expandSeries(rec, Date.UTC(2027, 0, 1), Date.UTC(2030, 0, 1)).map((ms) => new Date(ms).toISOString().slice(0, 10));
    expect(starts).toEqual(['2027-01-15', '2027-07-15', '2028-01-15', '2028-07-15']);
  });

  it('keeps the plain YEARLY behaviour (same month and day)', () => {
    const rec = create(open(), '2027-03-10T10:00:00Z', { freq: 'YEARLY', count: 3 });
    const starts = expandSeries(rec, Date.UTC(2027, 0, 1), Date.UTC(2031, 0, 1)).map((ms) => new Date(ms).toISOString().slice(0, 10));
    expect(starts).toEqual(['2027-03-10', '2028-03-10', '2029-03-10']);
  });

  it('respects UNTIL and EXDATE with ordinal rules', () => {
    const store = open();
    const rec = create(store, '2027-03-08T10:00:00Z', { freq: 'MONTHLY', byDay: ['2MO'], until: '2027-05-31T00:00:00Z' });
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-12-01T00:00:00Z')).toEqual(['2027-03-08', '2027-04-12', '2027-05-10']);
    store.deleteEvent(ALICE, `${rec.id}:2027-04-12T10:00:00.000Z`, 'this');
    expect(occurrences(store, '2027-03-01T00:00:00Z', '2027-12-01T00:00:00Z')).toEqual(['2027-03-08', '2027-05-10']);
  });

  it('stays bounded for unbounded and impossible rules', () => {
    const store = open();
    create(store, '2027-03-31T10:00:00Z', { freq: 'MONTHLY', byMonthDay: 31, byDay: ['MO'] }); // 31st that is a Monday
    create(store, '2027-03-01T10:00:00Z', { freq: 'MONTHLY', byDay: ['5MO'], bySetPos: [3] }); // position that never exists
    const started = Date.now();
    expect(store.listEvents(ALICE, { start: '2027-03-01T00:00:00Z', end: '2028-03-01T00:00:00Z' }).length).toBeLessThan(400);
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('validates the new fields', () => {
    expect(codeOf(() => parseRecurrence({ freq: 'WEEKLY', byDay: ['2MO'] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byDay: ['6MO'] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byDay: ['XX'] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byMonthDay: 0 }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byMonthDay: -32 }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byMonth: [3] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'YEARLY', byMonth: [13] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', bySetPos: [1] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'MONTHLY', byDay: ['MO'], bySetPos: [0] }))).toBe('400 INVALID_INPUT');
    expect(codeOf(() => parseRecurrence({ freq: 'DAILY', byDay: ['MO'] }))).toBe('400 INVALID_INPUT');
    expect(parseRecurrence({ freq: 'MONTHLY', byDay: ['-1FR', '+2MO'] }).byDay).toEqual(['-1FR', '2MO']);
  });

  it('round-trips through ICS export and import', () => {
    const store = open();
    const rules: Record<string, unknown>[] = [
      { freq: 'MONTHLY', byDay: ['2MO'], count: 3 },
      { freq: 'MONTHLY', byDay: ['MO', 'TU', 'WE', 'TH', 'FR'], bySetPos: [-1], count: 3 },
      { freq: 'MONTHLY', byMonthDay: -1, count: 3 },
      { freq: 'YEARLY', byMonth: [11], byDay: ['4TH'], count: 3 },
    ];
    const starts = ['2027-03-08T10:00:00Z', '2027-03-31T10:00:00Z', '2027-01-31T10:00:00Z', '2027-11-25T10:00:00Z'];
    const recs = rules.map((rule, i) => create(store, starts[i] ?? '', rule));
    const text = buildIcs(recs, { method: 'PUBLISH', now: NOW });
    expect(text).toContain('BYDAY=2MO');
    expect(text).toContain('BYSETPOS=-1');
    expect(text).toContain('BYMONTHDAY=-1');
    expect(text).toContain('BYMONTH=11');
    const parsed = parseIcs(text);
    expect(parsed.map((p) => p.recurrence)).toEqual(recs.map((r) => r.recurrence));

    const other = open();
    expect(other.importEvents(ALICE, parsed)).toEqual({ imported: 4, skipped: 0 });
    const norm = (list: (CalendarEventRecord['recurrence'] | undefined)[]): string[] => list.map((r) => JSON.stringify(r)).sort();
    expect(norm(other.listEventRecords(ALICE).map((r) => r.recurrence))).toEqual(norm(recs.map((r) => r.recurrence)));
  });

  it('imports ordinal RRULEs written by other clients', () => {
    const text = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:x@example.com',
      'DTSTART:20270308T100000Z',
      'DTEND:20270308T110000Z',
      'RRULE:FREQ=MONTHLY;BYDAY=+2MO,-1FR;BYSETPOS=1;COUNT=2',
      'SUMMARY:Ext',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const [ev] = parseIcs(text);
    expect(ev?.recurrence).toEqual({ freq: 'MONTHLY', interval: 1, byDay: ['2MO', '-1FR'], bySetPos: [1], count: 2 });
  });
});

describe('transactions', () => {
  type Internals = { db: { prepare: (sql: string) => unknown }; saveRecord: (...args: unknown[]) => unknown };

  it('rolls back deleteCalendar when a later statement fails', () => {
    const store = open();
    const work = store.createCalendar(ALICE, { name: 'Work' });
    store.createEvent(ALICE, { calendarId: work.id, title: 'A', start: '2027-03-02T09:00:00Z', end: '2027-03-02T10:00:00Z' });
    store.createEvent(ALICE, { calendarId: work.id, title: 'B', start: '2027-03-03T09:00:00Z', end: '2027-03-03T10:00:00Z' });
    const internals = store as unknown as Internals;
    const original = internals.db.prepare.bind(internals.db);
    internals.db.prepare = (sql: string) => {
      if (sql.startsWith('DELETE FROM cal_calendars')) throw new Error('disk failure');
      return original(sql);
    };
    expect(() => store.deleteCalendar(ALICE, work.id)).toThrow('disk failure');
    internals.db.prepare = original;

    expect(store.listCalendars(ALICE).map((c) => c.id)).toContain(work.id);
    expect(store.listEvents(ALICE, { start: '2027-03-01T00:00:00Z', end: '2027-03-08T00:00:00Z' })).toHaveLength(2);
    // The store is still usable and the delete works once the fault is gone.
    store.deleteCalendar(ALICE, work.id);
    expect(store.listEvents(ALICE, { start: '2027-03-01T00:00:00Z', end: '2027-03-08T00:00:00Z' })).toHaveLength(0);
  });

  it('rolls back a "this and following" split when saving the new series fails', () => {
    const store = open();
    const rec = create(store, '2027-03-02T09:00:00Z', { freq: 'DAILY', count: 6 });
    const internals = store as unknown as Internals;
    const original = internals.saveRecord.bind(store);
    let calls = 0;
    internals.saveRecord = (...args: unknown[]) => {
      calls += 1;
      if (calls === 2) throw new Error('insert failed'); // head saved, tail insert blows up
      return original(...args);
    };
    expect(() => store.updateEvent(ALICE, `${rec.id}:2027-03-04T09:00:00.000Z`, { title: 'Changed' }, 'following')).toThrow('insert failed');
    internals.saveRecord = original;

    const records = store.listEventRecords(ALICE);
    expect(records).toHaveLength(1);
    expect(records[0]?.recurrence?.count).toBe(6);
    expect(records[0]?.sequence).toBe(0);
    expect(store.listEvents(ALICE, { start: '2027-03-01T00:00:00Z', end: '2027-03-31T00:00:00Z' })).toHaveLength(6);
    // A later successful write is not affected by the aborted transaction.
    store.createEvent(ALICE, { title: 'After', start: '2027-03-20T09:00:00Z', end: '2027-03-20T10:00:00Z' });
    expect(store.listEventRecords(ALICE)).toHaveLength(2);
  });

  it('commits a successful split atomically', () => {
    const store = open();
    const rec = create(store, '2027-03-02T09:00:00Z', { freq: 'DAILY', count: 6 });
    const result = store.updateEvent(ALICE, `${rec.id}:2027-03-04T09:00:00.000Z`, { title: 'Changed' }, 'following');
    expect(result.truncated?.recurrence?.count).toBe(2);
    expect(result.record.recurrence?.count).toBe(4);
    expect(store.listEventRecords(ALICE)).toHaveLength(2);
  });
});
