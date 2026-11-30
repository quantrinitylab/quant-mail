/**
 * QuantMail Sovereign Mobile Client - CalendarScreen
 * Mobile Calendar view with Today's agenda, meeting invites,
 * RSVP actions ('Accept', 'Maybe', 'Decline'), and 'Join Video Call' launch.
 * Strict zero-emoji UI with Obsidian high-contrast theme.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  RefreshControl,
  Alert,
  Modal,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import {
  Calendar as CalendarIcon,
  Video,
  Clock,
  MapPin,
  Users,
  Check,
  HelpCircle,
  X,
  Plus,
  Send,
} from 'lucide-react-native';

import { colors } from '../theme/colors';
import { spacing, radii, typography } from '../theme/spacing';
import { CalendarEvent, CalendarRsvpStatus } from '../types';
import { storage } from '../lib/storage';
import { openExternalUrl } from '../lib/mail-utils';

const CALENDAR_STORAGE_KEY = 'quantmail:calendar_events';

function isoAtHourOffset(dayOffset: number, hour: number, minute = 0): string {
  const date = new Date();
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function buildSeedEvents(): CalendarEvent[] {
  return [
    {
      eventId: 'evt-today-01',
      title: 'QuantMail v3.0 Architecture & Mox Relay Standup',
      organizerName: 'Core Engineering',
      organizerEmail: 'core@quantmail.in',
      startIso: isoAtHourOffset(0, 9, 30),
      endIso: isoAtHourOffset(0, 10, 0),
      location: 'QuantMeet Sovereign Room',
      meetingUrl: 'https://meet.quantmail.in/standup-core',
      isInvite: false,
      rsvpStatus: 'ACCEPTED',
      attendeesCount: 7,
      notes: 'Review FTS5 mobile indexing latency and Ed25519 token rotation.',
    },
    {
      eventId: 'evt-today-02',
      title: 'Zero-Trust Key Vault & DKIM Rotation Review',
      organizerName: 'Elena Vance',
      organizerEmail: 'elena.vance@quantmail.in',
      startIso: isoAtHourOffset(0, 11, 30),
      endIso: isoAtHourOffset(0, 12, 30),
      location: 'Encrypted Bridge #4',
      meetingUrl: 'https://meet.quantmail.in/dkim-security-review',
      isInvite: true,
      rsvpStatus: 'PENDING',
      attendeesCount: 4,
      notes: 'Sign off on automated DNS verification retries and domain quarantine alerts.',
    },
    {
      eventId: 'evt-today-03',
      title: 'Enterprise Onboarding UX & Smart Inbox Sync',
      organizerName: 'Marcus Chen',
      organizerEmail: 'marcus@quantmail.in',
      startIso: isoAtHourOffset(0, 14, 0),
      endIso: isoAtHourOffset(0, 14, 45),
      location: 'Studio B / Video Link',
      meetingUrl: 'https://meet.quantmail.in/mobile-ux-sync',
      isInvite: true,
      rsvpStatus: 'PENDING',
      attendeesCount: 5,
      notes: 'Walk through 5-tab navigation shell and VIP contact prioritization.',
    },
    {
      eventId: 'evt-today-04',
      title: 'Resend API Partner Integration Sync',
      organizerName: 'Priya Nair',
      organizerEmail: 'priya@acme-infra.io',
      startIso: isoAtHourOffset(0, 16, 30),
      endIso: isoAtHourOffset(0, 17, 15),
      location: 'External Video Conference',
      meetingUrl: 'https://meet.quantmail.in/partner-api-sync',
      isInvite: true,
      rsvpStatus: 'MAYBE',
      attendeesCount: 3,
      notes: 'Webhook signature verification and batch delivery rate limits.',
    },
    {
      eventId: 'evt-tomorrow-01',
      title: 'Sovereign Node Capacity Planning',
      organizerName: 'David Park',
      organizerEmail: 'david@quantmail.in',
      startIso: isoAtHourOffset(1, 10, 0),
      endIso: isoAtHourOffset(1, 11, 0),
      location: 'QuantMeet Main Hall',
      meetingUrl: 'https://meet.quantmail.in/capacity-plan',
      isInvite: true,
      rsvpStatus: 'PENDING',
      attendeesCount: 9,
      notes: 'Q1 shard expansion and encrypted storage benchmarks.',
    },
  ];
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatTimeRange(startIso: string, endIso: string): string {
  const fmt = (iso: string) => {
    const d = new Date(iso);
    const h = d.getHours();
    const m = d.getMinutes();
    const ampm = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 === 0 ? 12 : h % 12;
    const minStr = m < 10 ? `0${m}` : `${m}`;
    return `${hour12}:${minStr} ${ampm}`;
  };
  return `${fmt(startIso)} - ${fmt(endIso)}`;
}

function durationLabel(startIso: string, endIso: string): string {
  const diffMin = Math.max(15, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
  if (diffMin < 60) return `${diffMin}m`;
  const hrs = Math.floor(diffMin / 60);
  const rem = diffMin % 60;
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function rsvpBadgeMeta(status: CalendarRsvpStatus): {
  label: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'ACCEPTED':
      return { label: 'Accepted', color: colors.success, bg: colors.successSubtle };
    case 'MAYBE':
      return { label: 'Maybe', color: colors.warning, bg: colors.warningSubtle };
    case 'DECLINED':
      return { label: 'Declined', color: colors.danger, bg: colors.dangerSubtle };
    default:
      return { label: 'Pending RSVP', color: colors.accent, bg: colors.accentSubtle };
  }
}

export function CalendarScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [selectedDayOffset, setSelectedDayOffset] = useState<number>(0);
  const [viewMode, setViewMode] = useState<'AGENDA' | 'INVITES'>('AGENDA');
  const [refreshing, setRefreshing] = useState(false);

  // Quick Add Event Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [newMeetingUrl, setNewMeetingUrl] = useState('');
  const [newStartHour, setNewStartHour] = useState('15');

  const loadEvents = useCallback(async () => {
    try {
      const raw = await storage.getItem(CALENDAR_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as CalendarEvent[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setEvents(parsed);
          return;
        }
      }
    } catch {
      // Fallback to seed events
    }
    const seed = buildSeedEvents();
    setEvents(seed);
    await storage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(seed));
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadEvents();
    setRefreshing(false);
  };

  const persistEvents = async (next: CalendarEvent[]) => {
    setEvents(next);
    await storage.setItem(CALENDAR_STORAGE_KEY, JSON.stringify(next));
  };

  const handleRsvp = async (eventId: string, status: CalendarRsvpStatus) => {
    await Haptics.notificationAsync(
      status === 'ACCEPTED'
        ? Haptics.NotificationFeedbackType.Success
        : status === 'DECLINED'
        ? Haptics.NotificationFeedbackType.Warning
        : Haptics.NotificationFeedbackType.Success
    );
    const next = events.map((ev) =>
      ev.eventId === eventId ? { ...ev, rsvpStatus: status } : ev
    );
    await persistEvents(next);
  };

  const handleJoinVideoCall = async (event: CalendarEvent) => {
    if (!event.meetingUrl) return;
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const opened = await openExternalUrl(event.meetingUrl);
    if (!opened) {
      Alert.alert(
        'Video Call Ready',
        `Meeting link: ${event.meetingUrl}`,
        [{ text: 'OK' }]
      );
    }
  };

  const handleCreateEvent = async () => {
    if (!newTitle.trim()) {
      Alert.alert('Validation', 'Please enter a meeting or event title.');
      return;
    }
    const parsedHour = Math.min(22, Math.max(6, parseInt(newStartHour, 10) || 15));
    const created: CalendarEvent = {
      eventId: `evt-local-${Date.now()}`,
      title: newTitle.trim(),
      organizerName: 'You',
      organizerEmail: 'me@quantmail.in',
      startIso: isoAtHourOffset(selectedDayOffset, parsedHour, 0),
      endIso: isoAtHourOffset(selectedDayOffset, parsedHour + 1, 0),
      location: newLocation.trim() || 'QuantMeet Sovereign Room',
      meetingUrl: newMeetingUrl.trim() || 'https://meet.quantmail.in/sovereign-room',
      isInvite: false,
      rsvpStatus: 'ACCEPTED',
      attendeesCount: 2,
    };
    const next = [...events, created].sort(
      (a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime()
    );
    await persistEvents(next);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNewTitle('');
    setNewLocation('');
    setNewMeetingUrl('');
    setAddModalOpen(false);
  };

  const weekDays = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 7 }, (_, offset) => {
      const date = new Date(today);
      date.setDate(today.getDate() + offset);
      return {
        offset,
        dayName: WEEKDAYS[date.getDay()] ?? '',
        dayNumber: date.getDate(),
        date,
      };
    });
  }, []);

  const selectedDate = weekDays[selectedDayOffset]?.date ?? new Date();
  const formattedHeaderDate = `${WEEKDAYS[selectedDate.getDay()]}, ${MONTHS[selectedDate.getMonth()]} ${selectedDate.getDate()}`;

  const agendaEvents = useMemo(() => {
    return events
      .filter((ev) => isSameDay(new Date(ev.startIso), selectedDate))
      .sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime());
  }, [events, selectedDate]);

  const inviteEvents = useMemo(() => {
    return events
      .filter((ev) => ev.isInvite)
      .sort((a, b) => new Date(a.startIso).getTime() - new Date(b.startIso).getTime());
  }, [events]);

  const pendingInvitesCount = useMemo(
    () => events.filter((ev) => ev.isInvite && ev.rsvpStatus === 'PENDING').length,
    [events]
  );

  const renderEventCard = (event: CalendarEvent) => {
    const badge = rsvpBadgeMeta(event.rsvpStatus);
    const isDeclined = event.rsvpStatus === 'DECLINED';

    return (
      <View
        key={event.eventId}
        style={[styles.eventCard, isDeclined && styles.eventCardDeclined]}
      >
        {/* Top Row: Time + Status Pill */}
        <View style={styles.eventTopRow}>
          <View style={styles.timeRow}>
            <Clock size={13} color={colors.accent} />
            <Text style={styles.timeText}>
              {formatTimeRange(event.startIso, event.endIso)}
            </Text>
            <View style={styles.durationPill}>
              <Text style={styles.durationText}>
                {durationLabel(event.startIso, event.endIso)}
              </Text>
            </View>
          </View>

          <View style={[styles.statusBadge, { backgroundColor: badge.bg }]}>
            <Text style={[styles.statusBadgeText, { color: badge.color }]}>
              {badge.label}
            </Text>
          </View>
        </View>

        {/* Event Title */}
        <Text style={[styles.eventTitle, isDeclined && styles.eventTitleDeclined]}>
          {event.title}
        </Text>

        {/* Organizer & Attendees */}
        <View style={styles.metaList}>
          <View style={styles.metaRow}>
            <Users size={13} color={colors.muted} />
            <Text style={styles.metaText} numberOfLines={1}>
              Organizer: {event.organizerName} ({event.attendeesCount} attendees)
            </Text>
          </View>
          {event.location ? (
            <View style={styles.metaRow}>
              <MapPin size={13} color={colors.muted} />
              <Text style={styles.metaText} numberOfLines={1}>
                {event.location}
              </Text>
            </View>
          ) : null}
        </View>

        {event.notes ? (
          <Text style={styles.notesText} numberOfLines={2}>
            {event.notes}
          </Text>
        ) : null}

        {/* RSVP Buttons: Accept, Maybe, Decline */}
        {event.isInvite ? (
          <View style={styles.rsvpRow}>
            <TouchableOpacity
              style={[
                styles.rsvpButton,
                event.rsvpStatus === 'ACCEPTED' && styles.rsvpAcceptActive,
              ]}
              onPress={() => void handleRsvp(event.eventId, 'ACCEPTED')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Accept ${event.title}`}
            >
              <Check
                size={13}
                color={event.rsvpStatus === 'ACCEPTED' ? colors.success : colors.textSecondary}
              />
              <Text
                style={[
                  styles.rsvpButtonText,
                  event.rsvpStatus === 'ACCEPTED' && { color: colors.success, fontWeight: '700' },
                ]}
              >
                Accept
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.rsvpButton,
                event.rsvpStatus === 'MAYBE' && styles.rsvpMaybeActive,
              ]}
              onPress={() => void handleRsvp(event.eventId, 'MAYBE')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Maybe ${event.title}`}
            >
              <HelpCircle
                size={13}
                color={event.rsvpStatus === 'MAYBE' ? colors.warning : colors.textSecondary}
              />
              <Text
                style={[
                  styles.rsvpButtonText,
                  event.rsvpStatus === 'MAYBE' && { color: colors.warning, fontWeight: '700' },
                ]}
              >
                Maybe
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.rsvpButton,
                event.rsvpStatus === 'DECLINED' && styles.rsvpDeclineActive,
              ]}
              onPress={() => void handleRsvp(event.eventId, 'DECLINED')}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`Decline ${event.title}`}
            >
              <X
                size={13}
                color={event.rsvpStatus === 'DECLINED' ? colors.danger : colors.textSecondary}
              />
              <Text
                style={[
                  styles.rsvpButtonText,
                  event.rsvpStatus === 'DECLINED' && { color: colors.danger, fontWeight: '700' },
                ]}
              >
                Decline
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Action Footer: Join Video Call + Email Organizer */}
        <View style={styles.cardFooterRow}>
          {event.meetingUrl ? (
            <TouchableOpacity
              style={styles.joinCallButton}
              onPress={() => void handleJoinVideoCall(event)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`Join Video Call for ${event.title}`}
            >
              <Video size={15} color={colors.textInverse} />
              <Text style={styles.joinCallText}>Join Video Call</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={styles.emailOrganizerButton}
            onPress={() =>
              navigation.navigate('Compose', {
                to: [event.organizerEmail],
                subject: `Re: ${event.title}`,
              })
            }
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Message ${event.organizerName}`}
          >
            <Send size={13} color={colors.textSecondary} />
            <Text style={styles.emailOrganizerText}>Message</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <View style={styles.headerIconBadge}>
            <CalendarIcon size={18} color={colors.accent} />
          </View>
          <View>
            <Text style={styles.screenTitle}>Calendar</Text>
            <Text style={styles.screenSubtitle}>
              {selectedDayOffset === 0 ? `Today - ${formattedHeaderDate}` : formattedHeaderDate}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.addEventButton}
          onPress={() => setAddModalOpen(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Create calendar event"
        >
          <Plus size={16} color={colors.textInverse} />
          <Text style={styles.addEventText}>Event</Text>
        </TouchableOpacity>
      </View>

      {/* Week Day Selector */}
      <View style={styles.dayStripContainer}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dayStripContent}
        >
          {weekDays.map((day) => {
            const isSelected = day.offset === selectedDayOffset;
            const dayHasEvents = events.some((ev) => isSameDay(new Date(ev.startIso), day.date));
            return (
              <TouchableOpacity
                key={day.offset}
                style={[styles.dayPill, isSelected && styles.dayPillSelected]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setSelectedDayOffset(day.offset);
                  setViewMode('AGENDA');
                }}
              >
                <Text style={[styles.dayNameText, isSelected && styles.dayNameTextSelected]}>
                  {day.offset === 0 ? 'Today' : day.dayName}
                </Text>
                <Text style={[styles.dayNumText, isSelected && styles.dayNumTextSelected]}>
                  {day.dayNumber}
                </Text>
                <View
                  style={[
                    styles.dayDot,
                    { backgroundColor: dayHasEvents ? (isSelected ? colors.textInverse : colors.accent) : 'transparent' },
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* Mode Switcher: Today's Agenda vs Meeting Invites */}
      <View style={styles.modeRow}>
        <TouchableOpacity
          style={[styles.modeTab, viewMode === 'AGENDA' && styles.modeTabActive]}
          onPress={() => {
            void Haptics.selectionAsync();
            setViewMode('AGENDA');
          }}
        >
          <Text style={[styles.modeTabText, viewMode === 'AGENDA' && styles.modeTabTextActive]}>
            {selectedDayOffset === 0 ? "Today's Agenda" : 'Day Agenda'} ({agendaEvents.length})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.modeTab, viewMode === 'INVITES' && styles.modeTabActive]}
          onPress={() => {
            void Haptics.selectionAsync();
            setViewMode('INVITES');
          }}
        >
          <Text style={[styles.modeTabText, viewMode === 'INVITES' && styles.modeTabTextActive]}>
            Meeting Invites
          </Text>
          {pendingInvitesCount > 0 ? (
            <View style={styles.inviteCountPill}>
              <Text style={styles.inviteCountText}>{pendingInvitesCount}</Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Event Feed */}
      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 32 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {viewMode === 'AGENDA' ? (
          <>
            {agendaEvents.length === 0 ? (
              <View style={styles.emptyCard}>
                <CalendarIcon size={34} color={colors.border} />
                <Text style={styles.emptyTitle}>Clear Schedule</Text>
                <Text style={styles.emptySubtitle}>
                  No meetings or focus blocks scheduled for {formattedHeaderDate}.
                </Text>
              </View>
            ) : (
              agendaEvents.map(renderEventCard)
            )}

            {selectedDayOffset === 0 && pendingInvitesCount > 0 ? (
              <View style={styles.invitesSummarySection}>
                <Text style={styles.sectionHeading}>
                  Pending Meeting Invites ({pendingInvitesCount})
                </Text>
                {inviteEvents
                  .filter((ev) => ev.rsvpStatus === 'PENDING' && !isSameDay(new Date(ev.startIso), selectedDate))
                  .map(renderEventCard)}
              </View>
            ) : null}
          </>
        ) : inviteEvents.length === 0 ? (
          <View style={styles.emptyCard}>
            <Users size={34} color={colors.border} />
            <Text style={styles.emptyTitle}>No Meeting Invites</Text>
            <Text style={styles.emptySubtitle}>
              Incoming calendar invitations from email threads appear here.
            </Text>
          </View>
        ) : (
          inviteEvents.map(renderEventCard)
        )}
      </ScrollView>

      {/* Quick Create Event Modal */}
      <Modal
        visible={addModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setAddModalOpen(false)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>New Calendar Event</Text>
              <TouchableOpacity onPress={() => setAddModalOpen(false)}>
                <X size={20} color={colors.muted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Title</Text>
            <TextInput
              style={styles.modalInput}
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder="Security sync or deep work block"
              placeholderTextColor={colors.muted}
              autoFocus
            />

            <Text style={styles.inputLabel}>Start Hour (24h, e.g. 15 for 3:00 PM)</Text>
            <TextInput
              style={styles.modalInput}
              value={newStartHour}
              onChangeText={setNewStartHour}
              placeholder="15"
              placeholderTextColor={colors.muted}
              keyboardType="numeric"
            />

            <Text style={styles.inputLabel}>Location</Text>
            <TextInput
              style={styles.modalInput}
              value={newLocation}
              onChangeText={setNewLocation}
              placeholder="QuantMeet Sovereign Room"
              placeholderTextColor={colors.muted}
            />

            <Text style={styles.inputLabel}>Video Call URL</Text>
            <TextInput
              style={styles.modalInput}
              value={newMeetingUrl}
              onChangeText={setNewMeetingUrl}
              placeholder="https://meet.quantmail.in/room"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
            />

            <TouchableOpacity
              style={styles.modalPrimaryButton}
              onPress={() => void handleCreateEvent()}
            >
              <Text style={styles.modalPrimaryButtonText}>Save to Schedule</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  headerIconBadge: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.tight,
  },
  screenSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: 2,
  },
  addEventButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  addEventText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  dayStripContainer: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.background,
  },
  dayStripContent: {
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  dayPill: {
    width: 58,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    gap: 3,
  },
  dayPillSelected: {
    backgroundColor: colors.accent,
    borderColor: colors.accent,
  },
  dayNameText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
  },
  dayNameTextSelected: {
    color: colors.textInverse,
  },
  dayNumText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
  },
  dayNumTextSelected: {
    color: colors.textInverse,
  },
  dayDot: {
    width: 5,
    height: 5,
    borderRadius: radii.full,
  },
  modeRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.md,
  },
  modeTabActive: {
    borderBottomWidth: 2,
    borderBottomColor: colors.accent,
  },
  modeTabText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  modeTabTextActive: {
    color: colors.text,
    fontWeight: typography.fontWeights.bold,
  },
  inviteCountPill: {
    backgroundColor: colors.secondaryAccent,
    borderRadius: radii.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  inviteCountText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  eventCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.sm,
  },
  eventCardDeclined: {
    opacity: 0.65,
    borderColor: colors.borderSubtle,
  },
  eventTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  timeText: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  durationPill: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.xs,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  durationText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.medium,
  },
  statusBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  statusBadgeText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  eventTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    lineHeight: typography.lineHeights.base,
  },
  eventTitleDeclined: {
    textDecorationLine: 'line-through',
    color: colors.muted,
  },
  metaList: {
    gap: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metaText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    flex: 1,
  },
  notesText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    lineHeight: typography.lineHeights.xs,
    backgroundColor: colors.background,
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  rsvpRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xxs,
  },
  rsvpButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rsvpAcceptActive: {
    borderColor: colors.success,
    backgroundColor: colors.successSubtle,
  },
  rsvpMaybeActive: {
    borderColor: colors.warning,
    backgroundColor: colors.warningSubtle,
  },
  rsvpDeclineActive: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSubtle,
  },
  rsvpButtonText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  cardFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xxs,
  },
  joinCallButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accent,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
  },
  joinCallText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  emailOrganizerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
  },
  emailOrganizerText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  invitesSummarySection: {
    marginTop: spacing.sm,
    gap: spacing.md,
  },
  sectionHeading: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    textTransform: 'uppercase',
    letterSpacing: typography.letterSpacing.wide,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  emptySubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
    lineHeight: typography.lineHeights.sm,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalSheet: {
    backgroundColor: colors.modalBackground,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  modalInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modalPrimaryButton: {
    marginTop: spacing.lg,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modalPrimaryButtonText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
});
