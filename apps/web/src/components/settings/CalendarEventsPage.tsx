'use client';

import type { CalendarPrefs } from '@/lib/api-mail';
import { Row, Switch } from './parts';

export const DURATIONS = [15, 30, 45, 60, 90, 120] as const;

/** null = no reminder. */
const REMINDERS: Array<{ value: number | null; label: string }> = [
  { value: null, label: 'No reminder' },
  { value: 0, label: 'At time of event' },
  { value: 5, label: '5 minutes before' },
  { value: 10, label: '10 minutes before' },
  { value: 15, label: '15 minutes before' },
  { value: 30, label: '30 minutes before' },
  { value: 60, label: '1 hour before' },
  { value: 120, label: '2 hours before' },
  { value: 1440, label: '1 day before' },
];

export const EVENT_DEFAULTS = {
  defaultDurationMinutes: 30,
  defaultReminderMinutes: 15 as number | null,
  showDeclined: true,
  deleteInviteAfterResponse: false,
  showWeekNumbers: false,
};

function durationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  if (minutes === 60) return '1 hour';
  return `${minutes / 60} hours`;
}

export default function CalendarEventsPage({
  calendar,
  saving,
  onSave,
}: {
  calendar: CalendarPrefs;
  saving: boolean;
  /** Receives the full calendar prefs object (the server merges shallowly). */
  onSave: (next: CalendarPrefs) => void;
}) {
  const duration = calendar.defaultDurationMinutes ?? EVENT_DEFAULTS.defaultDurationMinutes;
  const reminder =
    calendar.defaultReminderMinutes === undefined ? EVENT_DEFAULTS.defaultReminderMinutes : calendar.defaultReminderMinutes;
  const durationOptions: number[] = (DURATIONS as readonly number[]).includes(duration)
    ? [...DURATIONS]
    : [...DURATIONS, duration].sort((a, b) => a - b);
  const reminderOptions = REMINDERS.some((r) => r.value === reminder)
    ? REMINDERS
    : [...REMINDERS, { value: reminder, label: `${reminder} minutes before` }];

  const save = (patch: Partial<CalendarPrefs>) => onSave({ ...calendar, ...patch });

  return (
    <>
      <Row title="Default event length" desc="How long a new event lasts when you don’t choose an end time.">
        <select
          className="qs-select"
          aria-label="Default event length"
          value={duration}
          disabled={saving}
          onChange={(event) => save({ defaultDurationMinutes: Number(event.target.value) })}
        >
          {durationOptions.map((minutes) => (
            <option key={minutes} value={minutes}>
              {durationLabel(minutes)}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Default reminder" desc="Added to new events.">
        <select
          className="qs-select"
          aria-label="Default reminder"
          value={reminder === null ? '' : String(reminder)}
          disabled={saving}
          onChange={(event) =>
            save({ defaultReminderMinutes: event.target.value === '' ? null : Number(event.target.value) })
          }
        >
          {reminderOptions.map((option) => (
            <option key={option.label} value={option.value === null ? '' : String(option.value)}>
              {option.label}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Show declined events" desc="Keep events you’ve declined on your calendar.">
        <Switch
          label="Show declined events"
          checked={calendar.showDeclined ?? EVENT_DEFAULTS.showDeclined}
          disabled={saving}
          onChange={(next) => save({ showDeclined: next })}
        />
      </Row>
      <Row title="Delete invitations after responding" desc="Remove the invitation email once you accept, decline or respond.">
        <Switch
          label="Delete invitations after responding"
          checked={calendar.deleteInviteAfterResponse ?? EVENT_DEFAULTS.deleteInviteAfterResponse}
          disabled={saving}
          onChange={(next) => save({ deleteInviteAfterResponse: next })}
        />
      </Row>
      <Row title="Show week numbers" desc="Number each week in the calendar views.">
        <Switch
          label="Show week numbers"
          checked={calendar.showWeekNumbers ?? EVENT_DEFAULTS.showWeekNumbers}
          disabled={saving}
          onChange={(next) => save({ showWeekNumbers: next })}
        />
      </Row>
    </>
  );
}
