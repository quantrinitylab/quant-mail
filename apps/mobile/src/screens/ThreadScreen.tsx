import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Clock,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, Message, Thread } from '../types';
import { apiClient } from '../lib/api-client';
import {
  attachmentDataUrl,
  attachmentSizeOf,
  authBadgeOf,
  avatarColor,
  ccListOf,
  errorMessage,
  formatBytes,
  formatFullDate,
  formatMailDate,
  formatScheduledAt,
  initialsFor,
  messageDateOf,
  openExternalUrl,
  quoteMessage,
  recipientListOf,
  rn,
  senderAddressOf,
  senderNameOf,
  snoozePresets,
  subjectWithPrefix,
  threadMessages,
} from '../lib/mail-utils';
import type { SnoozePreset } from '../lib/mail-utils';
import { HtmlMessageView } from '../components/HtmlMessageView';

export interface ThreadScreenProps {
  navigation: {
    goBack: () => void;
    navigate: (
      screen: 'Compose',
      params?: {
        threadId?: string;
        inReplyTo?: string;
        subject?: string;
        to?: string[];
        cc?: string[];
        body?: string;
        references?: string[];
        mode?: 'reply' | 'replyAll' | 'forward';
      },
    ) => void;
  };
  route: { params: { threadId: string; subject?: string } };
}

const QUICK_REPLIES = ['Thanks, got it!', 'Sounds good', 'Will review shortly'];

function participantLabel(messages: Message[], address: string): string {
  for (const message of messages) {
    if (senderAddressOf(message).toLowerCase() === address.toLowerCase()) {
      return senderNameOf(message);
    }
  }
  return address;
}

export function ThreadScreen({ navigation, route }: ThreadScreenProps): React.ReactNode {
  const threadId = route.params.threadId;
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [blockedCounts, setBlockedCounts] = useState<Record<string, number>>({});
  const [expandedRecipients, setExpandedRecipients] = useState<Record<string, boolean>>({});
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const presets: SnoozePreset[] = useMemo(() => snoozePresets(), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([apiClient.getThread(threadId), apiClient.getAccounts().catch(() => [])])
      .then(([result, accountRows]) => {
        if (cancelled) return;
        const embedded = threadMessages(result.thread);
        const resolved = result.messages && result.messages.length > 0 ? result.messages : embedded;
        setThread(result.thread);
        setMessages(resolved);
        setAccounts(accountRows);
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [threadId]);

  const blockedTotal = useMemo(
    () => Object.values(blockedCounts).reduce((sum, count) => sum + count, 0),
    [blockedCounts],
  );

  const participantChips = useMemo(() => {
    if (!thread) return [];
    const seen = new Set<string>();
    const chips: Array<{ address: string; label: string }> = [];
    const candidates = [...thread.participants, ...messages.map(senderAddressOf)];
    for (const address of candidates) {
      const normalized = (address ?? '').trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push({ address: normalized, label: participantLabel(messages, normalized) });
    }
    return chips.slice(0, 8);
  }, [thread, messages]);

  const noteBlocked = (messageId: string, count: number) => {
    setBlockedCounts((current) => (current[messageId] === count ? current : { ...current, [messageId]: count }));
  };

  const patchThread = async (patch: {
    unread?: boolean;
    flagged?: boolean;
    folder?: 'ARCHIVE' | 'TRASH' | 'INBOX';
  }): Promise<void> => {
    if (!thread) return;
    setBusyAction(patch.folder ?? (patch.flagged !== undefined ? 'flag' : 'read'));
    try {
      const updated = await apiClient.updateThread(thread.threadId, patch);
      if (patch.folder) navigation.goBack();
      else setThread(updated);
    } catch (cause) {
      Alert.alert('Action failed', errorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const confirmSnooze = async (preset: SnoozePreset): Promise<void> => {
    if (!thread || snoozing) return;
    setSnoozing(true);
    try {
      const updated = await apiClient.snoozeThread(thread.threadId, preset.iso);
      setThread(updated);
      setSnoozeOpen(false);
      Alert.alert('Snoozed', `This thread returns ${preset.label.toLowerCase()}.`);
    } catch (cause) {
      Alert.alert('Snooze failed', errorMessage(cause));
    } finally {
      setSnoozing(false);
    }
  };

  const openAttachment = async (attachment: Message['attachments'][number]) => {
    const url = attachmentDataUrl(attachment);
    if (!url) {
      Alert.alert('Attachment unavailable', `${attachment.filename} has no downloadable content in this session.`);
      return;
    }
    if (url.startsWith('data:')) {
      try {
        await rn.Linking.openURL(url);
        return;
      } catch {
        Alert.alert('Preview unavailable', 'The embedded attachment cannot be opened on this device.');
        return;
      }
    }
    const opened = await openExternalUrl(url);
    if (!opened) Alert.alert('Attachment blocked', 'Only http and https attachment links can be opened.');
  };

  const composeFromThread = (mode: 'reply' | 'replyAll' | 'forward') => {
    if (!thread) return;
    const last = messages[messages.length - 1];
    const base = {
      threadId: thread.threadId,
      inReplyTo: last?.messageId,
      subject: subjectWithPrefix(thread.subject, mode === 'forward' ? 'Fwd' : 'Re'),
      references: last ? [...(last.references ?? []), last.messageId].filter(Boolean) : [],
      mode,
    };
    if (mode === 'forward') {
      navigation.navigate('Compose', {
        ...base,
        to: [],
        body: last ? quoteMessage(last) : '',
      });
      return;
    }
    const sender = last ? senderAddressOf(last) : thread.primarySender;
    if (mode === 'replyAll' && last) {
      const self = accounts.map((account) => account.email.toLowerCase());
      const cc = Array.from(
        new Set([
          ...recipientListOf(last),
          ...ccListOf(last),
        ]),
      ).filter((address) => address && !self.includes(address.toLowerCase()) && address.toLowerCase() !== sender.toLowerCase());
      navigation.navigate('Compose', { ...base, to: sender ? [sender] : [], cc });
      return;
    }
    navigation.navigate('Compose', { ...base, to: sender ? [sender] : [] });
  };

  const quickReply = async (body: string): Promise<void> => {
    if (!thread || replyingTo) return;
    const last = messages[messages.length - 1];
    const account =
      accounts.find((candidate) => candidate.accountId === thread.accountIds[0]) ?? accounts[0];
    if (!last || !account) {
      Alert.alert('Reply unavailable', 'No sender or connected account is available for this thread.');
      return;
    }
    setReplyingTo(body);
    try {
      const payload = {
        accountId: account.accountId,
        from: account.email,
        to: [senderAddressOf(last)],
        subject: subjectWithPrefix(thread.subject, 'Re'),
        body,
        inReplyTo: last.messageId,
        threadId: thread.threadId,
        references: [...(last.references ?? []), last.messageId].filter(Boolean),
      };
      await apiClient.sendEmail(payload);
      Alert.alert('Reply sent', `Sent to ${senderAddressOf(last)}.`);
    } catch (cause) {
      Alert.alert('Send failed', errorMessage(cause));
    } finally {
      setReplyingTo(null);
    }
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.centeredText}>Opening thread</Text>
      </View>
    );
  }

  if (error || !thread) {
    return (
      <View style={styles.centered}>
        <AlertTriangle size={30} color={colors.warning} />
        <Text style={styles.centeredTitle}>Thread unavailable</Text>
        <Text style={styles.centeredText}>{error ?? 'This thread could not be found.'}</Text>
        <TouchableOpacity style={styles.secondaryButton} onPress={navigation.goBack} accessibilityRole="button">
          <Text style={styles.secondaryButtonText}>Back to inbox</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const phishingColor =
    thread.phishingVerdict === 'PHISHING'
      ? colors.security.phishing
      : thread.phishingVerdict === 'SUSPICIOUS'
        ? colors.security.suspicious
        : colors.security.legitimate;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerAction}
          onPress={navigation.goBack}
          accessibilityRole="button"
          accessibilityLabel="Back to inbox"
        >
          <ArrowLeft size={18} color={colors.text} />
          <Text style={styles.headerLabel}>Back</Text>
        </TouchableOpacity>

        <View style={styles.headerSpacer} />

        <TouchableOpacity
          style={styles.headerIcon}
          onPress={() => void patchThread({ folder: 'ARCHIVE' })}
          disabled={busyAction !== null}
          accessibilityRole="button"
          accessibilityLabel="Archive thread"
        >
          <Archive size={17} color={colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIcon}
          onPress={() => void patchThread({ flagged: !thread.flagged })}
          disabled={busyAction !== null}
          accessibilityRole="button"
          accessibilityLabel={thread.flagged ? 'Remove star' : 'Star thread'}
        >
          <Star size={17} color={thread.flagged ? colors.warning : colors.textSecondary} fill={thread.flagged ? colors.warning : 'none'} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIcon}
          onPress={() => setSnoozeOpen(true)}
          disabled={busyAction !== null}
          accessibilityRole="button"
          accessibilityLabel="Snooze thread"
        >
          <Clock size={17} color={colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIcon}
          onPress={() => void patchThread({ folder: 'TRASH' })}
          disabled={busyAction !== null}
          accessibilityRole="button"
          accessibilityLabel="Move thread to trash"
        >
          <Trash2 size={17} color={colors.danger} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.subject}>{thread.subject || '(no subject)'}</Text>

        <View style={styles.chipRow}>
          {participantChips.map((chip) => (
            <View key={chip.address} style={styles.participantChip}>
              <View style={[styles.chipAvatar, { backgroundColor: avatarColor(chip.address) }]}>
                <Text style={styles.chipInitials}>{initialsFor(chip.label)}</Text>
              </View>
              <Text style={styles.chipLabel} numberOfLines={1}>
                {chip.label}
              </Text>
            </View>
          ))}
          <View style={[styles.participantChip, styles.riskChip, { borderColor: phishingColor }]}>
            {thread.phishingVerdict === 'PHISHING' || thread.phishingVerdict === 'SUSPICIOUS' ? (
              <ShieldAlert size={12} color={phishingColor} />
            ) : (
              <ShieldCheck size={12} color={phishingColor} />
            )}
            <Text style={[styles.riskLabel, { color: phishingColor }]}>
              {thread.phishingVerdict === 'PHISHING'
                ? 'PHISHING RISK'
                : thread.phishingVerdict === 'SUSPICIOUS'
                  ? 'SUSPICIOUS'
                  : 'CLEAN'}
            </Text>
          </View>
        </View>

        <View style={styles.trackerBanner}>
          <View style={styles.trackerTop}>
            <ShieldCheck size={18} color={colors.success} />
            <Text style={styles.trackerTitle}>Tracker Shield</Text>
          </View>
          <Text style={styles.trackerBody}>
            {blockedTotal === 0
              ? 'No tracking pixels detected in this thread.'
              : blockedTotal === 1
                ? 'Tracker blocked: 1x1 pixel tracking stripped'
                : `Tracker blocked: ${blockedTotal} tracking elements stripped`}
          </Text>
          <View style={styles.trackerToggleRow}>
            <Text style={styles.trackerToggleLabel}>Show remote images</Text>
            <rn.Switch
              value={allowRemoteImages}
              onValueChange={setAllowRemoteImages}
              trackColor={{ false: colors.border, true: colors.accentSubtle }}
              thumbColor={allowRemoteImages ? colors.accent : colors.muted}
              accessibilityLabel="Show remote images"
            />
          </View>
        </View>

        {messages.length === 0 ? (
          <Text style={styles.noMessages}>This thread has no message bodies.</Text>
        ) : (
          messages.map((message) => {
            const messageKey = message.id || message.messageId;
            const badge = authBadgeOf(message);
            const badgeColor =
              badge.state === 'verified'
                ? colors.security.dkimValid
                : badge.state === 'failed'
                  ? colors.security.phishing
                  : colors.security.neutral;
            const expanded = expandedRecipients[messageKey] === true;
            const to = recipientListOf(message);
            const cc = ccListOf(message);
            const recipients = [...to, ...cc];
            return (
              <View key={messageKey} style={styles.messageCard}>
                <View style={styles.messageHeader}>
                  <View style={[styles.messageAvatar, { backgroundColor: avatarColor(senderAddressOf(message)) }]}>
                    <Text style={styles.messageInitials}>{initialsFor(senderNameOf(message))}</Text>
                  </View>
                  <View style={styles.messageIdentity}>
                    <Text style={styles.messageSender} numberOfLines={1}>
                      {senderNameOf(message)}
                    </Text>
                    <Text style={styles.messageAddress} numberOfLines={1}>
                      {senderAddressOf(message)}
                    </Text>
                  </View>
                  <Text style={styles.messageDate}>{formatMailDate(messageDateOf(message))}</Text>
                </View>

                <View style={styles.messageMeta}>
                  <TouchableOpacity
                    onPress={() =>
                      setExpandedRecipients((current) => ({
                        ...current,
                        [messageKey]: !expanded,
                      }))
                    }
                    accessibilityRole="button"
                    accessibilityLabel={expanded ? 'Hide recipients' : 'Show recipients'}
                  >
                    <Text style={styles.recipients} numberOfLines={expanded ? undefined : 1}>
                      {expanded
                        ? `To: ${recipients.join(', ') || 'Undisclosed recipients'}`
                        : `to ${to[0] ?? 'me'}${recipients.length > 1 ? ` +${recipients.length - 1}` : ''}`}
                    </Text>
                  </TouchableOpacity>

                  <View style={[styles.authBadge, { borderColor: badgeColor }]}>
                    {badge.state === 'failed' ? (
                      <ShieldAlert size={11} color={badgeColor} />
                    ) : (
                      <ShieldCheck size={11} color={badgeColor} />
                    )}
                    <Text style={[styles.authText, { color: badgeColor }]}>{badge.label}</Text>
                  </View>
                </View>

                <Text style={styles.fullDate}>{formatFullDate(messageDateOf(message))}</Text>

                <HtmlMessageView
                  html={message.htmlBody}
                  text={message.body}
                  allowRemoteImages={allowRemoteImages}
                  onBlockedImagesChange={(count) => noteBlocked(messageKey, count)}
                />

                {message.attachments && message.attachments.length > 0 ? (
                  <View style={styles.attachmentList}>
                    {message.attachments.map((attachment, index) => (
                      <View key={`${attachment.filename}-${index}`} style={styles.attachmentPill}>
                        <View style={styles.attachmentInfo}>
                          <Text style={styles.attachmentName} numberOfLines={1}>
                            {attachment.filename}
                          </Text>
                          <Text style={styles.attachmentSize}>{formatBytes(attachmentSizeOf(attachment))}</Text>
                        </View>
                        <TouchableOpacity
                          style={styles.attachmentAction}
                          onPress={() => {
                            void openAttachment(attachment);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={`Open ${attachment.filename}`}
                        >
                          <Text style={styles.attachmentActionText}>VIEW</Text>
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </ScrollView>

      <View style={styles.actionBar}>
        <View style={styles.replyRow}>
          <TouchableOpacity
            style={styles.replyButton}
            onPress={() => composeFromThread('reply')}
            accessibilityRole="button"
            accessibilityLabel="Reply"
          >
            <Text style={styles.replyLabel}>Reply</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.replyButton}
            onPress={() => composeFromThread('replyAll')}
            accessibilityRole="button"
            accessibilityLabel="Reply all"
          >
            <Text style={styles.replyLabel}>Reply All</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.replyButton}
            onPress={() => composeFromThread('forward')}
            accessibilityRole="button"
            accessibilityLabel="Forward"
          >
            <Text style={styles.replyLabel}>Forward</Text>
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickRow}>
          {QUICK_REPLIES.map((reply) => (
            <TouchableOpacity
              key={reply}
              style={[styles.quickPill, replyingTo === reply && styles.quickPillBusy]}
              onPress={() => {
                void quickReply(reply);
              }}
              disabled={replyingTo !== null}
              accessibilityRole="button"
              accessibilityLabel={`Send quick reply: ${reply}`}
            >
              {replyingTo === reply ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={styles.quickLabel}>{reply}</Text>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <Modal visible={snoozeOpen} transparent animationType="slide" onRequestClose={() => setSnoozeOpen(false)}>
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setSnoozeOpen(false)}
            accessibilityLabel="Dismiss snooze options"
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Clock size={18} color={colors.warning} />
              <Text style={styles.sheetTitle}>Snooze thread</Text>
            </View>
            {presets.map((preset) => (
              <TouchableOpacity
                key={preset.id}
                style={styles.presetRow}
                onPress={() => {
                  void confirmSnooze(preset);
                }}
                disabled={snoozing}
                accessibilityRole="button"
                accessibilityLabel={`Snooze until ${preset.label}`}
              >
                <Text style={styles.presetLabel}>{preset.label}</Text>
                <Text style={styles.presetTime}>{formatScheduledAt(preset.iso)}</Text>
              </TouchableOpacity>
            ))}
            {snoozing ? <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.sm }} /> : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  centeredTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  centeredText: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
  },
  secondaryButton: {
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryButtonText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.quad,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  headerLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  headerSpacer: {
    flex: 1,
  },
  headerIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
  },
  scroll: {
    padding: spacing.base,
    paddingBottom: spacing.huge,
    gap: spacing.md,
  },
  subject: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.tight,
    lineHeight: typography.lineHeights.lg,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  participantChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    maxWidth: 190,
  },
  chipAvatar: {
    width: 18,
    height: 18,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipInitials: {
    color: colors.textInverse,
    fontSize: 8,
    fontWeight: typography.fontWeights.heavy,
  },
  chipLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    flexShrink: 1,
  },
  riskChip: {
    backgroundColor: colors.background,
  },
  riskLabel: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  trackerBanner: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.success,
    backgroundColor: colors.successSubtle,
    padding: spacing.md,
    gap: spacing.xs,
  },
  trackerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  trackerTitle: {
    color: colors.success,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  trackerBody: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
  },
  trackerToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  trackerToggleLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  noMessages: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  messageCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    padding: spacing.md,
    gap: spacing.sm,
  },
  messageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  messageAvatar: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messageInitials: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
  },
  messageIdentity: {
    flex: 1,
    minWidth: 0,
  },
  messageSender: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  messageAddress: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  messageDate: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  messageMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  recipients: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    flex: 1,
  },
  authBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  authText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  fullDate: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  attachmentList: {
    gap: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: spacing.sm,
  },
  attachmentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  attachmentInfo: {
    flex: 1,
    minWidth: 0,
  },
  attachmentName: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  attachmentSize: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  attachmentAction: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.full,
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  attachmentActionText: {
    color: colors.accent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  actionBar: {
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.sm,
    paddingBottom: spacing.base,
    gap: spacing.sm,
  },
  replyRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  replyButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  replyLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  quickRow: {
    gap: spacing.sm,
  },
  quickPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
    minWidth: 96,
    alignItems: 'center',
  },
  quickPillBusy: {
    opacity: 0.6,
  },
  quickLabel: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  sheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  sheetBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    backgroundColor: colors.modalBackground,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  presetLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  presetTime: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
});

