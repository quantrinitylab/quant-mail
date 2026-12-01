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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Clock,
  Check as MailOpen,
  Mail,
  RefreshCw,
  Send as Reply,
  Users as ReplyAll,
  Mail as Forward,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, Message, Thread, ThreadPatch } from '../types';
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

interface MenuEntry {
  id: string;
  label: string;
  destructive?: boolean;
  onPress: () => void;
}

function previewOf(message: Message): string {
  const line = (message.body ?? '')
    .split('\n')
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  return line ?? '';
}

export function ThreadScreen({ navigation, route }: ThreadScreenProps): React.ReactNode {
  const insets = useSafeAreaInsets();
  const threadId = route.params.threadId;
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [blockedCounts, setBlockedCounts] = useState<Record<string, number>>({});
  const [expandedMessages, setExpandedMessages] = useState<Record<string, boolean>>({});
  const [expandedRecipients, setExpandedRecipients] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const presets: SnoozePreset[] = useMemo(() => snoozePresets(), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      apiClient.getThread(threadId),
      apiClient.getAccounts().catch((): Account[] => []),
    ])
      .then(([result, accountRows]) => {
        if (cancelled) return;
        const resolved =
          result.messages && result.messages.length > 0 ? result.messages : threadMessages(result.thread);
        setThread(result.thread);
        setMessages(resolved);
        setAccounts(accountRows);
        setExpandedMessages({});
      })
      .catch((cause: unknown) => {
        if (!cancelled) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [threadId, attempt]);

  const latestIndex = messages.length - 1;

  const blockedTotal = useMemo(
    () => Object.values(blockedCounts).reduce((sum, count) => sum + count, 0),
    [blockedCounts],
  );

  const hasHtml = messages.some((message) => Boolean(message.htmlBody));

  const labelChips = useMemo(() => {
    if (!thread) return [];
    const chips: Array<{ key: string; text: string; color: string }> = [
      { key: 'folder', text: thread.folder, color: colors.textSecondary },
    ];
    if (thread.category) {
      chips.push({
        key: 'category',
        text: thread.category,
        color: colors.categories[thread.category] ?? colors.accent,
      });
    }
    if (thread.flagged) {
      chips.push({ key: 'flag', text: 'STARRED', color: colors.warning });
    }
    if (thread.snoozedUntil) {
      chips.push({
        key: 'snooze',
        text: `SNOOZED ${formatScheduledAt(thread.snoozedUntil).toUpperCase()}`,
        color: colors.warning,
      });
    }
    return chips;
  }, [thread]);

  const noteBlocked = (messageId: string, count: number) => {
    setBlockedCounts((current) => (current[messageId] === count ? current : { ...current, [messageId]: count }));
  };

  const isMessageExpanded = (key: string, index: number): boolean =>
    expandedMessages[key] ?? index === latestIndex;

  const toggleMessage = (key: string, index: number) => {
    setExpandedMessages((current) => ({
      ...current,
      [key]: !(current[key] ?? index === latestIndex),
    }));
  };

  const toggleRecipients = (key: string) => {
    setExpandedRecipients((current) => ({ ...current, [key]: !current[key] }));
  };

  const applyThreadPatch = async (patch: ThreadPatch, busyKey: string, leaveThread: boolean): Promise<void> => {
    if (!thread || busyAction !== null) return;
    setBusyAction(busyKey);
    try {
      const updated = await apiClient.updateThread(thread.threadId, patch);
      if (leaveThread) {
        navigation.goBack();
        return;
      }
      setThread((current) => (current ? { ...current, ...updated } : updated));
    } catch (cause) {
      Alert.alert('Action failed', errorMessage(cause));
    } finally {
      setBusyAction(null);
    }
  };

  const confirmSnooze = async (preset: SnoozePreset): Promise<void> => {
    if (!thread || busyAction !== null) return;
    setBusyAction('snooze');
    try {
      const updated = await apiClient.snoozeThread(thread.threadId, preset.iso);
      setThread((current) => (current ? { ...current, ...updated } : updated));
      setSnoozeOpen(false);
      Alert.alert('Snoozed', `This thread returns ${preset.label.toLowerCase()}.`);
    } catch (cause) {
      Alert.alert('Snooze failed', errorMessage(cause));
    } finally {
      setBusyAction(null);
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
      } catch {
        Alert.alert('Preview unavailable', 'The embedded attachment cannot be opened on this device.');
      }
      return;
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
      const cc = Array.from(new Set([...recipientListOf(last), ...ccListOf(last)])).filter(
        (address) =>
          address &&
          !self.includes(address.toLowerCase()) &&
          address.toLowerCase() !== sender.toLowerCase(),
      );
      navigation.navigate('Compose', { ...base, to: sender ? [sender] : [], cc });
      return;
    }
    navigation.navigate('Compose', { ...base, to: sender ? [sender] : [] });
  };

  const topBar = (
    <View style={[styles.topBar, { paddingTop: insets.top + spacing.xs }]}>
      <TouchableOpacity
        style={styles.topIcon}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Back"
      >
        <ArrowLeft size={22} color={colors.text} />
      </TouchableOpacity>
      <View style={styles.topSpacer} />
      {thread ? (
        <>
          <TouchableOpacity
            style={styles.topIcon}
            onPress={() => void applyThreadPatch({ folder: 'ARCHIVE' }, 'archive', true)}
            disabled={busyAction !== null}
            accessibilityRole="button"
            accessibilityLabel="Archive"
          >
            <Archive size={20} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.topIcon}
            onPress={() => void applyThreadPatch({ folder: 'TRASH' }, 'trash', true)}
            disabled={busyAction !== null}
            accessibilityRole="button"
            accessibilityLabel="Delete"
          >
            <Trash2 size={20} color={colors.danger} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.topIcon}
            onPress={() => void applyThreadPatch({ unread: !thread.unread }, 'read', false)}
            disabled={busyAction !== null}
            accessibilityRole="button"
            accessibilityLabel={thread.unread ? 'Mark as read' : 'Mark as unread'}
          >
            {thread.unread ? (
              <MailOpen size={20} color={colors.textSecondary} />
            ) : (
              <Mail size={20} color={colors.textSecondary} />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.topIcon}
            onPress={() => setMenuOpen(true)}
            disabled={busyAction !== null}
            accessibilityRole="button"
            accessibilityLabel="More actions"
          >
            <Text style={styles.moreText}>More</Text>
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );

  if (loading) {
    return (
      <View style={styles.screen}>
        {topBar}
        <View style={styles.centered}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.centeredText}>Opening thread</Text>
        </View>
      </View>
    );
  }

  if (error || !thread) {
    return (
      <View style={styles.screen}>
        {topBar}
        <View style={styles.centered}>
          <AlertTriangle size={30} color={colors.warning} />
          <Text style={styles.centeredTitle}>Thread unavailable</Text>
          <Text style={styles.centeredText}>{error ?? 'This thread could not be found.'}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => setAttempt((value) => value + 1)}
            accessibilityRole="button"
            accessibilityLabel="Retry loading thread"
          >
            <RefreshCw size={14} color={colors.textInverse} />
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const riskVisible = thread.phishingVerdict === 'PHISHING' || thread.phishingVerdict === 'SUSPICIOUS';
  const riskColor =
    thread.phishingVerdict === 'PHISHING' ? colors.security.phishing : colors.security.suspicious;
  const riskText = thread.phishingVerdict === 'PHISHING' ? 'Phishing risk' : 'Suspicious';

  const menuEntries: MenuEntry[] = [
    {
      id: 'snooze',
      label: 'Snooze',
      onPress: () => setSnoozeOpen(true),
    },
    {
      id: 'star',
      label: thread.flagged ? 'Remove star' : 'Star',
      onPress: () => void applyThreadPatch({ flagged: !thread.flagged }, 'flag', false),
    },
    {
      id: 'read',
      label: thread.unread ? 'Mark as read' : 'Mark as unread',
      onPress: () => void applyThreadPatch({ unread: !thread.unread }, 'read', false),
    },
    ...(thread.folder !== 'INBOX'
      ? [
          {
            id: 'inbox',
            label: 'Move to inbox',
            onPress: () => void applyThreadPatch({ folder: 'INBOX' }, 'inbox', true),
          },
        ]
      : []),
    ...(thread.folder !== 'SPAM'
      ? [
          {
            id: 'spam',
            label: 'Report spam',
            onPress: () => void applyThreadPatch({ folder: 'SPAM' }, 'spam', true),
          },
        ]
      : []),
    {
      id: 'trash',
      label: 'Move to trash',
      destructive: true,
      onPress: () => void applyThreadPatch({ folder: 'TRASH' }, 'trash', true),
    },
  ];

  const renderMessage = (message: Message, index: number) => {
    const key = message.id || message.messageId || `message-${index}`;
    const expanded = isMessageExpanded(key, index);
    const sender = senderNameOf(message);
    const address = senderAddressOf(message);
    const date = messageDateOf(message);
    const to = recipientListOf(message);
    const cc = ccListOf(message);
    const recipientTotal = to.length + cc.length;
    const recipientsOpen = expandedRecipients[key] === true;
    const badge = authBadgeOf(message);
    const badgeColor =
      badge.state === 'verified'
        ? colors.security.dkimValid
        : badge.state === 'failed'
          ? colors.security.phishing
          : colors.security.neutral;

    return (
      <View key={key} style={styles.messageItem}>
        <TouchableOpacity
          style={styles.messageRow}
          onPress={() => toggleMessage(key, index)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} message from ${sender}`}
        >
          <View style={[styles.avatar, { backgroundColor: avatarColor(address || sender) }]}>
            <Text style={styles.avatarText}>{initialsFor(sender)}</Text>
          </View>
          <View style={styles.identity}>
            <View style={styles.nameLine}>
              <Text style={styles.senderName} numberOfLines={1}>
                {sender}
              </Text>
              <Text style={styles.dateText}>{formatMailDate(date)}</Text>
            </View>
            {expanded ? (
              <Text style={styles.addressText} numberOfLines={1}>
                {address}
              </Text>
            ) : (
              <Text style={styles.previewText} numberOfLines={1}>
                {previewOf(message)}
              </Text>
            )}
          </View>
        </TouchableOpacity>

        {expanded ? (
          <View style={styles.expandedBody}>
            <TouchableOpacity
              onPress={() => toggleRecipients(key)}
              accessibilityRole="button"
              accessibilityLabel={recipientsOpen ? 'Hide recipients' : 'Show recipients'}
            >
              <Text style={styles.recipientsText} numberOfLines={recipientsOpen ? undefined : 1}>
                {recipientsOpen
                  ? [
                      `To: ${to.join(', ') || 'Undisclosed recipients'}`,
                      cc.length > 0 ? `Cc: ${cc.join(', ')}` : null,
                    ]
                      .filter(Boolean)
                      .join('\n')
                  : `to ${to[0] ?? 'undisclosed recipients'}${recipientTotal > 1 ? ` +${recipientTotal - 1}` : ''}`}
              </Text>
            </TouchableOpacity>

            <View style={styles.metaRow}>
              <Text style={styles.fullDate}>{formatFullDate(date)}</Text>
              <View style={[styles.badge, { borderColor: badgeColor }]}>
                {badge.state === 'failed' ? (
                  <ShieldAlert size={11} color={badgeColor} />
                ) : (
                  <ShieldCheck size={11} color={badgeColor} />
                )}
                <Text style={[styles.badgeText, { color: badgeColor }]}>{badge.label}</Text>
              </View>
            </View>

            <HtmlMessageView
              html={message.htmlBody}
              text={message.body}
              allowRemoteImages={allowRemoteImages}
              onBlockedImagesChange={(count) => noteBlocked(key, count)}
            />

            {message.attachments && message.attachments.length > 0 ? (
              <View style={styles.attachmentList}>
                {message.attachments.map((attachment, attachmentIndex) => (
                  <View key={`${attachment.filename}-${attachmentIndex}`} style={styles.attachmentPill}>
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
                      <Text style={styles.attachmentActionText}>OPEN</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      {topBar}

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.subject}>{thread.subject || '(no subject)'}</Text>

        {labelChips.length > 0 || riskVisible ? (
          <View style={styles.chipRow}>
            {labelChips.map((chip) => (
              <View key={chip.key} style={[styles.chip, { borderColor: chip.color }]}>
                <Text style={[styles.chipText, { color: chip.color }]} numberOfLines={1}>
                  {chip.text}
                </Text>
              </View>
            ))}
            {riskVisible ? (
              <View style={[styles.chip, { borderColor: riskColor }]}>
                <ShieldAlert size={11} color={riskColor} />
                <Text style={[styles.chipText, { color: riskColor }]}>{riskText}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {hasHtml && (blockedTotal > 0 || allowRemoteImages) ? (
          <View style={styles.imageRow}>
            <Text style={styles.imageText}>
              {allowRemoteImages
                ? 'Remote images are loaded'
                : `${blockedTotal} remote ${blockedTotal === 1 ? 'image' : 'images'} hidden`}
            </Text>
            <TouchableOpacity
              onPress={() => setAllowRemoteImages((value) => !value)}
              accessibilityRole="button"
              accessibilityLabel={allowRemoteImages ? 'Hide remote images' : 'Load remote images'}
            >
              <Text style={styles.imageButtonText}>{allowRemoteImages ? 'Hide' : 'Load images'}</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {messages.length === 0 ? (
          <Text style={styles.noMessages}>This thread has no message bodies.</Text>
        ) : (
          messages.map((message, index) => renderMessage(message, index))
        )}
      </ScrollView>

      <View style={[styles.actionBar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => composeFromThread('reply')}
          accessibilityRole="button"
          accessibilityLabel="Reply"
        >
          <Reply size={18} color={colors.text} />
          <Text style={styles.actionLabel}>Reply</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => composeFromThread('replyAll')}
          accessibilityRole="button"
          accessibilityLabel="Reply all"
        >
          <ReplyAll size={18} color={colors.text} />
          <Text style={styles.actionLabel}>Reply all</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.actionButton}
          onPress={() => composeFromThread('forward')}
          accessibilityRole="button"
          accessibilityLabel="Forward"
        >
          <Forward size={18} color={colors.text} />
          <Text style={styles.actionLabel}>Forward</Text>
        </TouchableOpacity>
      </View>

      <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setMenuOpen(false)}
            accessibilityLabel="Dismiss actions"
          />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.base }]}>
            <View style={styles.sheetHandle} />
            {menuEntries.map((entry) => (
              <TouchableOpacity
                key={entry.id}
                style={styles.sheetRow}
                onPress={() => {
                  setMenuOpen(false);
                  entry.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={entry.label}
              >
                <Text style={[styles.sheetRowText, entry.destructive && styles.sheetRowDanger]}>
                  {entry.label}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.sheetRow}
              onPress={() => setMenuOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Text style={styles.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={snoozeOpen} transparent animationType="slide" onRequestClose={() => setSnoozeOpen(false)}>
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setSnoozeOpen(false)}
            accessibilityLabel="Dismiss snooze options"
          />
          <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.base }]}>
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
                disabled={busyAction === 'snooze'}
                accessibilityRole="button"
                accessibilityLabel={`Snooze until ${preset.label}`}
              >
                <Text style={styles.presetLabel}>{preset.label}</Text>
                <Text style={styles.presetTime}>{formatScheduledAt(preset.iso)}</Text>
              </TouchableOpacity>
            ))}
            {busyAction === 'snooze' ? (
              <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.sm }} />
            ) : null}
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
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  retryText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xs,
    paddingBottom: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  topIcon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
  },
  topSpacer: {
    flex: 1,
  },
  moreText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  scroll: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.base,
    paddingBottom: spacing.huge,
    gap: spacing.md,
  },
  subject: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.tight,
    lineHeight: typography.lineHeights.lg,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs + 2,
    maxWidth: 240,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  chipText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
    letterSpacing: typography.letterSpacing.wide,
  },
  imageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderSubtle,
  },
  imageText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
  },
  imageButtonText: {
    color: colors.accent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  noMessages: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  messageItem: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    paddingVertical: spacing.sm,
  },
  messageRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
  },
  identity: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  senderName: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
  },
  dateText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  addressText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  previewText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
  },
  expandedBody: {
    marginTop: spacing.sm,
    marginLeft: 44,
    gap: spacing.sm,
  },
  recipientsText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    lineHeight: typography.lineHeights.xs,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  fullDate: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  attachmentList: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  attachmentPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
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
    flexDirection: 'row',
    gap: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.background,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.sm,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  actionLabel: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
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
  sheetRow: {
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  sheetRowText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  sheetRowDanger: {
    color: colors.danger,
  },
  sheetCancelText: {
    color: colors.muted,
    fontSize: typography.fontSizes.base,
    textAlign: 'center',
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
