import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plus } from 'lucide-react-native';
import { makeStyles, useTheme } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';
import { BlockedSender, blockSender, errorText, listBlockedSenders, unblockSender } from '../../lib/api-settings';
import { isValidEmail } from '../../lib/mail-utils';
import { InlineState, SettingsRow, SettingsSection, SheetHeader } from './SettingsPrimitives';

export interface BlockedSendersModalProps {
  visible: boolean;
  onClose: () => void;
}

/** Accepts a full address or a domain written as "@example.com" / "example.com". */
function normalizeBlockTarget(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (isValidEmail(value)) return value;
  const domain = value.replace(/^@/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) ? `@${domain}` : null;
}

export function BlockedSendersModal({ visible, onClose }: BlockedSendersModalProps): React.ReactNode {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const [senders, setSenders] = useState<BlockedSender[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAddress, setBusyAddress] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setSenders(await listBlockedSenders());
    } catch (err) {
      setLoadError(errorText(err, 'Could not load blocked senders.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      setDraft('');
      setActionError(null);
      load();
    }
  }, [visible, load]);

  const add = async () => {
    const address = normalizeBlockTarget(draft);
    if (!address) {
      setActionError('Enter an email address or a domain such as @example.com.');
      return;
    }
    if (senders.some((s) => s.address.toLowerCase() === address)) {
      setActionError(`${address} is already blocked.`);
      return;
    }
    setAdding(true);
    setActionError(null);
    try {
      await blockSender(address);
      setSenders((prev) => [{ address, createdAt: new Date().toISOString() }, ...prev]);
      setDraft('');
    } catch (err) {
      setActionError(errorText(err, `Could not block ${address}.`));
    } finally {
      setAdding(false);
    }
  };

  const remove = async (address: string) => {
    setBusyAddress(address);
    setActionError(null);
    try {
      await unblockSender(address);
      setSenders((prev) => prev.filter((s) => s.address !== address));
    } catch (err) {
      setActionError(errorText(err, `Could not unblock ${address}.`));
    } finally {
      setBusyAddress(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
        <SheetHeader title="Blocked senders" onClose={onClose} actionLabel="Done" onAction={onClose} />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
          keyboardShouldPersistTaps="handled"
        >
          <SettingsSection footer="Mail from blocked senders goes straight to Spam and never notifies you.">
            <View style={styles.addRow}>
              <TextInput
                style={styles.input}
                value={draft}
                onChangeText={(text: string) => {
                  setDraft(text);
                  if (actionError) setActionError(null);
                }}
                placeholder="name@example.com or @example.com"
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                returnKeyType="done"
                onSubmitEditing={add}
                editable={!adding}
                accessibilityLabel="Address to block"
              />
              <TouchableOpacity
                style={[styles.addButton, (adding || !draft.trim()) && styles.disabled]}
                onPress={add}
                disabled={adding || !draft.trim()}
                accessibilityRole="button"
                accessibilityLabel="Block sender"
              >
                <Plus size={18} color={colors.textInverse} />
              </TouchableOpacity>
            </View>
          </SettingsSection>

          {actionError ? <InlineState error={actionError} /> : null}

          {loading || loadError ? (
            <InlineState loading={loading} error={loadError} onRetry={load} />
          ) : senders.length === 0 ? (
            <InlineState empty="You have not blocked anyone." />
          ) : (
            <SettingsSection title={`Blocked (${senders.length})`}>
              {senders.map((sender, index) => (
                <SettingsRow
                  key={sender.address}
                  label={sender.address}
                  subtitle={sender.createdAt ? `Blocked ${new Date(sender.createdAt).toLocaleDateString()}` : undefined}
                  isLast={index === senders.length - 1}
                  disabled={busyAddress === sender.address}
                  rightElement={
                    <TouchableOpacity
                      onPress={() => remove(sender.address)}
                      disabled={busyAddress === sender.address}
                      accessibilityRole="button"
                      accessibilityLabel={`Unblock ${sender.address}`}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Text style={styles.unblockText}>{busyAddress === sender.address ? 'Removing...' : 'Unblock'}</Text>
                    </TouchableOpacity>
                  }
                />
              ))}
            </SettingsSection>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  container: { flex: 1, backgroundColor: c.modalBackground },
  content: { padding: spacing.base },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md },
  input: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    fontSize: typography.fontSizes.base,
    color: c.text,
    backgroundColor: c.background,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.5 },
  unblockText: { color: c.accent, fontSize: typography.fontSizes.sm, fontWeight: typography.fontWeights.semibold },
}));
