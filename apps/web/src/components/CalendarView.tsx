'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Calendar as CalendarIcon,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  HelpCircle,
  Inbox,
  List,
  Mail,
  MapPin,
  Plus,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react';

export type CalendarViewMode = 'Day' | 'Week' | 'Agenda';
export type RsvpStatus = 'Accepted' | 'Tentative' | 'Declined' | 'Needs Action';
export type VideoProvider = 'Google Meet' | 'Zoom' | 'In Person';

export interface CalendarEvent {
  id: string;
  title: string;
  description: string;
  dateKey: string; // YYYY-MM-DD local
  startHour: number; // 24h decimal, e.g. 9.5 = 9:30 AM
  durationHours: number;
  participants: string[];
  organizer: string;
  location: string;
  videoProvider: VideoProvider;
  meetingUrl?: string;
  rsvpStatus: RsvpStatus;
  fromEmailInvite: boolean;
  threadId?: string;
}

export interface CalendarViewProps {
  ownerId: string;
  onOpenThread?: (threadId: string) => void;
  onComposeMeeting?: (attendees: string[], subject: string) => void;
}

const OBSIDIAN = {
  bg: 'var(--obsidian)',
  surface: 'var(--card)',
  border: 'var(--border)',
  accent: 'var(--accent)',
  text: 'var(--text)',
  muted: 'var(--muted)',
} as const;

const TIMELINE_START_HOUR = 8; // 8 AM
const TIMELINE_END_HOUR = 20; // 8 PM
const HOUR_HEIGHT_PX = 64;
const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function toDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map((part) => Number(part));
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function addDays(date: Date, delta: number): Date {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + delta);
  return next;
}

function startOfWeek(date: Date): Date {
  return addDays(date, -date.getDay());
}

function formatHourLabel(hour24: number): string {
  const whole = Math.floor(hour24);
  const mins = Math.round((hour24 - whole) * 60);
  const period = whole >= 12 ? 'PM' : 'AM';
  const hour12 = whole % 12 === 0 ? 12 : whole % 12;
  return mins === 0 ? `${hour12} ${period}` : `${hour12}:${pad2(mins)} ${period}`;
}

function formatTimeRange(startHour: number, durationHours: number): string {
  const endHour = startHour + durationHours;
  const formatExact = (h: number) => {
    const whole = Math.floor(h);
    const mins = Math.round((h - whole) * 60);
    const period = whole >= 12 ? 'PM' : 'AM';
    const hour12 = whole % 12 === 0 ? 12 : whole % 12;
    return `${hour12}:${pad2(mins)} ${period}`;
  };
  return `${formatExact(startHour)} - ${formatExact(endHour)}`;
}

function formatFullDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildSeedEvents(ownerId: string, anchorDate: Date): CalendarEvent[] {
  const ownerEmail = ownerId.includes('@') ? ownerId : `${ownerId || 'founder-1'}@quantmail.in`;
  const todayKey = toDateKey(anchorDate);
  const tomorrowKey = toDateKey(addDays(anchorDate, 1));
  const plus2Key = toDateKey(addDays(anchorDate, 2));
  const plus3Key = toDateKey(addDays(anchorDate, 3));
  const minus1Key = toDateKey(addDays(anchorDate, -1));

  return [
    {
      id: 'evt-onboarding-tour',
      title: 'Welcome Onboarding Tour',
      description:
        'Live walkthrough of QuantMail Sovereign Obsidian, cryptographic key custody, and smart thread triage.',
      dateKey: todayKey,
      startHour: 9,
      durationHours: 0.75,
      participants: [ownerEmail, 'onboarding@quantmail.in', 'concierge@quantmail.in'],
      organizer: 'onboarding@quantmail.in',
      location: 'Google Meet',
      videoProvider: 'Google Meet',
      meetingUrl: 'https://meet.google.com/qnt-welcome-tour',
      rsvpStatus: 'Needs Action',
      fromEmailInvite: true,
      threadId: 'thr-invite-onboarding-tour',
    },
    {
      id: 'evt-product-sync',
      title: 'Product Sync',
      description:
        'Weekly roadmap review covering inbox latency budgets, calendar integration milestones, and Mox WebAPI telemetry.',
      dateKey: todayKey,
      startHour: 11,
      durationHours: 1,
      participants: [ownerEmail, 'pm@quantmail.in', 'eng@quantmail.in', 'infra@quantmail.in'],
      organizer: 'pm@quantmail.in',
      location: 'Zoom Meeting',
      videoProvider: 'Zoom',
      meetingUrl: 'https://zoom.us/j/98412034410',
      rsvpStatus: 'Accepted',
      fromEmailInvite: true,
      threadId: 'thr-invite-product-sync',
    },
    {
      id: 'evt-design-review',
      title: 'Design Review',
      description:
        'Obsidian palette contrast check, timeline density alignment, and keyboard-first schedule interactions.',
      dateKey: todayKey,
      startHour: 14.5,
      durationHours: 1,
      participants: [ownerEmail, 'design@quantmail.in', 'frontend@quantmail.in'],
      organizer: 'design@quantmail.in',
      location: 'Google Meet / Studio B',
      videoProvider: 'Google Meet',
      meetingUrl: 'https://meet.google.com/qnt-design-rev',
      rsvpStatus: 'Tentative',
      fromEmailInvite: true,
      threadId: 'thr-invite-design-review',
    },
    {
      id: 'evt-crypto-audit',
      title: 'AES-256-GCM Key Rotation Briefing',
      description: 'Security team review of zero-knowledge local envelope rotation and recovery keys.',
      dateKey: tomorrowKey,
      startHour: 10,
      durationHours: 1,
      participants: [ownerEmail, 'security@quantmail.in', 'cryptography@quantmail.in'],
      organizer: 'security@quantmail.in',
      location: 'Zoom Meeting',
      videoProvider: 'Zoom',
      meetingUrl: 'https://zoom.us/j/91204451822',
      rsvpStatus: 'Needs Action',
      fromEmailInvite: true,
      threadId: 'thr-invite-key-rotation',
    },
    {
      id: 'evt-founder-1on1',
      title: 'Engineering Architecture 1:1',
      description: 'Deep dive on SQLite WAL sync and local-first thread indexing.',
      dateKey: tomorrowKey,
      startHour: 15,
      durationHours: 0.75,
      participants: [ownerEmail, 'staff-eng@quantmail.in'],
      organizer: ownerEmail,
      location: 'Google Meet',
      videoProvider: 'Google Meet',
      meetingUrl: 'https://meet.google.com/qnt-arch-sync',
      rsvpStatus: 'Accepted',
      fromEmailInvite: false,
    },
    {
      id: 'evt-partner-brief',
      title: 'Enterprise Pilot Check-in',
      description: 'Review SSO provisioning and dedicated sovereign relay setup.',
      dateKey: plus2Key,
      startHour: 13,
      durationHours: 1,
      participants: [ownerEmail, 'partnerships@quantmail.in', 'ops@acme-ventures.io'],
      organizer: 'partnerships@quantmail.in',
      location: 'Zoom Meeting',
      videoProvider: 'Zoom',
      meetingUrl: 'https://zoom.us/j/94582100731',
      rsvpStatus: 'Needs Action',
      fromEmailInvite: true,
      threadId: 'thr-invite-enterprise-pilot',
    },
    {
      id: 'evt-sprint-retro',
      title: 'Sprint Retrospective',
      description: 'Post-release review of web client performance and developer console adoption.',
      dateKey: plus3Key,
      startHour: 16,
      durationHours: 1,
      participants: [ownerEmail, 'eng@quantmail.in', 'design@quantmail.in', 'pm@quantmail.in'],
      organizer: 'pm@quantmail.in',
      location: 'HQ War Room 2',
      videoProvider: 'In Person',
      rsvpStatus: 'Declined',
      fromEmailInvite: true,
      threadId: 'thr-invite-sprint-retro',
    },
    {
      id: 'evt-ops-standup',
      title: 'Relay Cluster Standup',
      description: 'Morning infrastructure check on SMTP ingress queues and DKIM signers.',
      dateKey: minus1Key,
      startHour: 9.5,
      durationHours: 0.5,
      participants: [ownerEmail, 'infra@quantmail.in'],
      organizer: 'infra@quantmail.in',
      location: 'Google Meet',
      videoProvider: 'Google Meet',
      meetingUrl: 'https://meet.google.com/qnt-relay-ops',
      rsvpStatus: 'Accepted',
      fromEmailInvite: true,
      threadId: 'thr-invite-relay-standup',
    },
  ];
}

function rsvpBadgeMeta(status: RsvpStatus): {
  color: string;
  bg: string;
  border: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case 'Accepted':
      return {
        color: OBSIDIAN.accent,
        bg: 'color-mix(in srgb, var(--accent) 14%, transparent)',
        border: 'color-mix(in srgb, var(--accent) 45%, transparent)',
        icon: CheckCircle2,
      };
    case 'Tentative':
      return {
        color: OBSIDIAN.text,
        bg: 'color-mix(in srgb, var(--text) 8%, transparent)',
        border: OBSIDIAN.border,
        icon: HelpCircle,
      };
    case 'Declined':
      return {
        color: OBSIDIAN.muted,
        bg: 'color-mix(in srgb, var(--muted) 10%, transparent)',
        border: OBSIDIAN.border,
        icon: XCircle,
      };
    case 'Needs Action':
    default:
      return {
        color: OBSIDIAN.accent,
        bg: 'color-mix(in srgb, var(--accent) 8%, transparent)',
        border: OBSIDIAN.accent,
        icon: Clock,
      };
  }
}

export default function CalendarView({
  ownerId,
  onOpenThread,
  onComposeMeeting,
}: CalendarViewProps) {
  const [today] = useState<Date>(() => new Date());
  const todayKey = useMemo(() => toDateKey(today), [today]);

  const [selectedDate, setSelectedDate] = useState<Date>(() => today);
  const [miniMonth, setMiniMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>('Day');
  const [events, setEvents] = useState<CalendarEvent[]>(() => buildSeedEvents(ownerId, today));
  const [selectedEventId, setSelectedEventId] = useState<string | null>('evt-onboarding-tour');
  const [inviteFilterOnly, setInviteFilterOnly] = useState(false);
  const [newEventOpen, setNewEventOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newStartHour, setNewStartHour] = useState<number>(10);
  const [newDuration, setNewDuration] = useState<number>(1);
  const [newParticipants, setNewParticipants] = useState('');
  const [newLocation, setNewLocation] = useState('Google Meet');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const storageKey = useMemo(() => `quantmail.calendar.events.v1.${ownerId || 'default'}`, [ownerId]);

  // Hydrate or re-seed events when ownerId changes
  useEffect(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(storageKey) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as CalendarEvent[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setEvents(parsed);
          setSelectedEventId((prev) =>
            prev && parsed.some((item) => item.id === prev) ? prev : parsed[0]?.id ?? null,
          );
          return;
        }
      }
    } catch {
      // Ignore invalid persisted storage and fall back to defaults
    }
    const seeded = buildSeedEvents(ownerId, today);
    setEvents(seeded);
    setSelectedEventId(seeded[0]?.id ?? null);
  }, [ownerId, storageKey, today]);

  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(storageKey, JSON.stringify(events));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [events, storageKey]);

  const showNotice = useCallback((message: string) => {
    setStatusNotice(message);
    window.setTimeout(() => {
      setStatusNotice((current) => (current === message ? null : current));
    }, 3200);
  }, []);

  const selectedDateKey = useMemo(() => toDateKey(selectedDate), [selectedDate]);

  const visibleEvents = useMemo(
    () => (inviteFilterOnly ? events.filter((event) => event.fromEmailInvite) : events),
    [events, inviteFilterOnly],
  );

  const eventDatesSet = useMemo(() => {
    const set = new Set<string>();
    for (const event of visibleEvents) {
      set.add(event.dateKey);
    }
    return set;
  }, [visibleEvents]);

  const needsActionCount = useMemo(
    () => events.filter((event) => event.rsvpStatus === 'Needs Action').length,
    [events],
  );

  const selectedEvent = useMemo(
    () => events.find((event) => event.id === selectedEventId) ?? null,
    [events, selectedEventId],
  );

  // Sync miniMonth when selectedDate moves outside current miniMonth
  const selectDateAndSync = useCallback((next: Date) => {
    setSelectedDate(next);
    setMiniMonth((current) =>
      current.getFullYear() === next.getFullYear() && current.getMonth() === next.getMonth()
        ? current
        : new Date(next.getFullYear(), next.getMonth(), 1),
    );
  }, []);

  const handleNavigateRange = useCallback(
    (direction: -1 | 1) => {
      if (viewMode === 'Day') {
        selectDateAndSync(addDays(selectedDate, direction));
      } else if (viewMode === 'Week') {
        selectDateAndSync(addDays(selectedDate, direction * 7));
      } else {
        const nextMonth = new Date(
          selectedDate.getFullYear(),
          selectedDate.getMonth() + direction,
          1,
        );
        selectDateAndSync(nextMonth);
      }
    },
    [selectDateAndSync, selectedDate, viewMode],
  );

  const handleToday = useCallback(() => {
    selectDateAndSync(today);
    const todaysFirst = visibleEvents.find((event) => event.dateKey === todayKey);
    if (todaysFirst) {
      setSelectedEventId(todaysFirst.id);
    }
  }, [selectDateAndSync, today, todayKey, visibleEvents]);

  const handleRsvp = useCallback(
    (eventId: string, nextStatus: RsvpStatus) => {
      setEvents((current) =>
        current.map((event) =>
          event.id === eventId ? { ...event, rsvpStatus: nextStatus } : event,
        ),
      );
      showNotice(`RSVP updated to ${nextStatus}`);
    },
    [showNotice],
  );

  const handleJoinMeeting = useCallback(
    (event: CalendarEvent) => {
      if (event.meetingUrl) {
        window.open(event.meetingUrl, '_blank', 'noopener,noreferrer');
        showNotice(`Opening ${event.videoProvider} link`);
      } else {
        showNotice(`In-person location: ${event.location}`);
      }
    },
    [showNotice],
  );

  const handleEmailAttendees = useCallback(
    (event: CalendarEvent) => {
      const ownerEmail = ownerId.includes('@') ? ownerId : `${ownerId || 'founder-1'}@quantmail.in`;
      const recipients = event.participants.filter(
        (participant) => participant.toLowerCase() !== ownerEmail.toLowerCase(),
      );
      const targetList = recipients.length > 0 ? recipients : event.participants;
      const subject = `Re: ${event.title}`;
      if (onComposeMeeting) {
        onComposeMeeting(targetList, subject);
      } else {
        showNotice(`Drafting email to ${targetList.length} attendee${targetList.length === 1 ? '' : 's'}`);
      }
    },
    [onComposeMeeting, ownerId, showNotice],
  );

  const handleCreateEvent = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const title = newTitle.trim();
      if (!title) return;
      const ownerEmail = ownerId.includes('@') ? ownerId : `${ownerId || 'founder-1'}@quantmail.in`;
      const extraParticipants = newParticipants
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const participants = Array.from(new Set([ownerEmail, ...extraParticipants]));
      const loc = newLocation.trim() || 'Google Meet';
      const isZoom = /zoom/i.test(loc);
      const isMeet = /meet/i.test(loc);
      const videoProvider: VideoProvider = isZoom
        ? 'Zoom'
        : isMeet
          ? 'Google Meet'
          : 'In Person';

      const created: CalendarEvent = {
        id: `evt-${Date.now().toString(36)}`,
        title,
        description: 'Scheduled from QuantMail Calendar.',
        dateKey: selectedDateKey,
        startHour: newStartHour,
        durationHours: newDuration,
        participants,
        organizer: ownerEmail,
        location: loc,
        videoProvider,
        meetingUrl:
          videoProvider === 'Zoom'
            ? 'https://zoom.us/j/95011223344'
            : videoProvider === 'Google Meet'
              ? 'https://meet.google.com/qnt-custom-sync'
              : undefined,
        rsvpStatus: 'Accepted',
        fromEmailInvite: false,
      };

      setEvents((current) => [...current, created]);
      setSelectedEventId(created.id);
      setNewTitle('');
      setNewParticipants('');
      setNewEventOpen(false);
      showNotice(`Scheduled "${created.title}"`);
    },
    [newDuration, newLocation, newParticipants, newStartHour, newTitle, ownerId, selectedDateKey, showNotice],
  );

  // Mini month 6x7 grid
  const miniCalendarDays = useMemo(() => {
    const year = miniMonth.getFullYear();
    const month = miniMonth.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const gridStart = addDays(firstOfMonth, -firstOfMonth.getDay());
    return Array.from({ length: 42 }, (_, idx) => {
      const date = addDays(gridStart, idx);
      return {
        date,
        key: toDateKey(date),
        inMonth: date.getMonth() === month,
      };
    });
  }, [miniMonth]);

  // Week days for Week view
  const weekDays = useMemo(() => {
    const start = startOfWeek(selectedDate);
    return Array.from({ length: 7 }, (_, idx) => {
      const date = addDays(start, idx);
      return {
        date,
        key: toDateKey(date),
      };
    });
  }, [selectedDate]);

  const hours = useMemo(
    () =>
      Array.from(
        { length: TIMELINE_END_HOUR - TIMELINE_START_HOUR + 1 },
        (_, idx) => TIMELINE_START_HOUR + idx,
      ),
    [],
  );

  const dayEvents = useMemo(
    () =>
      visibleEvents
        .filter((event) => event.dateKey === selectedDateKey)
        .sort((a, b) => a.startHour - b.startHour),
    [selectedDateKey, visibleEvents],
  );

  const agendaGroups = useMemo(() => {
    const sorted = [...visibleEvents].sort((a, b) => {
      if (a.dateKey !== b.dateKey) return a.dateKey.localeCompare(b.dateKey);
      return a.startHour - b.startHour;
    });
    const map = new Map<string, CalendarEvent[]>();
    for (const event of sorted) {
      const list = map.get(event.dateKey) ?? [];
      list.push(event);
      map.set(event.dateKey, list);
    }
    return Array.from(map.entries()).map(([dateKey, items]) => ({
      dateKey,
      date: parseDateKey(dateKey),
      items,
    }));
  }, [visibleEvents]);

  const headerTitle = useMemo(() => {
    if (viewMode === 'Week') {
      const first = weekDays[0]?.date ?? selectedDate;
      const last = weekDays[6]?.date ?? selectedDate;
      if (first.getMonth() === last.getMonth()) {
        return `${MONTH_NAMES[first.getMonth()]} ${first.getFullYear()}`;
      }
      return `${MONTH_NAMES[first.getMonth()].slice(0, 3)} - ${MONTH_NAMES[last.getMonth()].slice(0, 3)} ${last.getFullYear()}`;
    }
    return `${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
  }, [selectedDate, viewMode, weekDays]);

  const currentDecimalHour = useMemo(
    () => today.getHours() + today.getMinutes() / 60,
    [today],
  );

  const showNowLine =
    currentDecimalHour >= TIMELINE_START_HOUR && currentDecimalHour <= TIMELINE_END_HOUR;

  const renderEventCard = (event: CalendarEvent, compact = false) => {
    const badge = rsvpBadgeMeta(event.rsvpStatus);
    const StatusIcon = badge.icon;

    return (
      <div
        key={event.id}
        style={{
          background: OBSIDIAN.surface,
          border: `1px solid ${selectedEventId === event.id ? OBSIDIAN.accent : OBSIDIAN.border}`,
          borderRadius: 12,
          padding: compact ? 12 : 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          transition: 'border-color 0.12s ease',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3
                style={{
                  margin: 0,
                  fontSize: compact ? 14 : 15,
                  fontWeight: 700,
                  color: OBSIDIAN.text,
                  letterSpacing: '-0.01em',
                }}
              >
                {event.title}
              </h3>
              {event.fromEmailInvite ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    textTransform: 'uppercase',
                    padding: '2px 7px',
                    borderRadius: 999,
                    border: `1px solid ${OBSIDIAN.border}`,
                    background: OBSIDIAN.bg,
                    color: OBSIDIAN.muted,
                  }}
                >
                  <Inbox size={10} aria-hidden />
                  Email Invite
                </span>
              ) : null}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                marginTop: 5,
                fontSize: 12,
                color: OBSIDIAN.muted,
                flexWrap: 'wrap',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: OBSIDIAN.text }}>
                <Clock size={12} aria-hidden style={{ color: OBSIDIAN.accent }} />
                {formatTimeRange(event.startHour, event.durationHours)}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                {event.videoProvider === 'In Person' ? (
                  <MapPin size={12} aria-hidden />
                ) : (
                  <Video size={12} aria-hidden style={{ color: OBSIDIAN.accent }} />
                )}
                {event.location}
              </span>
            </div>
          </div>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '3px 9px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              color: badge.color,
              background: badge.bg,
              border: `1px solid ${badge.border}`,
              whiteSpace: 'nowrap',
            }}
          >
            <StatusIcon size={12} aria-hidden />
            {event.rsvpStatus}
          </span>
        </div>

        {!compact && event.description ? (
          <p
            style={{
              margin: 0,
              fontSize: 12.5,
              lineHeight: 1.5,
              color: OBSIDIAN.muted,
            }}
          >
            {event.description}
          </p>
        ) : null}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 12,
            color: OBSIDIAN.muted,
          }}
        >
          <Users size={13} aria-hidden style={{ color: OBSIDIAN.muted, flex: 'none' }} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {event.participants.map((participant) => (
              <span
                key={participant}
                style={{
                  fontSize: 11,
                  padding: '2px 8px',
                  borderRadius: 999,
                  background: OBSIDIAN.bg,
                  border: `1px solid ${OBSIDIAN.border}`,
                  color: OBSIDIAN.text,
                  fontFamily: 'var(--font-mono)',
                }}
              >
                {participant}
              </span>
            ))}
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            paddingTop: 10,
            borderTop: `1px solid ${OBSIDIAN.border}`,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {event.meetingUrl ? (
              <button
                type="button"
                onClick={() => handleJoinMeeting(event)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 999,
                  background: OBSIDIAN.accent,
                  color: OBSIDIAN.bg,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                <Video size={13} aria-hidden />
                Join Meeting
                <ArrowUpRight size={12} aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleJoinMeeting(event)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 999,
                  background: OBSIDIAN.bg,
                  border: `1px solid ${OBSIDIAN.border}`,
                  color: OBSIDIAN.text,
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                <MapPin size={13} aria-hidden />
                {event.location}
              </button>
            )}

            <button
              type="button"
              onClick={() => handleEmailAttendees(event)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 30,
                padding: '0 11px',
                borderRadius: 999,
                background: OBSIDIAN.bg,
                border: `1px solid ${OBSIDIAN.border}`,
                color: OBSIDIAN.text,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <Mail size={13} aria-hidden />
              Email Attendees
            </button>

            {event.threadId && onOpenThread ? (
              <button
                type="button"
                onClick={() => onOpenThread(event.threadId!)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 999,
                  background: 'transparent',
                  border: `1px solid ${OBSIDIAN.border}`,
                  color: OBSIDIAN.muted,
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                <Inbox size={12} aria-hidden />
                Open Invite Thread
              </button>
            ) : null}
          </div>

          <div
            role="group"
            aria-label={`RSVP for ${event.title}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: 3,
              borderRadius: 999,
              background: OBSIDIAN.bg,
              border: `1px solid ${OBSIDIAN.border}`,
            }}
          >
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                color: OBSIDIAN.muted,
                padding: '0 6px 0 8px',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              RSVP
            </span>
            {(
              [
                { label: 'Yes', status: 'Accepted' },
                { label: 'Maybe', status: 'Tentative' },
                { label: 'No', status: 'Declined' },
              ] as const
            ).map((option) => {
              const active = event.rsvpStatus === option.status;
              return (
                <button
                  key={option.status}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleRsvp(event.id, option.status)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    height: 24,
                    padding: '0 10px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 700,
                    background: active ? OBSIDIAN.accent : 'transparent',
                    color: active ? OBSIDIAN.bg : OBSIDIAN.muted,
                    transition: 'background 0.12s ease, color 0.12s ease',
                  }}
                >
                  {active ? <Check size={11} aria-hidden /> : null}
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="QuantMail Calendar"
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        minWidth: 0,
        background: OBSIDIAN.bg,
        color: OBSIDIAN.text,
      }}
    >
      {/* Top Header */}
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '14px 20px',
          borderBottom: `1px solid ${OBSIDIAN.border}`,
          background: OBSIDIAN.bg,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                background: OBSIDIAN.surface,
                border: `1px solid ${OBSIDIAN.border}`,
                display: 'grid',
                placeItems: 'center',
                color: OBSIDIAN.accent,
              }}
            >
              <CalendarIcon size={16} aria-hidden />
            </span>
            <h1
              style={{
                margin: 0,
                fontSize: 18,
                fontWeight: 800,
                letterSpacing: '-0.02em',
                color: OBSIDIAN.text,
              }}
            >
              {headerTitle}
            </h1>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              aria-label="Previous period"
              onClick={() => handleNavigateRange(-1)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.surface,
                color: OBSIDIAN.text,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <ChevronLeft size={15} aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next period"
              onClick={() => handleNavigateRange(1)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.surface,
                color: OBSIDIAN.text,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <ChevronRight size={15} aria-hidden />
            </button>
            <button
              type="button"
              onClick={handleToday}
              style={{
                height: 30,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${selectedDateKey === todayKey ? OBSIDIAN.accent : OBSIDIAN.border}`,
                background:
                  selectedDateKey === todayKey ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : OBSIDIAN.surface,
                color: selectedDateKey === todayKey ? OBSIDIAN.accent : OBSIDIAN.text,
                fontSize: 12,
                fontWeight: 700,
                marginLeft: 4,
              }}
            >
              Today
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {statusNotice ? (
            <span
              role="status"
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                color: OBSIDIAN.accent,
                padding: '4px 10px',
                borderRadius: 999,
                border: `1px solid color-mix(in srgb, var(--accent) 40%, transparent)`,
                background: 'color-mix(in srgb, var(--accent) 10%, transparent)',
              }}
            >
              {statusNotice}
            </span>
          ) : null}

          <button
            type="button"
            onClick={() => setNewEventOpen((open) => !open)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              height: 32,
              padding: '0 12px',
              borderRadius: 999,
              background: OBSIDIAN.accent,
              color: OBSIDIAN.bg,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            <Plus size={14} aria-hidden />
            New Event
          </button>

          <div
            role="tablist"
            aria-label="Calendar view mode"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              padding: 3,
              borderRadius: 999,
              background: OBSIDIAN.surface,
              border: `1px solid ${OBSIDIAN.border}`,
            }}
          >
            {(
              [
                { mode: 'Day', icon: CalendarDays },
                { mode: 'Week', icon: Columns3 },
                { mode: 'Agenda', icon: List },
              ] as const
            ).map(({ mode, icon: ModeIcon }) => {
              const active = viewMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewMode(mode)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    height: 26,
                    padding: '0 12px',
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 700,
                    background: active ? OBSIDIAN.text : 'transparent',
                    color: active ? OBSIDIAN.bg : OBSIDIAN.muted,
                  }}
                >
                  <ModeIcon size={13} aria-hidden />
                  {mode}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Quick Inline Event Creator */}
      {newEventOpen ? (
        <form
          onSubmit={handleCreateEvent}
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            gap: 10,
            padding: '12px 20px',
            borderBottom: `1px solid ${OBSIDIAN.border}`,
            background: OBSIDIAN.surface,
            flexWrap: 'wrap',
          }}
        >
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '2 1 180px' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: OBSIDIAN.muted, textTransform: 'uppercase' }}>
              Event Title ({formatFullDate(selectedDate)})
            </span>
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Investor sync or engineering review"
              required
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.text,
                fontSize: 12.5,
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 110px' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: OBSIDIAN.muted, textTransform: 'uppercase' }}>
              Start
            </span>
            <select
              value={newStartHour}
              onChange={(e) => setNewStartHour(Number(e.target.value))}
              style={{
                height: 32,
                padding: '0 8px',
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.text,
                fontSize: 12.5,
              }}
            >
              {hours.slice(0, -1).map((hour) => (
                <option key={hour} value={hour}>
                  {formatHourLabel(hour)}
                </option>
              ))}
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 90px' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: OBSIDIAN.muted, textTransform: 'uppercase' }}>
              Duration
            </span>
            <select
              value={newDuration}
              onChange={(e) => setNewDuration(Number(e.target.value))}
              style={{
                height: 32,
                padding: '0 8px',
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.text,
                fontSize: 12.5,
              }}
            >
              <option value={0.5}>30 min</option>
              <option value={0.75}>45 min</option>
              <option value={1}>1 hour</option>
              <option value={1.5}>1.5 hours</option>
            </select>
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '2 1 180px' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: OBSIDIAN.muted, textTransform: 'uppercase' }}>
              Participants (comma-separated)
            </span>
            <input
              type="text"
              value={newParticipants}
              onChange={(e) => setNewParticipants(e.target.value)}
              placeholder="alex@quantmail.in, design@quantmail.in"
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.text,
                fontSize: 12.5,
              }}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 130px' }}>
            <span style={{ fontSize: 10.5, fontWeight: 700, color: OBSIDIAN.muted, textTransform: 'uppercase' }}>
              Location / Link
            </span>
            <input
              type="text"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              placeholder="Google Meet"
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 8,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.text,
                fontSize: 12.5,
              }}
            />
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="submit"
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 999,
                background: OBSIDIAN.accent,
                color: OBSIDIAN.bg,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setNewEventOpen(false)}
              aria-label="Cancel new event"
              style={{
                width: 32,
                height: 32,
                borderRadius: 999,
                border: `1px solid ${OBSIDIAN.border}`,
                background: OBSIDIAN.bg,
                color: OBSIDIAN.muted,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        </form>
      ) : null}

      {/* Main Workspace: Left Sidebar + Schedule Area */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '264px minmax(0, 1fr)',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden',
        }}
      >
        {/* Left Sidebar: Mini Monthly Calendar & Invite Queue */}
        <aside
          aria-label="Calendar sidebar"
          style={{
            borderRight: `1px solid ${OBSIDIAN.border}`,
            background: OBSIDIAN.bg,
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
            overflowY: 'auto',
          }}
        >
          {/* Mini Monthly Picker */}
          <div
            style={{
              background: OBSIDIAN.surface,
              border: `1px solid ${OBSIDIAN.border}`,
              borderRadius: 12,
              padding: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: OBSIDIAN.text }}>
                {MONTH_NAMES[miniMonth.getMonth()]} {miniMonth.getFullYear()}
              </span>
              <div style={{ display: 'inline-flex', gap: 2 }}>
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() =>
                    setMiniMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                  }
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    color: OBSIDIAN.muted,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <ChevronLeft size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() =>
                    setMiniMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                  }
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    color: OBSIDIAN.muted,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <ChevronRight size={14} aria-hidden />
                </button>
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gap: 2,
                textAlign: 'center',
                marginBottom: 4,
              }}
            >
              {WEEKDAY_LABELS.map((label) => (
                <span
                  key={label}
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    color: OBSIDIAN.muted,
                    padding: '2px 0',
                  }}
                >
                  {label}
                </span>
              ))}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(7, 1fr)',
                gap: 2,
              }}
            >
              {miniCalendarDays.map((cell) => {
                const isToday = cell.key === todayKey;
                const isSelected = cell.key === selectedDateKey;
                const hasEvents = eventDatesSet.has(cell.key);

                return (
                  <button
                    key={cell.key}
                    type="button"
                    onClick={() => selectDateAndSync(cell.date)}
                    aria-label={formatFullDate(cell.date)}
                    aria-pressed={isSelected}
                    style={{
                      position: 'relative',
                      height: 30,
                      borderRadius: 8,
                      fontSize: 11.5,
                      fontWeight: isToday || isSelected ? 800 : 500,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: isSelected
                        ? OBSIDIAN.accent
                        : isToday
                          ? 'color-mix(in srgb, var(--accent) 14%, transparent)'
                          : 'transparent',
                      border: isToday && !isSelected ? `1px solid ${OBSIDIAN.accent}` : '1px solid transparent',
                      color: isSelected
                        ? OBSIDIAN.bg
                        : !cell.inMonth
                          ? OBSIDIAN.muted
                          : isToday
                            ? OBSIDIAN.accent
                            : OBSIDIAN.text,
                      opacity: cell.inMonth ? 1 : 0.48,
                    }}
                  >
                    <span>{cell.date.getDate()}</span>
                    {hasEvents ? (
                      <span
                        aria-hidden
                        style={{
                          width: 4,
                          height: 4,
                          borderRadius: 999,
                          background: isSelected ? OBSIDIAN.bg : OBSIDIAN.accent,
                          position: 'absolute',
                          bottom: 2,
                        }}
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Email Invites Filter & Pending Queue */}
          <div
            style={{
              background: OBSIDIAN.surface,
              border: `1px solid ${OBSIDIAN.border}`,
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: OBSIDIAN.muted,
                }}
              >
                Email Invites
              </span>
              {needsActionCount > 0 ? (
                <span
                  style={{
                    fontSize: 10.5,
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: 999,
                    background: 'color-mix(in srgb, var(--accent) 14%, transparent)',
                    color: OBSIDIAN.accent,
                    border: `1px solid color-mix(in srgb, var(--accent) 40%, transparent)`,
                  }}
                >
                  {needsActionCount} pending
                </span>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setInviteFilterOnly((flag) => !flag)}
              aria-pressed={inviteFilterOnly}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '7px 10px',
                borderRadius: 8,
                border: `1px solid ${inviteFilterOnly ? OBSIDIAN.accent : OBSIDIAN.border}`,
                background: inviteFilterOnly ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : OBSIDIAN.bg,
                color: inviteFilterOnly ? OBSIDIAN.accent : OBSIDIAN.text,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Inbox size={13} aria-hidden />
                Show Email Invites Only
              </span>
              <span style={{ fontSize: 11, color: OBSIDIAN.muted }}>
                {events.filter((e) => e.fromEmailInvite).length}
              </span>
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {events
                .filter((event) => event.rsvpStatus === 'Needs Action')
                .slice(0, 4)
                .map((event) => (
                  <button
                    key={event.id}
                    type="button"
                    onClick={() => {
                      selectDateAndSync(parseDateKey(event.dateKey));
                      setSelectedEventId(event.id);
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 2,
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: `1px solid ${selectedEventId === event.id ? OBSIDIAN.accent : OBSIDIAN.border}`,
                      background: OBSIDIAN.bg,
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        color: OBSIDIAN.text,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        width: '100%',
                      }}
                    >
                      {event.title}
                    </span>
                    <span style={{ fontSize: 11, color: OBSIDIAN.muted }}>
                      {event.dateKey === todayKey ? 'Today' : event.dateKey} -{' '}
                      {formatHourLabel(event.startHour)}
                    </span>
                  </button>
                ))}
              {needsActionCount === 0 ? (
                <div style={{ fontSize: 11.5, color: OBSIDIAN.muted, padding: '4px 2px' }}>
                  All email calendar invites have been responded to.
                </div>
              ) : null}
            </div>
          </div>
        </aside>

        {/* Main Schedule Area */}
        <main
          style={{
            display: 'flex',
            flexDirection: 'column',
            minWidth: 0,
            minHeight: 0,
            overflow: 'hidden',
            background: OBSIDIAN.bg,
          }}
        >
          {viewMode === 'Agenda' ? (
            <div
              style={{
                flex: 1,
                overflowY: 'auto',
                padding: '18px 22px 28px',
                display: 'flex',
                flexDirection: 'column',
                gap: 20,
              }}
            >
              {agendaGroups.length === 0 ? (
                <div
                  style={{
                    border: `1px solid ${OBSIDIAN.border}`,
                    borderRadius: 12,
                    background: OBSIDIAN.surface,
                    padding: 32,
                    textAlign: 'center',
                    color: OBSIDIAN.muted,
                  }}
                >
                  No events match the current filter.
                </div>
              ) : (
                agendaGroups.map((group) => (
                  <div key={group.dateKey} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingBottom: 6,
                        borderBottom: `1px solid ${OBSIDIAN.border}`,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 800,
                          color: group.dateKey === todayKey ? OBSIDIAN.accent : OBSIDIAN.text,
                        }}
                      >
                        {group.dateKey === todayKey ? `Today - ${formatFullDate(group.date)}` : formatFullDate(group.date)}
                      </span>
                      <span style={{ fontSize: 11, color: OBSIDIAN.muted }}>
                        {group.items.length} event{group.items.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {group.items.map((event) => renderEventCard(event, false))}
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : viewMode === 'Week' ? (
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              {/* Week Day Header Row */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '68px repeat(7, minmax(0, 1fr))',
                  borderBottom: `1px solid ${OBSIDIAN.border}`,
                  background: OBSIDIAN.surface,
                }}
              >
                <div
                  style={{
                    padding: '10px 8px',
                    fontSize: 10.5,
                    fontWeight: 700,
                    color: OBSIDIAN.muted,
                    borderRight: `1px solid ${OBSIDIAN.border}`,
                    textAlign: 'right',
                  }}
                >
                  GMT
                </div>
                {weekDays.map((day) => {
                  const isToday = day.key === todayKey;
                  const isSelected = day.key === selectedDateKey;
                  return (
                    <button
                      key={day.key}
                      type="button"
                      onClick={() => selectDateAndSync(day.date)}
                      style={{
                        padding: '8px 6px',
                        borderRight: `1px solid ${OBSIDIAN.border}`,
                        background: isSelected ? 'color-mix(in srgb, var(--accent) 8%, transparent)' : 'transparent',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: 2,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          color: isToday ? OBSIDIAN.accent : OBSIDIAN.muted,
                        }}
                      >
                        {WEEKDAY_LABELS[day.date.getDay()]}
                      </span>
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 999,
                          display: 'grid',
                          placeItems: 'center',
                          fontSize: 12,
                          fontWeight: 800,
                          background: isToday ? OBSIDIAN.accent : 'transparent',
                          color: isToday ? OBSIDIAN.bg : OBSIDIAN.text,
                        }}
                      >
                        {day.date.getDate()}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Week Hourly Grid */}
              <div style={{ flex: 1, overflowY: 'auto', position: 'relative' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '68px repeat(7, minmax(0, 1fr))',
                    position: 'relative',
                    height: hours.length * HOUR_HEIGHT_PX,
                  }}
                >
                  {/* Hour Labels Column */}
                  <div style={{ borderRight: `1px solid ${OBSIDIAN.border}` }}>
                    {hours.map((hour) => (
                      <div
                        key={hour}
                        style={{
                          height: HOUR_HEIGHT_PX,
                          padding: '4px 8px 0 0',
                          textAlign: 'right',
                          fontSize: 10.5,
                          color: OBSIDIAN.muted,
                          borderBottom: `1px solid ${OBSIDIAN.border}`,
                        }}
                      >
                        {formatHourLabel(hour)}
                      </div>
                    ))}
                  </div>

                  {/* Day Columns */}
                  {weekDays.map((day) => {
                    const colEvents = visibleEvents.filter((event) => event.dateKey === day.key);
                    return (
                      <div
                        key={day.key}
                        style={{
                          position: 'relative',
                          borderRight: `1px solid ${OBSIDIAN.border}`,
                          background:
                            day.key === selectedDateKey ? 'color-mix(in srgb, var(--accent) 3%, transparent)' : 'transparent',
                        }}
                      >
                        {hours.map((hour) => (
                          <div
                            key={hour}
                            style={{
                              height: HOUR_HEIGHT_PX,
                              borderBottom: `1px solid ${OBSIDIAN.border}`,
                            }}
                          />
                        ))}

                        {day.key === todayKey && showNowLine ? (
                          <div
                            aria-hidden
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              top: (currentDecimalHour - TIMELINE_START_HOUR) * HOUR_HEIGHT_PX,
                              height: 2,
                              background: OBSIDIAN.accent,
                              zIndex: 2,
                            }}
                          />
                        ) : null}

                        {colEvents.map((event) => {
                          const clampedStart = Math.max(
                            TIMELINE_START_HOUR,
                            Math.min(TIMELINE_END_HOUR, event.startHour),
                          );
                          const topPx = (clampedStart - TIMELINE_START_HOUR) * HOUR_HEIGHT_PX + 2;
                          const heightPx = Math.max(36, event.durationHours * HOUR_HEIGHT_PX - 4);
                          const isSelected = selectedEventId === event.id;

                          return (
                            <button
                              key={event.id}
                              type="button"
                              onClick={() => {
                                selectDateAndSync(day.date);
                                setSelectedEventId(event.id);
                              }}
                              style={{
                                position: 'absolute',
                                left: 4,
                                right: 4,
                                top: topPx,
                                height: heightPx,
                                borderRadius: 8,
                                padding: '5px 7px',
                                background: isSelected
                                  ? 'color-mix(in srgb, var(--accent) 20%, transparent)'
                                  : OBSIDIAN.surface,
                                border: `1px solid ${isSelected ? OBSIDIAN.accent : OBSIDIAN.border}`,
                                borderLeft: `3px solid ${
                                  event.rsvpStatus === 'Declined' ? OBSIDIAN.muted : OBSIDIAN.accent
                                }`,
                                textAlign: 'left',
                                overflow: 'hidden',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 2,
                                zIndex: 3,
                              }}
                            >
                              <span
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  color: OBSIDIAN.text,
                                  whiteSpace: 'nowrap',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  width: '100%',
                                  textDecoration:
                                    event.rsvpStatus === 'Declined' ? 'line-through' : 'none',
                                }}
                              >
                                {event.title}
                              </span>
                              <span style={{ fontSize: 10, color: OBSIDIAN.muted }}>
                                {formatHourLabel(event.startHour)} - {event.videoProvider}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Selected Event Inspector Bar */}
              {selectedEvent ? (
                <div
                  style={{
                    borderTop: `1px solid ${OBSIDIAN.border}`,
                    background: OBSIDIAN.bg,
                    padding: '12px 18px',
                    maxHeight: 280,
                    overflowY: 'auto',
                  }}
                >
                  {renderEventCard(selectedEvent, true)}
                </div>
              ) : null}
            </div>
          ) : (
            /* Day View: Split Timeline (8 AM - 8 PM) + Selected Event Inspector */
            <div
              style={{
                flex: 1,
                display: 'grid',
                gridTemplateColumns: 'minmax(0, 1.3fr) minmax(300px, 1fr)',
                minHeight: 0,
                overflow: 'hidden',
              }}
            >
              {/* Hourly Timeline */}
              <div
                style={{
                  borderRight: `1px solid ${OBSIDIAN.border}`,
                  display: 'flex',
                  flexDirection: 'column',
                  minHeight: 0,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 16px',
                    borderBottom: `1px solid ${OBSIDIAN.border}`,
                    background: OBSIDIAN.surface,
                  }}
                >
                  <span style={{ fontSize: 13, fontWeight: 700, color: OBSIDIAN.text }}>
                    {selectedDateKey === todayKey
                      ? `Today - ${formatFullDate(selectedDate)}`
                      : formatFullDate(selectedDate)}
                  </span>
                  <span style={{ fontSize: 11.5, color: OBSIDIAN.muted }}>
                    {dayEvents.length} scheduled
                  </span>
                </div>

                <div style={{ flex: 1, overflowY: 'auto', position: 'relative' }}>
                  <div
                    style={{
                      position: 'relative',
                      height: hours.length * HOUR_HEIGHT_PX,
                    }}
                  >
                    {hours.map((hour) => (
                      <div
                        key={hour}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '72px minmax(0, 1fr)',
                          height: HOUR_HEIGHT_PX,
                          borderBottom: `1px solid ${OBSIDIAN.border}`,
                        }}
                      >
                        <div
                          style={{
                            padding: '6px 10px 0 0',
                            textAlign: 'right',
                            fontSize: 11,
                            color: OBSIDIAN.muted,
                            borderRight: `1px solid ${OBSIDIAN.border}`,
                          }}
                        >
                          {formatHourLabel(hour)}
                        </div>
                        <div />
                      </div>
                    ))}

                    {selectedDateKey === todayKey && showNowLine ? (
                      <div
                        aria-hidden
                        style={{
                          position: 'absolute',
                          left: 72,
                          right: 0,
                          top: (currentDecimalHour - TIMELINE_START_HOUR) * HOUR_HEIGHT_PX,
                          height: 2,
                          background: OBSIDIAN.accent,
                          zIndex: 2,
                        }}
                      >
                        <span
                          style={{
                            position: 'absolute',
                            left: -5,
                            top: -4,
                            width: 10,
                            height: 10,
                            borderRadius: 999,
                            background: OBSIDIAN.accent,
                          }}
                        />
                      </div>
                    ) : null}

                    {dayEvents.map((event) => {
                      const clampedStart = Math.max(
                        TIMELINE_START_HOUR,
                        Math.min(TIMELINE_END_HOUR, event.startHour),
                      );
                      const topPx = (clampedStart - TIMELINE_START_HOUR) * HOUR_HEIGHT_PX + 3;
                      const heightPx = Math.max(46, event.durationHours * HOUR_HEIGHT_PX - 6);
                      const isSelected = selectedEventId === event.id;
                      const badge = rsvpBadgeMeta(event.rsvpStatus);

                      return (
                        <button
                          key={event.id}
                          type="button"
                          onClick={() => setSelectedEventId(event.id)}
                          style={{
                            position: 'absolute',
                            left: 82,
                            right: 14,
                            top: topPx,
                            height: heightPx,
                            borderRadius: 10,
                            padding: '8px 12px',
                            background: isSelected
                              ? 'color-mix(in srgb, var(--accent) 16%, transparent)'
                              : OBSIDIAN.surface,
                            border: `1px solid ${isSelected ? OBSIDIAN.accent : OBSIDIAN.border}`,
                            borderLeft: `3px solid ${
                              event.rsvpStatus === 'Declined' ? OBSIDIAN.muted : OBSIDIAN.accent
                            }`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            textAlign: 'left',
                            zIndex: 3,
                            overflow: 'hidden',
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontSize: 13,
                                fontWeight: 700,
                                color: OBSIDIAN.text,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                textDecoration:
                                  event.rsvpStatus === 'Declined' ? 'line-through' : 'none',
                              }}
                            >
                              {event.title}
                            </div>
                            <div
                              style={{
                                fontSize: 11,
                                color: OBSIDIAN.muted,
                                marginTop: 2,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                              }}
                            >
                              <span>{formatTimeRange(event.startHour, event.durationHours)}</span>
                              <span>{event.location}</span>
                            </div>
                          </div>

                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 999,
                              color: badge.color,
                              background: badge.bg,
                              border: `1px solid ${badge.border}`,
                              flex: 'none',
                            }}
                          >
                            {event.rsvpStatus}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right Inspector / Day Event Cards */}
              <div
                style={{
                  overflowY: 'auto',
                  padding: 16,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  background: OBSIDIAN.bg,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: OBSIDIAN.muted,
                  }}
                >
                  {selectedEvent && selectedEvent.dateKey === selectedDateKey
                    ? 'Selected Event Details'
                    : `Schedule for ${formatFullDate(selectedDate)}`}
                </div>

                {selectedEvent && selectedEvent.dateKey === selectedDateKey ? (
                  renderEventCard(selectedEvent, false)
                ) : null}

                {dayEvents.filter((event) => event.id !== selectedEvent?.id).length > 0 ? (
                  <>
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: OBSIDIAN.muted,
                        marginTop: 4,
                      }}
                    >
                      Other Events Today
                    </div>
                    {dayEvents
                      .filter((event) => event.id !== selectedEvent?.id)
                      .map((event) => renderEventCard(event, true))}
                  </>
                ) : null}

                {dayEvents.length === 0 ? (
                  <div
                    style={{
                      background: OBSIDIAN.surface,
                      border: `1px solid ${OBSIDIAN.border}`,
                      borderRadius: 12,
                      padding: 24,
                      textAlign: 'center',
                      color: OBSIDIAN.muted,
                      fontSize: 12.5,
                    }}
                  >
                    No events scheduled for {formatFullDate(selectedDate)}. Use New Event to book time.
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </main>
      </div>
    </section>
  );
}
