import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Clock, Sparkles, XCircle } from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import {
  Account,
  AiAssistRequest,
  DraftSaveInput,
  SendEmailInput,
  Thread,
} from '../types';
import { apiClient } from '../lib/api-client';
import {

  errorMessage,
  formatBytes,
  formatScheduledAt,
  isValidEmail,

  parseIsoOrNull,
  quoteMessage,
  recipientListOf,
  ccListOf,
  rn,
  senderAddressOf,
  subjectWithPrefix,
  threadMessages,
} from '../lib/mail-utils';

export interface ComposeParams {
  threadId?: string;
  inReplyTo?: string;
  subject?: string;
  to?: string[];
  cc?: string[];
  body?: string;
  references?: string[];
  mode?: 'reply' | 'replyAll' | 'forward';
}

export interface ComposeScreenProps {
  navigation: { goBack: () => void };
  route?: { params?: ComposeParams };
}

interface StageAttachment {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
}

interface PickedAsset {
  name: string;
  size?: number;
  mimeType?: string;
  uri: string;
}

interface DocumentPickerModule {
  getDocumentAsync: (options: {
    multiple?: boolean;
    copyToCacheDirectory?: boolean;
    type?: string | string[];
  }) => Promise<{ canceled: boolean; assets?: PickedAsset[] }>;
}

type WireAction = 'reply_suggestions' | 'summary' | 'rewrite';

interface WireAssistResult {
  suggestions?: string[];
  summary?: string;
  rewritten?: string;
  keyPoints?: string[];
  actionItems?: string[];
  result?: string;
}

interface AddressFieldProps {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  autoFocus?: boolean;
}

function uniqueAddresses(values: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    next.push(value.trim());
  }
  return next;
}

function AddressField({ label, values, onChange, placeholder, autoFocus }: AddressFieldProps): React.ReactNode {
  const [input, setInput] = useState('');

  const commit = (raw: string, keepRemainder: boolean): void => {
    const parts = raw.split(/[,;\s]+/).filter(Boolean);
    const complete = parts.filter(isValidEmail);
    if (complete.length > 0) onChange(uniqueAddresses([...values, ...complete]));
    if (keepRemainder) {
      const remainder = parts.filter((part) => !isValidEmail(part)).join(' ');
      setInput(remainder);
    } else {
      setInput('');
    }
  };

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.fieldBody}>
        {values.length > 0 ? (
          <View style={styles.chipWrap}>
            {values.map((value) => (
              <View key={value} style={styles.recipientChip}>
                <Text style={styles.recipientChipText} numberOfLines={1}>
                  {value}
                </Text>
                <TouchableOpacity
                  onPress={() => onChange(values.filter((candidate) => candidate !== value))}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${value}`}
                >
                  <Text style={styles.chipRemove}>x</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}
        <TextInput
          value={input}
          onChangeText={(text: string) => {
            setInput(text);
            if (/[,;\s]$/.test(text)) commit(text, true);
          }}
          onBlur={() => commit(input, false)}
          onSubmitEditing={() => commit(input, false)}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          style={styles.fieldInput}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          accessibilityLabel={label}
        />
      </View>
    </View>
  );
}

function loadDocumentPicker(): DocumentPickerModule | null {
  try {
    const loaded = eval('require')('expo-document-picker') as
      | (Partial<DocumentPickerModule> & { default?: Partial<DocumentPickerModule> })
      | undefined;
    const candidate = (loaded?.default ?? loaded) as DocumentPickerModule | undefined;
    return candidate && typeof candidate.getDocumentAsync === 'function' ? candidate : null;
  } catch {
    return null;
  }
}

export function ComposeScreen({ navigation, route }: ComposeScreenProps): React.ReactNode {
  const params = route?.params ?? {};
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountId, setAccountId] = useState<string>('');
  const [to, setTo] = useState<string[]>(params.to ?? []);
  const [cc, setCc] = useState<string[]>(params.cc ?? []);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCcBcc, setShowCcBcc] = useState<boolean>((params.cc?.length ?? 0) > 0);
  const [subject, setSubject] = useState<string>(params.subject ?? '');
  const [body, setBody] = useState<string>(params.body ?? '');
  const [bodyHeight, setBodyHeight] = useState(150);
  const [staged, setStaged] = useState<StageAttachment[]>([]);
  const [scheduledAt, setScheduledAt] = useState<string | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [customSchedule, setCustomSchedule] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState<WireAction | null>(null);
  const [aiResult, setAiResult] = useState<WireAssistResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const flight = useRef(new rn.Animated.Value(0)).current;
  const hydratedThread = useRef<string | null>(null);

  const activeAccount = useMemo(
    () => accounts.find((account) => account.accountId === accountId) ?? accounts[0] ?? null,
    [accounts, accountId],
  );

  useEffect(() => {
    let cancelled = false;
    apiClient
      .getAccounts()
      .then((rows) => {
        if (cancelled) return;
        setAccounts(rows);
        setAccountId((current) => current || rows[0]?.accountId || '');
      })
      .catch((cause) => {
        if (!cancelled) Alert.alert('Accounts unavailable', errorMessage(cause));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const threadId = params.threadId;
    if (!threadId || hydratedThread.current === threadId) return;
    if (to.length > 0 && body.trim().length > 0) {
      hydratedThread.current = threadId;
      return;
    }
    let cancelled = false;
    apiClient
      .getThread(threadId)
      .then((result) => {
        if (cancelled) return;
        const messages = result.messages && result.messages.length > 0
          ? result.messages
          : threadMessages(result.thread);
        const last = messages[messages.length - 1];
        hydratedThread.current = threadId;
        if (!last) return;
        if (to.length === 0 && params.mode !== 'forward') {
          const sender = senderAddressOf(last);
          setTo(sender ? [sender] : []);
        }
        if (!subject) {
          setSubject(subjectWithPrefix(result.thread.subject || params.subject || '', params.mode === 'forward' ? 'Fwd' : 'Re'));
        }
        if (!body) {
          setBody(params.mode === 'forward' ? quoteMessage(last) : `\n\n${quoteMessage(last)}`);
        }
        if (params.mode === 'replyAll') {
          const self = accounts.map((account) => account.email.toLowerCase());
          const extras = [...recipientListOf(last), ...ccListOf(last)].filter(
            (address) =>
              address &&
              !self.includes(address.toLowerCase()) &&
              address.toLowerCase() !== senderAddressOf(last).toLowerCase(),
          );
          setCc((current) => uniqueAddresses([...current, ...extras]));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [params.threadId, params.mode, params.subject, to.length, body, subject, accounts]);

  const flightStyle = {
    opacity: flight.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 1, 0] }),
    transform: [
      { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [0, 150] }) },
      { translateY: flight.interpolate({ inputRange: [0, 1], outputRange: [0, -230] }) },
      { rotate: '-20deg' },
    ],
  };

  const launchFlight = (): void => {
    flight.setValue(0);
    rn.Animated.timing(flight, {
      toValue: 1,
      duration: 460,
      easing: rn.Easing.out(rn.Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const stageAttachments = async (): Promise<void> => {
    const picker = loadDocumentPicker();
    if (!picker) {
      Alert.alert('Attachment picker unavailable', 'Install expo-document-picker to attach files from this device.');
      return;
    }
    try {
      const result = await picker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
      if (result.canceled) return;
      const assets = result.assets ?? [];
      setStaged((current) => [
        ...current,
        ...assets.map((asset, index) => ({
          id: `${Date.now()}-${index}-${asset.name}`,
          filename: asset.name,
          contentType: asset.mimeType ?? 'application/octet-stream',
          sizeBytes: typeof asset.size === 'number' ? asset.size : 0,
        })),
      ]);
    } catch (cause) {
      Alert.alert('Attachment failed', errorMessage(cause));
    }
  };

  const draftPayload = (): DraftSaveInput & {
    attachments: Array<{ filename: string; contentType: string; sizeBytes: number }>;
    references: string[];
  } => ({
    accountId: activeAccount?.accountId ?? '',
    from: activeAccount?.email ?? '',
    to,
    cc,
    bcc,
    subject,
    body,
    inReplyTo: params.inReplyTo ?? null,
    threadId: params.threadId ?? null,
    attachments: staged.map((item) => ({
      filename: item.filename,
      contentType: item.contentType,
      sizeBytes: item.sizeBytes,
    })),
    references: params.references ?? [],
  });

  const saveDraftAndClose = async (): Promise<void> => {
    if (savingDraft) return;
    const empty = !subject.trim() && !body.trim() && to.length === 0 && staged.length === 0;
    if (empty) {
      navigation.goBack();
      return;
    }
    if (!activeAccount) {
      Alert.alert('Draft not saved', 'No connected account is available. Your message stays open.');
      return;
    }
    setSavingDraft(true);
    let saved = false;
    try {
      const previousDraftId = draftId;
      const draft = await apiClient.saveDraft(draftPayload());
      setDraftId(draft.draftId);
      saved = true;
      if (previousDraftId && previousDraftId !== draft.draftId) {
        try {
          await apiClient.deleteDraft(previousDraftId);
        } catch {
          undefined;
        }
      }
    } catch (cause) {
      Alert.alert('Draft not saved', errorMessage(cause));
    } finally {
      setSavingDraft(false);
      if (saved) navigation.goBack();
    }
  };

  const send = async (): Promise<void> => {
    if (sending) return;
    if (to.length === 0) {
      Alert.alert('Recipient required', 'Add at least one recipient before sending.');
      return;
    }
    if (!activeAccount) {
      Alert.alert('Account required', 'Connect an account before sending.');
      return;
    }
    setSending(true);
    launchFlight();
    try {
      const payload = {
        accountId: activeAccount.accountId,
        from: activeAccount.email,
        to,
        cc,
        bcc,
        subject,
        body,
        inReplyTo: params.inReplyTo ?? null,
        threadId: params.threadId ?? null,
        scheduledAt,
        references: params.references ?? [],
        attachments: staged.map((item) => ({
          filename: item.filename,
          contentType: item.contentType,
          sizeBytes: item.sizeBytes,
        })),
      };
      await apiClient.sendEmail(payload as SendEmailInput);
      if (scheduledAt) {
        Alert.alert('Scheduled', `This message will send ${formatScheduledAt(scheduledAt)}.`);
      }
      navigation.goBack();
    } catch (cause) {
      Alert.alert('Send failed', errorMessage(cause));
    } finally {
      setSending(false);
    }
  };

  const assist = async (action: WireAction, extra: Record<string, unknown> = {}): Promise<void> => {
    if (aiBusy) return;
    setAiBusy(action);
    setAiError(null);
    setAiResult(null);
    try {
      const request = {
        threadId: params.threadId ?? '',
        subject,
        body,
        ...extra,
        action,
      } as unknown as AiAssistRequest;
      const response = (await apiClient.aiAssist(request)) as unknown as WireAssistResult;
      setAiResult(response);
    } catch (cause) {
      setAiError(errorMessage(cause));
    } finally {
      setAiBusy(null);
    }
  };

  const insertText = (value: string): void => {
    setBody((current) => (current.trim() ? `${current}\n\n${value}` : value));
    setAiOpen(false);
  };

  const tomorrowMorning = (): string => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
    return date.toISOString();
  };

  const inOneHour = (): string => new Date(Date.now() + 60 * 60 * 1000).toISOString();

  const applyCustomSchedule = (): void => {
    const iso = parseIsoOrNull(customSchedule);
    if (!iso) {
      Alert.alert('Invalid date', 'Enter an ISO date such as 2026-11-30T09:00.');
      return;
    }
    setScheduledAt(iso);
    setScheduleOpen(false);
  };

  const aiResults: string[] = aiResult
    ? aiResult.suggestions && aiResult.suggestions.length > 0
      ? aiResult.suggestions
      : aiResult.rewritten
        ? [aiResult.rewritten]
        : aiResult.summary
          ? [aiResult.summary]
          : aiResult.result
            ? [aiResult.result]
            : []
    : [];

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.cancel}
          onPress={() => {
            void saveDraftAndClose();
          }}
          disabled={savingDraft || sending}
          accessibilityRole="button"
          accessibilityLabel="Cancel and save draft"
        >
          {savingDraft ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Text style={styles.cancelLabel}>Cancel</Text>
          )}
        </TouchableOpacity>

        <View style={styles.headerSpacer} />

        <TouchableOpacity
          style={styles.scheduleButton}
          onPress={() => setScheduleOpen(true)}
          disabled={sending}
          accessibilityRole="button"
          accessibilityLabel="Schedule send"
        >
          <Clock size={14} color={scheduledAt ? colors.warning : colors.textSecondary} />
          <Text style={[styles.scheduleLabel, scheduledAt && { color: colors.warning }]}>
            {scheduledAt ? formatScheduledAt(scheduledAt) : 'Schedule'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.sendPill, sending && styles.sendPillBusy]}
          onPress={() => {
            void send();
          }}
          disabled={sending || to.length === 0}
          accessibilityRole="button"
          accessibilityLabel={scheduledAt ? 'Schedule message' : 'Send message'}
          accessibilityState={{ disabled: sending || to.length === 0, busy: sending }}
        >
          {sending ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <Text style={styles.sendLabel}>{scheduledAt ? 'SCHEDULE' : 'SEND'}</Text>
          )}
        </TouchableOpacity>

        <rn.Animated.View pointerEvents="none" style={[styles.flight, flightStyle]} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.sectionLabel}>FROM</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accountRow}>
          {accounts.length === 0 ? (
            <Text style={styles.noAccounts}>No connected accounts.</Text>
          ) : (
            accounts.map((account) => {
              const active = account.accountId === (activeAccount?.accountId ?? '');
              return (
                <TouchableOpacity
                  key={account.accountId}
                  style={[styles.accountChip, active && styles.accountChipActive]}
                  onPress={() => setAccountId(account.accountId)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Send from ${account.email}`}
                >
                  <Text style={[styles.accountChipText, active && styles.accountChipTextActive]} numberOfLines={1}>
                    {account.email}
                  </Text>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>

        <AddressField label="TO" values={to} onChange={setTo} placeholder="recipient@example.com" autoFocus={to.length === 0} />

        <TouchableOpacity
          style={styles.ccToggle}
          onPress={() => setShowCcBcc((current) => !current)}
          accessibilityRole="button"
          accessibilityLabel={showCcBcc ? 'Hide Cc and Bcc' : 'Show Cc and Bcc'}
        >
          <Text style={styles.ccToggleText}>{showCcBcc ? 'Hide Cc/Bcc' : 'Cc/Bcc'}</Text>
        </TouchableOpacity>

        {showCcBcc ? (
          <View style={styles.ccBlock}>
            <AddressField label="CC" values={cc} onChange={setCc} placeholder="cc@example.com" />
            <AddressField label="BCC" values={bcc} onChange={setBcc} placeholder="bcc@example.com" />
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>SUBJECT</Text>
          <View style={styles.fieldBody}>
            <TextInput
              value={subject}
              onChangeText={setSubject}
              placeholder="Subject"
              placeholderTextColor={colors.muted}
              style={styles.subjectInput}
              accessibilityLabel="Subject"
            />
          </View>
        </View>

        <View style={styles.bodyBox}>
          <TextInput
            value={body}
            onChangeText={setBody}
            placeholder="Write your message"
            placeholderTextColor={colors.muted}
            style={[styles.bodyInput, { height: bodyHeight }]}
            multiline
            textAlignVertical="top"
            onContentSizeChange={(event: any) => {
              const next = Math.max(150, Math.min(380, event.nativeEvent.contentSize.height + 24));
              setBodyHeight(next);
            }}
            accessibilityLabel="Message body"
          />
        </View>

        {staged.length > 0 ? (
          <View style={styles.stagedList}>
            {staged.map((attachment) => (
              <View key={attachment.id} style={styles.stagedPill}>
                <View style={styles.stagedInfo}>
                  <Text style={styles.stagedName} numberOfLines={1}>
                    {attachment.filename}
                  </Text>
                  <Text style={styles.stagedSize}>{formatBytes(attachment.sizeBytes)}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setStaged((current) => current.filter((item) => item.id !== attachment.id))}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${attachment.filename}`}
                >
                  <Text style={styles.stagedRemove}>x</Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.toolRow}>
          <TouchableOpacity
            style={styles.toolButton}
            onPress={() => {
              void stageAttachments();
            }}
            accessibilityRole="button"
            accessibilityLabel="Attach files"
          >
            <Text style={styles.toolLabel}>ATTACH FILE</Text>
          </TouchableOpacity>
          {scheduledAt ? (
            <TouchableOpacity
              style={styles.toolButton}
              onPress={() => setScheduledAt(null)}
              accessibilityRole="button"
              accessibilityLabel="Clear scheduled send"
            >
              <Text style={[styles.toolLabel, { color: colors.warning }]}>CLEAR SCHEDULE</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.quantyBar}>
          <View style={styles.quantyHeader}>
            <Sparkles size={16} color={colors.secondaryAccent} />
            <Text style={styles.quantyTitle}>Quanty AI Assistant</Text>
          </View>
          <View style={styles.quantyActions}>
            <TouchableOpacity
              style={styles.quantyButton}
              onPress={() => {
                setAiOpen(true);
                void assist(params.threadId ? 'reply_suggestions' : 'rewrite', {
                  prompt: body.trim() || subject,
                  style: 'friendly',
                });
              }}
              disabled={aiBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Draft with AI"
            >
              <Text style={styles.quantyButtonText}>Draft with AI</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quantyButton}
              onPress={() => {
                setAiOpen(true);
                void assist('rewrite', { prompt: body, style: 'concise' });
              }}
              disabled={aiBusy !== null || body.trim().length === 0}
              accessibilityRole="button"
              accessibilityLabel="Improve writing"
            >
              <Text style={styles.quantyButtonText}>Improve writing</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.quantyButton}
              onPress={() => {
                setAiOpen(true);
                void assist('summary', { body: body || subject });
              }}
              disabled={aiBusy !== null}
              accessibilityRole="button"
              accessibilityLabel="Summarize reply"
            >
              <Text style={styles.quantyButtonText}>Summarize reply</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      <Modal visible={scheduleOpen} transparent animationType="slide" onRequestClose={() => setScheduleOpen(false)}>
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setScheduleOpen(false)}
            accessibilityLabel="Dismiss schedule options"
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Clock size={18} color={colors.warning} />
              <Text style={styles.sheetTitle}>Schedule send</Text>
            </View>

            <TouchableOpacity
              style={styles.presetRow}
              onPress={() => {
                setScheduledAt(inOneHour());
                setScheduleOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Schedule in one hour"
            >
              <Text style={styles.presetLabel}>In 1 hour</Text>
              <Text style={styles.presetTime}>{formatScheduledAt(inOneHour())}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.presetRow}
              onPress={() => {
                setScheduledAt(tomorrowMorning());
                setScheduleOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Schedule tomorrow at nine AM"
            >
              <Text style={styles.presetLabel}>Tomorrow morning (9 AM)</Text>
              <Text style={styles.presetTime}>{formatScheduledAt(tomorrowMorning())}</Text>
            </TouchableOpacity>

            <Text style={styles.customLabel}>CUSTOM (ISO DATE)</Text>
            <TextInput
              value={customSchedule}
              onChangeText={setCustomSchedule}
              placeholder="2026-11-30T09:00"
              placeholderTextColor={colors.muted}
              style={styles.customInput}
              autoCapitalize="none"
              accessibilityLabel="Custom schedule date"
            />
            <TouchableOpacity
              style={styles.customApply}
              onPress={applyCustomSchedule}
              accessibilityRole="button"
              accessibilityLabel="Apply custom schedule"
            >
              <Text style={styles.customApplyText}>SET CUSTOM TIME</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={aiOpen} transparent animationType="slide" onRequestClose={() => setAiOpen(false)}>
        <View style={styles.sheetOverlay}>
          <TouchableOpacity
            style={styles.sheetBackdrop}
            activeOpacity={1}
            onPress={() => setAiOpen(false)}
            accessibilityLabel="Dismiss AI assistant"
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Sparkles size={18} color={colors.secondaryAccent} />
              <Text style={styles.sheetTitle}>Quanty AI</Text>
            </View>

            {aiBusy ? (
              <View style={styles.aiBusyRow}>
                <ActivityIndicator color={colors.secondaryAccent} />
                <Text style={styles.aiBusyText}>Thinking</Text>
              </View>
            ) : null}

            {aiError ? (
              <View style={styles.aiErrorRow}>
                <XCircle size={15} color={colors.danger} />
                <Text style={styles.aiErrorText}>{aiError}</Text>
              </View>
            ) : null}

            {aiResult && aiResult.keyPoints && aiResult.keyPoints.length > 0 ? (
              <View style={styles.aiKeyPoints}>
                {aiResult.keyPoints.map((point, index) => (
                  <Text key={`${index}-${point.slice(0, 10)}`} style={styles.aiKeyPoint}>
                    - {point}
                  </Text>
                ))}
              </View>
            ) : null}

            {aiResults.map((value, index) => (
              <TouchableOpacity
                key={`${index}-${value.slice(0, 12)}`}
                style={styles.aiSuggestion}
                onPress={() => insertText(value)}
                accessibilityRole="button"
                accessibilityLabel="Insert AI suggestion"
              >
                <Text style={styles.aiSuggestionText}>{value}</Text>
                <Text style={styles.aiInsert}>INSERT</Text>
              </TouchableOpacity>
            ))}

            {!aiBusy && !aiError && aiResults.length === 0 ? (
              <Text style={styles.aiEmpty}>No suggestion returned. Try again with more message context.</Text>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.base,
    paddingTop: spacing.quad,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  headerSpacer: {
    flex: 1,
  },
  cancel: {
    paddingVertical: spacing.xs,
    paddingRight: spacing.sm,
    minWidth: 56,
  },
  cancelLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  scheduleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 160,
  },
  scheduleLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
  },
  sendPill: {
    minWidth: 82,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  sendPillBusy: {
    opacity: 0.7,
  },
  sendLabel: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wider,
  },
  flight: {
    position: 'absolute',
    right: spacing.lg,
    top: spacing.quad,
    width: 14,
    height: 3,
    borderRadius: 2,
    backgroundColor: colors.accent,
  },
  scroll: {
    padding: spacing.base,
    paddingBottom: spacing.huge,
    gap: spacing.md,
  },
  sectionLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wider,
  },
  accountRow: {
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  noAccounts: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
  },
  accountChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    maxWidth: 240,
  },
  accountChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  accountChipText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
  },
  accountChipTextActive: {
    color: colors.accent,
    fontWeight: typography.fontWeights.semibold,
  },
  field: {
    gap: spacing.xs,
  },
  fieldLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wider,
  },
  fieldBody: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: spacing.xs,
    gap: spacing.xs,
  },
  fieldInput: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    paddingVertical: spacing.xs,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  recipientChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    maxWidth: 240,
  },
  recipientChipText: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
    flexShrink: 1,
  },
  chipRemove: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  ccToggle: {
    alignSelf: 'flex-start',
  },
  ccToggleText: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  ccBlock: {
    gap: spacing.md,
  },
  subjectInput: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    paddingVertical: spacing.xs,
  },
  bodyBox: {
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  bodyInput: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    lineHeight: typography.lineHeights.base,
  },
  stagedList: {
    gap: spacing.xs,
  },
  stagedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElevated,
  },
  stagedInfo: {
    flex: 1,
    minWidth: 0,
  },
  stagedName: {
    color: colors.text,
    fontSize: typography.fontSizes.xs,
  },
  stagedSize: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
  },
  stagedRemove: {
    color: colors.danger,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  toolRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  toolButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toolLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wide,
  },
  quantyBar: {
    marginTop: spacing.sm,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.secondaryAccent,
    backgroundColor: colors.secondaryAccentSubtle,
    padding: spacing.md,
    gap: spacing.sm,
  },
  quantyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  quantyTitle: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  quantyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  quantyButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.secondaryAccent,
  },
  quantyButtonText: {
    color: colors.text,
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
    maxHeight: '78%',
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
  customLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.wider,
    marginTop: spacing.md,
  },
  customInput: {
    marginTop: spacing.xs,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  customApply: {
    marginTop: spacing.sm,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.accent,
  },
  customApplyText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  aiBusyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  aiBusyText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
  },
  aiErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  aiErrorText: {
    flex: 1,
    color: colors.danger,
    fontSize: typography.fontSizes.sm,
  },
  aiKeyPoints: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  aiKeyPoint: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
  },
  aiSuggestion: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  aiSuggestionText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
  },
  aiInsert: {
    color: colors.secondaryAccent,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.heavy,
    letterSpacing: typography.letterSpacing.wide,
  },
  aiEmpty: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    paddingVertical: spacing.md,
  },
});
