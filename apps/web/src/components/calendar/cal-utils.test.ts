import { describe, expect, it } from 'vitest';
import type { CalendarEvent, CalendarPrefs, EventOccurrence } from '@/lib/api-calendar';
import {
  addMonths,
  attendeeAddresses,
  dayKey,
  describeRecurrence,
  detectPreset,
  fmtDuration,
  isAllDayRow,
  layoutColumns,
  nextHalfHour,
  occurrenceSpan,
  overlapsDay,
  parseDayKey,
  parseHHMM,
  presetRecurrence,
  shiftAnchor,
  startOfWeek,
  utcToZoned,
  visibleDays,
  weekdayShort,
  zonedToUtc,
  type RepeatPreset,
} from './cal-utils';

const prefs: CalendarPrefs = {
  weekStart: 0,
  workDays: [1, 2, 3, 4, 5],
  workStart: '09:00',
  workEnd: '17:00',
  defaultView: 'week',
};

// Local-time dates so the assertions hold in any machine time zone.
const day = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const keys = (days: Date[]) => days.map(dayKey);

describe('calendar date math', () => {
  it('clamps month shifts to the last day of the target month', () => {
    expect(dayKey(addMonths(day(2026, 1, 31), 1))).toBe('2026-02-28');
    expect(dayKey(addMonths(day(2028, 1, 31), 1))).toBe('2028-02-29');
    expect(dayKey(addMonths(day(2026, 3, 31), -1))).toBe('2026-02-28');
    expect(dayKey(shiftAnchor('month', day(2026, 1, 31), 1))).toBe('2026-02-28');
  });

  it('starts the week on the configured weekday', () => {
    const saturday = day(2026, 12, 5);
    expect(dayKey(startOfWeek(saturday, 0))).toBe('2026-11-29');
    expect(dayKey(startOfWeek(saturday, 1))).toBe('2026-11-30');
    expect(dayKey(startOfWeek(day(2026, 11, 29), 0))).toBe('2026-11-29');
  });

  it('round-trips day keys and parses HH:MM inputs', () => {
    expect(dayKey(parseDayKey('2026-03-09'))).toBe('2026-03-09');
    expect(parseHHMM('09:30')).toBe(570);
    expect(parseHHMM('24:00')).toBe(1439);
    expect(parseHHMM('9am', 7)).toBe(7);
  });

  it('rounds new-event starts up to the next half hour', () => {
    expect(nextHalfHour(day(2026, 12, 5, 10, 5)).getMinutes()).toBe(30);
    const onHalf = nextHalfHour(day(2026, 12, 5, 10, 30));
    expect([onHalf.getHours(), onHalf.getMinutes()]).toEqual([11, 0]);
    const late = nextHalfHour(day(2026, 12, 5, 23, 45));
    expect(dayKey(late)).toBe('2026-12-06');
    expect(late.getHours()).toBe(0);
  });

  it('formats durations', () => {
    expect(fmtDuration(45)).toBe('45 min');
    expect(fmtDuration(60)).toBe('1 h');
    expect(fmtDuration(90)).toBe('1 h 30 min');
  });
});

describe('visibleDays', () => {
  it('shows the coming work week after the last work day', () => {
    expect(keys(visibleDays('workweek', day(2026, 12, 5), prefs))).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
    ]);
    expect(keys(visibleDays('workweek', day(2026, 12, 2), prefs))).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
    ]);
    // Sunday before the work days still belongs to the week it starts.
    expect(keys(visibleDays('workweek', day(2026, 11, 29), prefs))[0]).toBe('2026-11-30');
  });

  it('falls back to Monday-Friday when no work days are set', () => {
    expect(visibleDays('workweek', day(2026, 12, 2), { ...prefs, workDays: [] })).toHaveLength(5);
  });

  it('builds the month grid, agenda range and multi-day views', () => {
    const month = visibleDays('month', day(2026, 12, 17), prefs);
    expect(month).toHaveLength(42);
    expect(dayKey(month[0]!)).toBe('2026-11-29');
    expect(visibleDays('agenda', day(2026, 12, 5), prefs)).toHaveLength(14);
    expect(keys(visibleDays('3day', day(2026, 12, 31), prefs))).toEqual(['2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('spans and layout', () => {
  const occ = (over: Partial<EventOccurrence>): EventOccurrence =>
    ({ id: 'evt_1', timeZone: 'UTC', isAllDay: false, ...over }) as EventOccurrence;

  it('reads all-day spans as calendar dates and never returns an empty span', () => {
    const span = occurrenceSpan(
      occ({ isAllDay: true, occurrenceStart: '2026-12-05T00:00:00Z', occurrenceEnd: '2026-12-05T00:00:00Z' }),
    );
    expect(span.allDay).toBe(true);
    expect(dayKey(span.start)).toBe('2026-12-05');
    expect(dayKey(span.end)).toBe('2026-12-06');
    expect(overlapsDay(span, day(2026, 12, 5))).toBe(true);
    expect(overlapsDay(span, day(2026, 12, 6))).toBe(false);
  });

  it('puts timed events of 24 hours or more in the all-day row', () => {
    expect(isAllDayRow({ start: day(2026, 12, 5, 9), end: day(2026, 12, 6, 9), allDay: false })).toBe(true);
    expect(isAllDayRow({ start: day(2026, 12, 5, 9), end: day(2026, 12, 5, 10), allDay: false })).toBe(false);
  });

  it('packs overlapping events side by side per cluster', () => {
    const slots = layoutColumns([
      { key: 'a', start: 0, end: 60 },
      { key: 'b', start: 30, end: 90 },
      { key: 'c', start: 60, end: 120 },
      { key: 'd', start: 200, end: 230 },
    ]);
    expect(slots.get('a')).toEqual({ col: 0, cols: 2 });
    expect(slots.get('b')).toEqual({ col: 1, cols: 2 });
    expect(slots.get('c')).toEqual({ col: 0, cols: 2 });
    expect(slots.get('d')).toEqual({ col: 0, cols: 1 });
  });
});

describe('time zones', () => {
  it('converts wall-clock times to UTC and back', () => {
    expect(zonedToUtc('2026-12-05', '09:00', 'Asia/Kolkata').toISOString()).toBe('2026-12-05T03:30:00.000Z');
    expect(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe('2026-12-01T14:00:00.000Z');
    expect(utcToZoned(new Date('2026-12-05T03:30:00Z'), 'Asia/Kolkata')).toEqual({ date: '2026-12-05', time: '09:00' });
    expect(utcToZoned(new Date('2026-12-05T23:30:00Z'), 'Asia/Kolkata')).toEqual({ date: '2026-12-06', time: '05:00' });
  });

  it('moves a skipped spring-forward time ahead by the gap', () => {
    // 02:30 does not exist on these days; it becomes 03:30 in the new offset.
    expect(zonedToUtc('2026-03-08', '02:30', 'America/New_York').toISOString()).toBe('2026-03-08T07:30:00.000Z');
    expect(zonedToUtc('2026-03-29', '02:30', 'Europe/Berlin').toISOString()).toBe('2026-03-29T01:30:00.000Z');
    expect(utcToZoned(zonedToUtc('2026-03-08', '02:30', 'America/New_York'), 'America/New_York')).toEqual({
      date: '2026-03-08',
      time: '03:30',
    });
  });

  it('picks the earlier instant for a repeated fall-back time', () => {
    expect(zonedToUtc('2026-10-25', '02:30', 'Europe/Berlin').toISOString()).toBe('2026-10-25T00:30:00.000Z');
    expect(zonedToUtc('2026-11-01', '01:30', 'America/New_York').toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('keeps times next to a DST change exact', () => {
    expect(zonedToUtc('2026-03-08', '01:59', 'America/New_York').toISOString()).toBe('2026-03-08T06:59:00.000Z');
    expect(zonedToUtc('2026-03-08', '03:00', 'America/New_York').toISOString()).toBe('2026-03-08T07:00:00.000Z');
    expect(zonedToUtc('2026-10-25', '03:00', 'Europe/Berlin').toISOString()).toBe('2026-10-25T02:00:00.000Z');
    expect(zonedToUtc('2026-12-31', '23:59', 'Pacific/Kiritimati').toISOString()).toBe('2026-12-31T09:59:00.000Z');
  });
});

describe('recurrence presets', () => {
  const start = day(2026, 12, 5);

  it('detects the preset it produced', () => {
    for (const preset of ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as RepeatPreset[]) {
      expect(detectPreset(presetRecurrence(preset, start), start)).toBe(preset);
    }
    expect(presetRecurrence('weekly', start)?.byDay).toEqual(['SA']);
    expect(detectPreset(undefined, start)).toBe('none');
    expect(detectPreset({ freq: 'DAILY', interval: 2 }, start)).toBe('custom');
    expect(detectPreset({ freq: 'WEEKLY', interval: 1, byDay: ['MO'] }, start)).toBe('custom');
  });

  it('describes recurrences in plain words', () => {
    expect(describeRecurrence({ freq: 'WEEKLY', interval: 1, byDay: ['FR', 'MO', 'TU', 'WE', 'TH'] })).toBe('Every weekday');
    expect(describeRecurrence({ freq: 'DAILY', interval: 3, count: 5 })).toBe('Every 3 days, 5 times');
    expect(describeRecurrence({ freq: 'MONTHLY', interval: 1, byMonthDay: 5 })).toBe('Every month on day 5');
    expect(describeRecurrence({ freq: 'WEEKLY', interval: 1, byDay: ['FR', 'MO'] })).toBe(
      `Every week on ${weekdayShort(1)}, ${weekdayShort(5)}`,
    );
  });
});

describe('attendeeAddresses', () => {
  it('includes the organizer, skips the owner and legacy user-id organizers, and dedupes', () => {
    const ev = (organizer: string, attendees: string[]) =>
      ({ organizer: { email: organizer }, attendees: attendees.map((email) => ({ email })) }) as unknown as CalendarEvent;
    expect(attendeeAddresses(ev('Boss@quantmail.in', ['me@quantmail.in', 'ana@x.com', 'ana@x.com']), 'ME@quantmail.in')).toEqual([
      'Boss@quantmail.in',
      'ana@x.com',
    ]);
    expect(attendeeAddresses(ev('usr_123', ['ana@x.com']), 'me@quantmail.in')).toEqual(['ana@x.com']);
  });
});
