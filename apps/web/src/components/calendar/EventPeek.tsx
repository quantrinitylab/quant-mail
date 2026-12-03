'use client';

/** Event peek popover: summary, join link, attendees with RSVP, Edit / Delete / Respond. */
import { useRef } from 'react';
import { CalendarClock, Check, HelpCircle, Mail, MapPin, Pencil, Repeat, Trash2, Users, Video, X, Lock, Bell } from 'lucide-react';
import type { Calendar, EventOccurrence, Rsvp } from '@/lib/api-calendar';
import { colorVar, describeRecurrence, fmtEventWhen, isRecurring, occurrenceSpan } from './cal-utils';
import { useOutsideClose, usePopoverPosition } from './cal-ui';

interface EventPeekProps {
  occ: EventOccurrence;
  anchor: DOMRect;
  calendar?: Calendar;
  ownerEmail: string;
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRespond: (r: Exclude<Rsvp, 'none'>) => void;
  onEmailAttendees: (() => void) | null;
}

const RSVP_LABEL: Record<Rsvp, string> = {
  none: 'No response',
  accepted: 'Accepted',
  tentative: 'Tentative',
  declined: 'Declined',
};

export function RsvpIcon({ r }: { r: Rsvp }) {
  if (r === 'accepted') return <Check size={12} className="qm-cal-rsvp ok" aria-label="Accepted" />;
  if (r === 'declined') return <X size={12} className="qm-cal-rsvp no" aria-label="Declined" />;
  if (r === 'tentative') return <HelpCircle size={12} className="qm-cal-rsvp maybe" aria-label="Tentative" />;
  return <span className="qm-cal-rsvp none" aria-label="No response" />;
}

export function EventPeek({ occ, anchor, calendar, ownerEmail, busy, onClose, onEdit, onDelete, onRespond, onEmailAttendees }: EventPeekProps) {
  const ref = useRef<HTMLDivElement>(null);
  useOutsideClose(ref, true, onClose);
  const style = usePopoverPosition(anchor, ref);
  const span = occurrenceSpan(occ);
  const me = ownerEmail.trim().toLowerCase();
  // Older events stored the owner's user id (no "@") as organizer; that is the owner too.
  const orgEmail = occ.organizer?.email?.trim().toLowerCase() ?? '';
  const isOrganizer = !orgEmail.includes('@') || orgEmail === me;
  const organizerLabel = isOrganizer ? occ.organizer?.name || ownerEmail || 'You' : occ.organizer?.name || orgEmail;
  const canRespond = !isOrganizer;
  const recurring = isRecurring(occ);

  return (
    <div
      ref={ref}
      className="qm-cal-peek"
      role="dialog"
      aria-label={occ.title || 'Event'}
      style={{ ...style, ['--qm-cal-c' as string]: colorVar(occ.color) }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="qm-cal-peek-bar" aria-hidden />
      <div className="qm-cal-peek-actions">
        <button type="button" className="qm-cal-icon-btn" onClick={onEdit} aria-label="Edit" title="Edit">
          <Pencil size={16} />
        </button>
        {onEmailAttendees ? (
          <button type="button" className="qm-cal-icon-btn" onClick={onEmailAttendees} aria-label="Email attendees" title="Email attendees">
            <Mail size={16} />
          </button>
        ) : null}
        <button type="button" className="qm-cal-icon-btn" onClick={onDelete} disabled={busy} aria-label={isOrganizer ? 'Delete' : 'Remove'} title={isOrganizer ? 'Delete' : 'Remove'}>
          <Trash2 size={16} />
        </button>
        <button type="button" className="qm-cal-icon-btn" onClick={onClose} aria-label="Close">
          <X size={16} />
        </button>
      </div>
      <h3 className="qm-cal-peek-title">
        {occ.sensitivity === 'private' ? <Lock size={14} aria-label="Private" /> : null}
        {occ.title || '(No title)'}
      </h3>
      <div className="qm-cal-peek-row">
        <CalendarClock size={16} aria-hidden />
        <div>
          <div>{fmtEventWhen(span)}</div>
          {recurring && occ.recurrence ? (
            <div className="qm-cal-muted">
              <Repeat size={12} aria-hidden /> {describeRecurrence(occ.recurrence)}
            </div>
          ) : recurring ? (
            <div className="qm-cal-muted">
              <Repeat size={12} aria-hidden /> Part of a series
            </div>
          ) : null}
        </div>
      </div>
      {occ.location ? (
        <div className="qm-cal-peek-row">
          <MapPin size={16} aria-hidden />
          <div className="qm-cal-wrap">{occ.location}</div>
        </div>
      ) : null}
      {occ.onlineMeetingUrl ? (
        <div className="qm-cal-peek-row">
          <Video size={16} aria-hidden />
          <div>
            <a className="qm-cal-btn primary sm" href={occ.onlineMeetingUrl} target="_blank" rel="noopener noreferrer">
              Join QuantMail Meet
            </a>
            <div className="qm-cal-muted qm-cal-wrap">{occ.onlineMeetingUrl}</div>
          </div>
        </div>
      ) : null}
      {occ.reminderMinutes != null ? (
        <div className="qm-cal-peek-row">
          <Bell size={16} aria-hidden />
          <div>{occ.reminderMinutes === 0 ? 'Reminder at start time' : `Reminder ${occ.reminderMinutes} min before`}</div>
        </div>
      ) : null}
      {occ.attendees.length || !isOrganizer ? (
        <div className="qm-cal-peek-row">
          <Users size={16} aria-hidden />
          <div className="qm-cal-peek-people">
            <div className="qm-cal-person">
              <span className="qm-cal-person-name">{organizerLabel}</span>
              <span className="qm-cal-muted">Organizer</span>
            </div>
            {occ.attendees.slice(0, 8).map((a) => (
              <div key={a.email} className="qm-cal-person">
                <RsvpIcon r={a.response} />
                <span className="qm-cal-person-name">{a.name || a.email}</span>
                <span className="qm-cal-muted">
                  {a.type === 'optional' ? 'Optional · ' : ''}
                  {RSVP_LABEL[a.response]}
                </span>
              </div>
            ))}
            {occ.attendees.length > 8 ? <div className="qm-cal-muted">+{occ.attendees.length - 8} more</div> : null}
          </div>
        </div>
      ) : null}
      {calendar ? (
        <div className="qm-cal-peek-row">
          <span className="qm-cal-dot" style={{ background: colorVar(calendar.color) }} aria-hidden />
          <div className="qm-cal-muted">{calendar.name}</div>
        </div>
      ) : null}
      {occ.description ? <p className="qm-cal-peek-desc">{occ.description.slice(0, 600)}</p> : null}
      {canRespond ? (
        <div className="qm-cal-peek-rsvp" role="group" aria-label="Respond">
          {(['accepted', 'tentative', 'declined'] as const).map((r) => (
            <button
              key={r}
              type="button"
              className={`qm-cal-btn sm ${occ.myResponse === r ? 'on' : ''}`}
              aria-pressed={occ.myResponse === r}
              disabled={busy}
              onClick={() => onRespond(r)}
            >
              <RsvpIcon r={r} />
              {r === 'accepted' ? 'Accept' : r === 'tentative' ? 'Tentative' : 'Decline'}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
