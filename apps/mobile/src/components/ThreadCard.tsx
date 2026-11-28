import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Archive, Clock, Mail, ShieldAlert, ShieldCheck, Star, Trash2 } from 'lucide-react-native';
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
}

const CATEGORY_LABELS: Record<string, string> = {
  PRIMARY: 'Primary',
  UPDATES: 'Updates',
  SOCIAL: 'Social',
  PROMOTIONS: 'Promotions',
  FORUMS: 'Forums',
};

export function ThreadCard({ thread, onPress, onAction }: ThreadCardProps): React.ReactNode {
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
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderMove: (_event: any, gesture: any) => {
          translateX.setValue(Math.max(-150, Math.min(150, gesture.dx)));
        },
        onPanResponderRelease: (_event: any, gesture: any) => {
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
    [thread, translateX],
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

  const phishingColor =
    phishing === 'phishing'
      ? colors.security.phishing
      : phishing === 'suspicious'
        ? colors.security.suspicious
        : phishing === 'legitimate'
          ? colors.security.legitimate
          : colors.security.neutral;

  const PhishingIcon = phishing === 'phishing' ? ShieldAlert : ShieldCheck;

  const runAction = (action: ThreadAction) => {
    setActionsOpen(false);
    onAction(action, thread);
  };

  return (
    <View style={styles.shell}>
      <View style={[styles.swipeHint, styles.swipeArchive]}>
        <Archive size={16} color={colors.success} />
        <Text style={[styles.swipeLabel, { color: colors.success }]}>ARCHIVE</Text>
      </View>
      <View style={[styles.swipeHint, styles.swipeTrash]}>
        <Text style={[styles.swipeLabel, { color: colors.danger }]}>TRASH</Text>
        <Trash2 size={16} color={colors.danger} />
      </View>

      <rn.Animated.View style={{ transform: [{ translateX }] }} {...responder.panHandlers}>
        <TouchableOpacity
          activeOpacity={0.82}
          onPress={() => onPress(thread)}
          onLongPress={() => setActionsOpen((open) => !open)}
          delayLongPress={280}
          accessibilityRole="button"
          accessibilityLabel={`${thread.unread ? 'Unread. ' : ''}${senderName}. ${thread.subject}`}
          accessibilityHint="Swipe right to archive, swipe left to trash, long press for actions"
          accessibilityActions={[
            { name: 'archive', label: 'Archive' },
            { name: 'trash', label: 'Trash' },
            { name: 'snooze', label: 'Snooze' },
            { name: 'flag', label: thread.flagged ? 'Unflag' : 'Flag' },
          ]}
          onAccessibilityAction={(event: any) => {
            const name = event.nativeEvent.actionName;
            if (name === 'archive') runAction('archive');
            else if (name === 'trash') runAction('trash');
            else if (name === 'snooze') runAction('snooze');
            else if (name === 'flag') runAction('toggleFlag');
          }}
          style={[styles.card, thread.unread && styles.cardUnread]}
        >
          {thread.unread ? <View style={styles.unreadEdge} /> : null}

          <View style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: avatarColor(senderAddress || senderName) }]}>
              <Text style={styles.avatarText}>{initialsFor(senderName)}</Text>
            </View>

            <View style={styles.content}>
              <View style={styles.topRow}>
                <View style={styles.senderWrap}>
                  {thread.unread ? <View style={styles.unreadDot} /> : null}
                  <Text style={[styles.sender, thread.unread && styles.senderUnread]} numberOfLines={1}>
                    {senderName}
                  </Text>
                  {thread.messageCount > 1 ? (
                    <Text style={styles.count}>({thread.messageCount})</Text>
                  ) : null}
                </View>
                <Text style={styles.time}>{formatMailDate(thread.lastMessageAt)}</Text>
              </View>

              <Text style={[styles.subject, thread.unread && styles.subjectUnread]} numberOfLines={1}>
                {thread.subject || '(no subject)'}
              </Text>
              <Text style={styles.snippet} numberOfLines={2}>
                {thread.snippet || 'No preview text.'}
              </Text>

              <View style={styles.metaRow}>
                <View style={[styles.badge, { backgroundColor: `${colors.categories[thread.category]}22` }]}>
                  <Text style={[styles.badgeText, { color: colors.categories[thread.category] }]}>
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

                {thread.flagged ? <Star size={13} color={colors.warning} fill={colors.warning} /> : null}

                <View style={[styles.badge, styles.phishingBadge, { borderColor: phishingColor }]}>
                  <PhishingIcon size={11} color={phishingColor} />
                  <Text style={[styles.badgeText, { color: phishingColor }]}>
                    {phishing === 'legitimate'
                      ? 'SAFE'
                      : phishing === 'suspicious'
                        ? `SUSPICIOUS ${risk}`
                        : phishing === 'phishing'
                          ? 'PHISHING'
                          : 'UNSCANNED'}
                  </Text>
                </View>

                <TouchableOpacity
                  onPress={() => setActionsOpen((open) => !open)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={actionsOpen ? 'Hide message actions' : 'Show message actions'}
                >
                  <Text style={styles.actionsToggle}>{actionsOpen ? 'HIDE' : 'ACTIONS'}</Text>
                </TouchableOpacity>
              </View>

              {actionsOpen ? (
                <View style={styles.actionRail}>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('toggleRead')}
                    accessibilityRole="button"
                    accessibilityLabel={thread.unread ? 'Mark as read' : 'Mark as unread'}
                  >
                    <Mail size={14} color={colors.textSecondary} />
                    <Text style={styles.actionLabel}>{thread.unread ? 'Read' : 'Unread'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('toggleFlag')}
                    accessibilityRole="button"
                    accessibilityLabel={thread.flagged ? 'Remove star' : 'Star thread'}
                  >
                    <Star size={14} color={colors.warning} />
                    <Text style={styles.actionLabel}>{thread.flagged ? 'Unstar' : 'Star'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('archive')}
                    accessibilityRole="button"
                    accessibilityLabel="Archive thread"
                  >
                    <Archive size={14} color={colors.success} />
                    <Text style={styles.actionLabel}>Archive</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('snooze')}
                    accessibilityRole="button"
                    accessibilityLabel="Snooze thread"
                  >
                    <Clock size={14} color={colors.warning} />
                    <Text style={styles.actionLabel}>Snooze</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => runAction('trash')}
                    accessibilityRole="button"
                    accessibilityLabel="Move to trash"
                  >
                    <Trash2 size={14} color={colors.danger} />
                    <Text style={styles.actionLabel}>Trash</Text>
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
    gap: spacing.md,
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
    color: colors.textInverse,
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
  count: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  time: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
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
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radii.full,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  phishingBadge: {
    borderWidth: 1,
    backgroundColor: colors.background,
  },
  badgeText: {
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
  },
  actionButton: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: spacing.xs,
  },
  actionLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.medium,
  },
});

