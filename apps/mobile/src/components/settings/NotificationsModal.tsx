import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { Check, Plus, X } from 'lucide-react-native';
import { makeStyles, useTheme } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';
import {
  errorText,
  fetchPrefs,
  NotificationMode,
  NotificationPrefs,
  readCachedPrefs,
  registerPushDevice,
  savePrefs,
} from '../../lib/api-settings';
import { isValidEmail, rn } from '../../lib/mail-utils';
import { InlineState, ObsidianSwitch, SettingsRow, SettingsSection, SheetHeader } from './SettingsPrimitives';

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = { enabled: false, mode: 'all', senders: [] };

export type PushPermission = 'granted' | 'denied' | 'undetermined';

export interface PushRegistrationResult {
  permission: PushPermission;
  registered: boolean;
  error?: string;
}

export function normalizeNotificationPrefs(raw: unknown): NotificationPrefs {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<NotificationPrefs>;
  const mode: NotificationMode =
    value.mode === 'primary' || value.mode === 'senders' || value.mode === 'none' ? value.mode : 'all';
  const senders = Array.isArray(value.senders)
    ? Array.from(new Set(value.senders.filter((s) => typeof s === 'string').map((s) => s.trim().toLowerCase())))
    : [];
  return { enabled: value.enabled === true, mode, senders };
}

export async function getPushPermission(): Promise<PushPermission> {
  try {
    const res = await Notifications.getPermissionsAsync();
    return res.status === 'granted' ? 'granted' : res.status === 'denied' ? 'denied' : 'undetermined';
  } catch {
    return 'undetermined';
  }
}

function expoProjectId(): string | undefined {
  const c: any = Constants;
  return c?.expoConfig?.extra?.eas?.projectId ?? c?.easConfig?.projectId ?? undefined;
}

/**
 * Asks for OS notification permission, fetches a push token and registers it with
 * POST /v1/push/devices. Never reports success unless the backend accepted the token.
 */
export async function registerForPushNotifications(): Promise<PushRegistrationResult> {
  let permission = await getPushPermission();
  if (permission !== 'granted') {
    try {
      const req = await Notifications.requestPermissionsAsync();
      permission = req.status === 'granted' ? 'granted' : req.status === 'denied' ? 'denied' : 'undetermined';
    } catch (err) {
      return { permission, registered: false, error: errorText(err, 'Notification permission request failed.') };
    }
  }
  if (permission !== 'granted') {
    return { permission, registered: false, error: 'Notifications are turned off for QuantMail in system settings.' };
  }
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Mail',
        importance: Notifications.AndroidImportance.HIGH,
      });
    }
    const projectId = expoProjectId();
    const token = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await registerPushDevice({ token: token.data, platform: Platform.OS });
    return { permission, registered: true };
  } catch (err) {
    return { permission, registered: false, error: errorText(err, 'Could not register this device for push.') };
  }
}

export async function openSystemNotificationSettings(): Promise<void> {
  const linking: any = rn.Linking;
  try {
    if (typeof linking.openSettings === 'function') {
      await linking.openSettings();
    } else if (Platform.OS === 'ios') {
      await linking.openURL('app-settings:');
    }
  } catch {
    // No settings handler on this platform.
  }
}

const MODES: { key: NotificationMode; label: string; subtitle: string }[] = [
  { key: 'all', label: 'All new mail', subtitle: 'Notify for every message in your inbox' },
  { key: 'primary', label: 'Primary only', subtitle: 'Skip promotions, updates and social mail' },
  { key: 'senders', label: 'Selected senders', subtitle: 'Only people you add below' },
  { key: 'none', label: 'None', subtitle: 'Keep the badge, no alerts' },
];

export interface NotificationsModalProps {
  visible: boolean;
  onClose: () => void;
  onChanged?: (prefs: NotificationPrefs) => void;
}

export function NotificationsModal({ visible, onClose, onChanged }: NotificationsModalProps): React.ReactNode {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const [permission, setPermission] = useState<PushPermission>('undetermined');
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [senderDraft, setSenderDraft] = useState('');
  const [senderError, setSenderError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const cached = await readCachedPrefs();
    setPrefs(normalizeNotificationPrefs(cached.notifications));
    setPermission(await getPushPermission());
    try {
      const remote = await fetchPrefs();
      setPrefs(normalizeNotificationPrefs(remote.notifications));
    } catch (err) {
      setLoadError(errorText(err, 'Could not load notification settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      setSenderDraft('');
      setSenderError(null);
      setSaveError(null);
      load();
    }
  }, [visible, load]);

  const persist = async (next: NotificationPrefs, previous: NotificationPrefs) => {
    setPrefs(next);
    setSaving(true);
    setSaveError(null);
    try {
      await savePrefs({ notifications: next });
      onChanged?.(next);
    } catch (err) {
      setPrefs(previous);
      setSaveError(errorText(err, 'Notification settings were not saved.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (enabled: boolean) => {
    const previous = prefs;
    if (enabled) {
      setSaving(true);
      setSaveError(null);
      const result = await registerForPushNotifications();
      setPermission(result.permission);
      setSaving(false);
      if (!result.registered) {
        setSaveError(result.error ?? 'Push registration failed.');
        return;
      }
    }
    await persist({ ...prefs, enabled }, previous);
  };

  const setMode = (mode: NotificationMode) => {
    if (mode === prefs.mode) return;
    persist({ ...prefs, mode }, prefs);
  };

  const addSender = () => {
    const address = senderDraft.trim().toLowerCase();
    if (!isValidEmail(address)) {
      setSenderError('Enter a valid email address.');
      return;
    }
    if (prefs.senders.includes(address)) {
      setSenderError('That sender is already on the list.');
      return;
    }
    setSenderError(null);
    setSenderDraft('');
    persist({ ...prefs, senders: [...prefs.senders, address] }, prefs);
  };

  const removeSender = (address: string) => {
    persist({ ...prefs, senders: prefs.senders.filter((s) => s !== address) }, prefs);
  };

  const permissionLabel =
    permission === 'granted' ? 'Allowed' : permission === 'denied' ? 'Blocked' : 'Not asked yet';

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
        <SheetHeader title="Notifications" onClose={onClose} actionLabel="Done" onAction={onClose} actionBusy={saving} />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xxl }]}
          keyboardShouldPersistTaps="handled"
        >
          {loadError ? <InlineState error={loadError} onRetry={load} /> : null}
          {loading && !loadError ? <InlineState loading /> : null}

          <SettingsSection footer="QuantMail registers this device with the server so new mail can reach you.">
            <SettingsRow
              label="Push notifications"
              subtitle={`System permission: ${permissionLabel}`}
              rightElement={
                <ObsidianSwitch
                  value={prefs.enabled}
                  onValueChange={toggleEnabled}
                  disabled={saving}
                  accessibilityLabel="Push notifications"
                />
              }
            />
            <SettingsRow
              label="Open system settings"
              subtitle="Change sounds, banners and lock screen alerts"
              onPress={openSystemNotificationSettings}
              showChevron
              isLast
            />
          </SettingsSection>

          {saveError ? <InlineState error={saveError} /> : null}

          <SettingsSection title="Notify me about">
            {MODES.map((mode, index) => {
              const active = prefs.mode === mode.key;
              return (
                <SettingsRow
                  key={mode.key}
                  label={mode.label}
                  subtitle={mode.subtitle}
                  onPress={() => setMode(mode.key)}
                  disabled={!prefs.enabled || saving}
                  isLast={index === MODES.length - 1}
                  rightElement={active ? <Check size={18} color={colors.accent} /> : undefined}
                />
              );
            })}
          </SettingsSection>

          {prefs.mode === 'senders' ? (
            <SettingsSection title="Senders" footer="You will only be notified when these people email you.">
              <View style={styles.addRow}>
                <TextInput
                  style={styles.input}
                  value={senderDraft}
                  onChangeText={(text: string) => {
                    setSenderDraft(text);
                    if (senderError) setSenderError(null);
                  }}
                  placeholder="name@example.com"
                  placeholderTextColor={colors.muted}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  returnKeyType="done"
                  onSubmitEditing={addSender}
                  accessibilityLabel="Sender email"
                />
                <TouchableOpacity
                  style={styles.addButton}
                  onPress={addSender}
                  disabled={saving || !senderDraft.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Add sender"
                >
                  <Plus size={18} color={colors.textInverse} />
                </TouchableOpacity>
              </View>
              {senderError ? <Text style={styles.fieldError}>{senderError}</Text> : null}
              {prefs.senders.length === 0 ? (
                <Text style={styles.emptyText}>No senders yet.</Text>
              ) : (
                prefs.senders.map((address, index) => (
                  <SettingsRow
                    key={address}
                    label={address}
                    isLast={index === prefs.senders.length - 1}
                    rightElement={
                      <TouchableOpacity
                        onPress={() => removeSender(address)}
                        disabled={saving}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${address}`}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <X size={16} color={colors.muted} />
                      </TouchableOpacity>
                    }
                  />
                ))
              )}
            </SettingsSection>
          ) : null}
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
  fieldError: { color: c.danger, fontSize: typography.fontSizes.xs, paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  emptyText: { color: c.muted, fontSize: typography.fontSizes.sm, padding: spacing.md },
}));
