import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { X } from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { radii, spacing, typography } from '../../theme/spacing';
import { Account } from '../../types';
import { apiClient, UserProfile } from '../../lib/api-client';
import { errorMessage } from '../../lib/mail-utils';

export const FEEDBACK_RECIPIENT = 'feedback@quantmail.in';
export const APP_VERSION_LABEL = '0.1.0';

export interface FeedbackSheetModalProps {
  visible: boolean;
  accounts: Account[];
  activeAccount: Account | null;
  userProfile: UserProfile | null;
  onClose: () => void;
}

export function FeedbackSheetModal({
  visible,
  accounts,
  activeAccount,
  userProfile,
  onClose,
}: FeedbackSheetModalProps): React.ReactNode {
  const insets = useSafeAreaInsets();
  const [subject, setSubject] = useState('QuantMail Mobile Feedback');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState(false);

  const senderAccount = activeAccount || accounts[0] || null;
  const senderEmail = senderAccount?.email || userProfile?.email || '';
  const senderLabel = senderAccount?.displayName || userProfile?.displayName || senderEmail || 'QuantMail User';

  useEffect(() => {
    if (visible) {
      setSubject('QuantMail Mobile Feedback');
      setBody('');
      setSendError(null);
      setSentSuccess(false);
    }
  }, [visible]);

  const handleSend = async () => {
    if (!body.trim()) {
      setSendError('Please enter your feedback before sending.');
      return;
    }
    if (!senderAccount || !senderEmail) {
      setSendError('Connect an account first to send feedback email.');
      return;
    }

    setSending(true);
    setSendError(null);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    const diagnosticsBlock = [
      '',
      '---',
      'System Information:',
      `App Version: ${APP_VERSION_LABEL}`,
      `Platform: ${Platform.OS}`,
      `Account: ${senderEmail}`,
    ].join('\n');

    try {
      await apiClient.sendEmail({
        accountId: senderAccount.accountId,
        from: senderEmail,
        to: [FEEDBACK_RECIPIENT],
        subject: subject.trim() || 'QuantMail Mobile Feedback',
        body: `${body.trim()}${diagnosticsBlock}`,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSentSuccess(true);
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const msg = errorMessage(err);
      setSendError(msg);
      Alert.alert('Unable to Send Feedback', msg);
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Top Sheet Bar matching Notion Mail Feedback composer */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.closeButton}
            onPress={onClose}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="Close feedback sheet"
          >
            <X size={20} color={colors.text} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.sendPill,
              (!body.trim() || sending || sentSuccess) && styles.sendPillDisabled,
            ]}
            onPress={handleSend}
            disabled={!body.trim() || sending || sentSuccess}
            activeOpacity={0.8}
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors.text} />
            ) : (
              <Text style={styles.sendPillText}>{sentSuccess ? 'Sent' : 'Send'}</Text>
            )}
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
        >
          {/* Mail-style Metadata Rows */}
          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>From</Text>
            <Text style={styles.metaValue} numberOfLines={1}>
              {senderEmail ? `${senderLabel} (${senderEmail})` : 'No connected sender'}
            </Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>To</Text>
            <Text style={styles.metaRecipient}>{FEEDBACK_RECIPIENT}</Text>
          </View>

          <View style={styles.metaRow}>
            <Text style={styles.metaLabel}>Subject</Text>
            <TextInput
              style={styles.subjectInput}
              value={subject}
              onChangeText={setSubject}
              placeholder="QuantMail Mobile Feedback"
              placeholderTextColor={colors.muted}
              editable={!sending}
            />
          </View>

          {sendError ? (
            <View style={styles.errorBanner}>
              <Text style={styles.errorBannerText}>{sendError}</Text>
            </View>
          ) : null}

          {sentSuccess ? (
            <View style={styles.successBanner}>
              <Text style={styles.successBannerText}>
                Feedback sent to {FEEDBACK_RECIPIENT}.
              </Text>
            </View>
          ) : null}

          <View style={styles.bodyWrap}>
            <Text style={styles.bodyPrompt}>Please describe your feedback below:</Text>
            <TextInput
              style={styles.bodyInput}
              value={body}
              onChangeText={(text: string) => {
                setBody(text);
                if (sendError) setSendError(null);
              }}
              placeholder="Tell us what works well, bugs, or feature requests..."
              placeholderTextColor={colors.muted}
              multiline
              textAlignVertical="top"
              editable={!sending && !sentSuccess}
              autoFocus
            />
          </View>

          {/* System Information Block matching reference */}
          <View style={styles.sysInfoBox}>
            <Text style={styles.sysInfoTitle}>System Information:</Text>
            <Text style={styles.sysInfoLine}>App Version: {APP_VERSION_LABEL}</Text>
            <Text style={styles.sysInfoLine}>Platform: {Platform.OS}</Text>
            <Text style={styles.sysInfoLine}>
              Active Address: {senderEmail || 'Not configured'}
            </Text>
          </View>
        </ScrollView>
      </View>
    </Modal>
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
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPill: {
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPillDisabled: {
    opacity: 0.45,
  },
  sendPillText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.md,
  },
  metaLabel: {
    width: 56,
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    fontWeight: typography.fontWeights.medium,
  },
  metaValue: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
  },
  metaRecipient: {
    flex: 1,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
    fontWeight: typography.fontWeights.medium,
  },
  subjectInput: {
    flex: 1,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
    paddingVertical: 0,
  },
  errorBanner: {
    marginTop: spacing.md,
    backgroundColor: colors.dangerSubtle,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  errorBannerText: {
    color: colors.danger,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  successBanner: {
    marginTop: spacing.md,
    backgroundColor: colors.successSubtle,
    borderWidth: 1,
    borderColor: colors.success,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  successBannerText: {
    color: colors.success,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  bodyWrap: {
    marginTop: spacing.base,
    minHeight: 170,
  },
  bodyPrompt: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  bodyInput: {
    minHeight: 140,
    fontSize: typography.fontSizes.base,
    color: colors.text,
    lineHeight: typography.lineHeights.base,
    textAlignVertical: 'top',
  },
  sysInfoBox: {
    marginTop: spacing.xl,
    paddingTop: spacing.base,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    gap: spacing.xs,
  },
  sysInfoTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
    color: colors.textSecondary,
    marginBottom: spacing.xxs,
  },
  sysInfoLine: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
});
