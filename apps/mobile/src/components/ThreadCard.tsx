import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Circle,
  CircleCheck,
  Clock,
  Mail,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  Users,
} from 'lucide-react-native';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Thread, Message, MessageAttachment } from '../types';
import {
  attachmentSizeOf,
  avatarColor,
  formatBytes,
  formatMailDate,
  initialsFor,
  phishingKindOf,
  riskScoreOf,
  rn,
  threadMessages,
  threadSenderAddress,
  threadSenderName,
} from '../lib/mail-utils';

export type ThreadAction = 'toggleRead' | 'toggleFlag' | 'archive' | 'trash' | 'snooze';

export interface ThreadCardProps {
  thread: Thread;
  onPress: (thread: Thread) => void;
  onAction: (action: ThreadAction, thread: Thread) => void;
  onLongPress?: (thread: Thread) => void;
  selected?: boolean;
  selectionMode?: boolean;
}

const CATEGORY_LABELS: Record<string, string> = {
  PRIMARY: 'Primary',
  UPDATES: 'Updates',
  SOCIAL: 'Social',
  PROMOTIONS: 'Promotions',
  FORUMS: 'Forums',
};

function getTwoLetterInitials(name: string, address?: string): string {
  const init = initialsFor(name || address || 'QM');
  if (init.length >= 2) return init.slice(0, 2);
  const raw = (name || address || 'QM').replace(/[^a-zA-Z0-9]/g, '');
  if (raw.length >= 2) return raw.slice(0, 2).toUpperCase();
  return (raw + 'M').slice(0, 2).toUpperCase();
}

export function ThreadCard({
  thread,
  onPress,
  onAction,
  onLongPress,
  selected = false,
  selectionMode = false,
}: ThreadCardProps): React.ReactNode {
  const [actionsOpen, setActionsOpen] = useState(false);
  const translateX = useRef(new rn.Animated.Value(0)).current;
  const actionRef = useRef(onAction);

  useEffect(() => {
    actionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    translateX.setValue(0);
    setActionsOpen(false);
  }, [thread.threadId, translateX]);

  const settle = () => {
    rn.Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      bounciness: 0,
      speed: 18,
    }).start();
  };

  const responder = useMemo(
    () =>
      rn.PanResponder.create({
        onMoveShouldSetPanResponder: (_event: any, gesture: any) =>
          !selectionMode && Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event: any, gesture: any) => {
          if (selectionMode) return;
          translateX.setValue(Math.max(-150, Math.min(150, gesture.dx)));
        },
        onPanResponderRelease: (_event: any, gesture: any) => {
          if (selectionMode) {
            settle();
            return;
          }
          if (gesture.dx > 96) {
            actionRef.current('archive', thread);
            settle();
            return;
          }
          if (gesture.dx < -96) {
            actionRef.current('trash', thread);
            settle();
            return;
          }
          settle();
        },
        onPanResponderTerminate: settle,
      }),
    [thread, translateX, selectionMode],
  );

  const senderName = threadSenderName(thread);
  const senderAddress = threadSenderAddress(thread);
  const phishing = phishingKindOf(thread.phishingVerdict);
  const risk = riskScoreOf(thread);
  const messages = threadMessages(thread);
  const attachmentCount = messages.reduce(
    (total: number, message: Message) => total + (message.attachments?.length ?? 0),
    0,
  );
  const attachmentBytes = messages.reduce(
    (total: number, message: Message) =>
      total +
      (message.attachments ?? []).reduce(
        (sum: number, attachment: MessageAttachment) => sum + attachmentSizeOf(attachment),
        0,
      ),
    0,
  );
  const snoozed = thread.folder === 'SNOOZED' && thread.snoozedUntil ? thread.snoozedUntil : null;
  const participantCount = Math.max(thread.participants?.length ?? 0, thread.messageCount ?? 1);

  const phishingColor =
    phishing === 'phishing'
      ? colors.security.phishing
      : phishing === 'suspicious'
        ? colors.security.suspicious
        : phishing === 'legitimate'
          ? colors.security.legitimate
          : colors.security.neutral;

  const ShieldIcon =
    phishing === 'phishing' || phishing === 'suspicious'
      ? ShieldAlert
      : phishing === 'legitimate'
        ? ShieldCheck
        : Shield;

  const shieldLabel =
    phishing === 'legitimate'
      ? 'SAFE'
      : phishing === 'suspicious'
        ? `SUSPICIOUS ${risk}`
        : phishing === 'phishing'
          ? 'PHISHING'
          : 'SECURE';

  const categoryColor = colors.categories[thread.category] ?? colors.accent;

  const runAction = (action: ThreadAction) => {
    setActionsOpen(false);
    onAction(action, thread);
  };

  const handleCardPress = () => {
    onPress(thread);
  };

  const handleCardLongPress = () => {
    if (onLongPress) {
      onLongPress(thread);
    } else {
      setActionsOpen((open) => !open);
    }
  };

  return (
    <View style={styles.shell}>
      {!selectionMode ? (
        <>
          <View style={[styles.swipeHint, styles.swipeArchive]}>
            <Archive size={16} color={colors.success} />
            <Text style={[styles.swipeLabel, { color: colors.success }]}>ARCHIVE</Text>
          </View>
          <View style={[styles.swipeHint, styles.swipeTrash]}>
            <Text style={[styles.swipeLabel, { color: colors.danger }]}>TRASH</Text>
            <Trash2 size={16} color={colors.danger} />
          </View>
        </>
      ) : null}

      <rn.Animated.View
        style={{ transform: [{ translateX: selectionMode ? 0 : translateX }] }}
        {...responder.panHandlers}
      >
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={handleCardPress}
          onLongPress={handleCardLongPress}
          delayLongPress={260}
          accessibilityRole="button"
          accessibilityLabel={`${selected ? 'Selected. ' : ''}${thread.unread ? 'Unread. ' : ''}${senderName}. ${thread.subject}`}
          accessibilityHint="Tap to view or select, swipe right to archive, swipe left to trash, long press to select"
          accessibilityActions={[
            { name: 'archive', label: 'Archive' },
            { name: 'trash', label: 'Trash' },
            { name: 'snooze', label: 'Snooze' },
            { name: 'flag', label: thread.flagged ? 'Unstar' : 'Star' },
          ]}
          onAccessibilityAction={(event: any) => {
            const name = event.nativeEvent.actionName;
            if (name === 'archive') runAction('archive');
            else if (name === 'trash') runAction('trash');
            else if (name === 'snooze') runAction('snooze');
            else if (name === 'flag') runAction('toggleFlag');
          }}
          style={[
            styles.card,
            thread.unread && styles.cardUnread,
            selected && styles.cardSelected,
          ]}
        >
          {thread.unread ? <View style={styles.unreadEdge} /> : null}

          <View style={styles.row}>
            {selectionMode ? (
              <View style={styles.selectionIndicator}>
                {selected ? (
                  <CircleCheck size={22} color={colors.accent} fill={colors.accent} />
                ) : (
                  <Circle size={22} color={colors.muted} />
                )}
              </View>
            ) : null}

            <View
              style={[
                styles.avatar,
                { backgroundColor: avatarColor(senderAddress || senderName) },
              ]}
            >
              <Text style={styles.avatarText}>
                {getTwoLetterInitials(senderName, senderAddress)}
              </Text>
            </View>

            <View style={styles.content}>
              <View style={styles.topRow}>
                <View style={styles.senderWrap}>
                  {thread.unread ? <View style={styles.unreadDot} /> : null}
                  <Text
                    style={[styles.sender, thread.unread && styles.senderUnread]}
                    numberOfLines={1}
                  >
                    {senderName}
                  </Text>
                  {participantCount > 1 ? (
                    <View style={styles.participantBadge}>
                      <Users size={10} color={colors.textSecondary} />
                      <Text style={styles.participantCountText}>{participantCount}</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.topRightWrap}>
                  <View
                    style={[
                      styles.shieldBadge,
                      { borderColor: `${phishingColor}44`, backgroundColor: `${phishingColor}12` },
                    ]}
                  >
                    <ShieldIcon size={10} color={phishingColor} />
                    <Text style={[styles.shieldLabel, { color: phishingColor }]}>
                      {shieldLabel}
                    </Text>
                  </View>
                  <Text style={styles.time}>{formatMailDate(thread.lastMessageAt)}</Text>
                  <TouchableOpacity
                    onPress={() => runAction('toggleFlag')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={styles.starToggle}
                    accessibilityRole="button"
                    accessibilityLabel={thread.flagged ? 'Unstar thread' : 'Star thread'}
                  >
                    <Star
                      size={15}
                      color={thread.flagged ? colors.warning : colors.muted}
                      fill={thread.flagged ? colors.warning : 'transparent'}
                    />
                  </TouchableOpacity>
                </View>
              </View>

              <Text style={[styles.subject, thread.unread && styles.subjectUnread]} numberOfLines={1}>
                {thread.subject || '(no subject)'}
              </Text>
              <Text style={styles.snippet} numberOfLines={2}>
                {thread.snippet || 'No preview text.'}
              </Text>

              <View style={styles.metaRow}>
                <View
                  style={[
                    styles.categoryChip,
                    {
                      backgroundColor: `${categoryColor}18`,
                      borderColor: `${categoryColor}44`,
                    },
                  ]}
                >
                  <View style={[styles.categoryDot, { backgroundColor: categoryColor }]} />
                  <Text style={[styles.categoryChipText, { color: categoryColor }]}>
                    {CATEGORY_LABELS[thread.category] ?? thread.category}
                  </Text>
                </View>

                {attachmentCount > 0 ? (
                  <View style={styles.metaChip}>
                    <Mail size={11} color={colors.textSecondary} />
                    <Text style={styles.metaChipText}>
                      {attachmentCount} FILE{attachmentCount > 1 ? 'S' : ''} {formatBytes(attachmentBytes)}
                    </Text>
                  </View>
                ) : null}

                {snoozed ? (
                  <View style={styles.metaChip}>
                    <Clock size={11} color={colors.warning} />
                    <Text style={[styles.metaChipText, { color: colors.warning }]}>
                      {formatMailDate(snoozed)}
                    </Text>
                  </View>
                ) : null}

                <View style={styles.metaSpacer} />

                {!selectionMode ? (
                  <TouchableOpacity
                    onPress={() => setActionsOpen((open) => !open)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={actionsOpen ? 'Hide message actions' : 'Show message actions'}
                  >
                    <Text style={styles.actionsToggle}>{actionsOpen ? 'HIDE' : 'ACTIONS'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {actionsOpen && !selectionMode ? (
                <View style={styles.actionRail}>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('archive')}
                    accessibilityRole="button"
                    accessibilityLabel="Archive thread"
                  >
                    <Archive size={14} color={colors.success} />
                    <Text style={[styles.actionLabel, { color: colors.success }]}>Archive</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('trash')}
                    accessibilityRole="button"
                    accessibilityLabel="Move to trash"
                  >
                    <Trash2 size={14} color={colors.danger} />
                    <Text style={[styles.actionLabel, { color: colors.danger }]}>Trash</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('snooze')}
                    accessibilityRole="button"
                    accessibilityLabel="Snooze thread"
                  >
                    <Clock size={14} color={colors.warning} />
                    <Text style={[styles.actionLabel, { color: colors.warning }]}>Snooze</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('toggleFlag')}
                    accessibilityRole="button"
                    accessibilityLabel={thread.flagged ? 'Remove star' : 'Star thread'}
                  >
                    <Star
                      size={14}
                      color={colors.warning}
                      fill={thread.flagged ? colors.warning : 'transparent'}
                    />
                    <Text style={[styles.actionLabel, { color: colors.warning }]}>
                      {thread.flagged ? 'Unstar' : 'Star'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('toggleRead')}
                    accessibilityRole="button"
                    accessibilityLabel={thread.unread ? 'Mark as read' : 'Mark as unread'}
                  >
                    <Mail size={14} color={colors.accent} />
                    <Text style={[styles.actionLabel, { color: colors.accent }]}>
                      {thread.unread ? 'Read' : 'Unread'}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      </rn.Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    backgroundColor: colors.background,
  },
  swipeHint: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.base,
  },
  swipeArchive: {
    left: 0,
  },
  swipeTrash: {
    right: 0,
  },
  swipeLabel: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wider,
  },
  card: {
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingVertical: spacing.md,
    paddingLeft: spacing.base,
    paddingRight: spacing.md,
  },
  cardUnread: {
    backgroundColor: colors.surface,
  },
  cardSelected: {
    backgroundColor: colors.surfaceActive,
  },
  unreadEdge: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: colors.accent,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  selectionIndicator: {
    paddingTop: spacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  content: {
    flex: 1,
    minWidth: 0,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  senderWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
    minWidth: 0,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  sender: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    flexShrink: 1,
  },
  senderUnread: {
    color: colors.text,
    fontWeight: typography.fontWeights.bold,
  },
  participantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  participantCountText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  topRightWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  shieldBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  shieldLabel: {
    fontSize: 9,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  time: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  starToggle: {
    padding: 2,
    marginLeft: 2,
  },
  subject: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.medium,
    marginTop: 2,
  },
  subjectUnread: {
    color: colors.text,
    fontWeight: typography.fontWeights.bold,
  },
  snippet: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  metaSpacer: {
    flex: 1,
  },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  categoryDot: {
    width: 5,
    height: 5,
    borderRadius: radii.full,
  },
  categoryChipText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaChipText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.medium,
  },
  actionsToggle: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wider,
  },
  actionRail: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  actionButton: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  actionLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
  },
});
