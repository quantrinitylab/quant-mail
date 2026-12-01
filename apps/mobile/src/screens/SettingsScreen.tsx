/**
 * QuantMail Mobile - Settings
 * Account switcher, mail preferences synced to /v1/prefs, appearance, notifications, support,
 * data export, server endpoint and sign out. Every action calls the real API and reports
 * failures inline; nothing is faked locally.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import {
  Bell,
  Check,
  Clock,
  FileText,
  Globe,
  HelpCircle,
  Info,
  Mail,
  Moon,
  Server,
  Shield,
  Sliders,
  Tag,
  UserPlus,
  Users,
} from 'lucide-react-native';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, AccountProvider } from '../types';
import { apiClient, DEFAULT_API_BASE_URL, UserProfile } from '../lib/api-client';
import { storage } from '../lib/storage';
import { avatarColor, initialsFor, rn } from '../lib/mail-utils';
import {
  errorText,
  exportData,
  fetchMe,
  fetchPrefs,
  listAccounts,
  logout,
  NotificationMode,
  Prefs,
  readCachedPrefs,
  resumeAccount,
  savePrefs,
} from '../lib/api-settings';
import {
  InlineState,
  ObsidianSwitch,
  SettingsRow,
  SettingsSection,
  SheetHeader,
} from '../components/settings/SettingsPrimitives';
import {
  DEFAULT_SWIPE_PREFS,
  getSwipeActionLabel,
  loadSwipePrefs,
  SwipePrefs,
  SwipeSettingsModal,
} from '../components/settings/SwipeSettingsModal';
import { THEME_LABELS, ThemeModal } from '../components/settings/ThemeModal';
import { normalizeNotificationPrefs, NotificationsModal } from '../components/settings/NotificationsModal';
import { LabelsModal } from '../components/settings/LabelsModal';
import { BlockedSendersModal } from '../components/settings/BlockedSendersModal';
import { APP_VERSION_LABEL, FeedbackSheetModal } from '../components/settings/FeedbackSheetModal';
import { AddAccountModal } from '../components/settings/AddAccountModal';
import { AccountScreen } from './AccountScreen';

type SheetName =
  | 'swipe'
  | 'theme'
  | 'notifications'
  | 'labels'
  | 'blocked'
  | 'feedback'
  | 'addAccount'
  | 'accounts'
  | 'server'
  | null;

type HealthState =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; message: string }
  | { state: 'error'; message: string };

const NOTIFICATION_MODE_LABELS: Record<NotificationMode, string> = {
  all: 'All new mail',
  primary: 'Primary only',
  senders: 'Selected senders',
  none: 'None',
};

const UNDO_SEND_OPTIONS = [0, 5, 10, 20, 30];
const DEFAULT_UNDO_SECONDS = 5;
const SERVER_URL_PATTERN = /^https?:\/\/[^\s/]+/i;

export function providerLabel(provider: AccountProvider): string {
  if (provider === 'GMAIL') return 'Gmail';
  if (provider === 'OUTLOOK') return 'Outlook';
  if (provider === 'IMAP' || provider === 'CUSTOM') return 'IMAP';
  return 'QuantMail';
}

function accountSubtitle(account: Account): string {
  const provider = providerLabel(account.provider);
  if (account.status === 'ERROR') return `${provider} · Needs attention`;
  if (account.status === 'PAUSED') return `${provider} · Paused`;
  if (account.status === 'SYNCING') return `${provider} · Syncing`;
  return provider;
}

function undoLabel(seconds: number): string {
  return seconds === 0 ? 'Off' : `${seconds} seconds`;
}

function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export const SettingsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();
  const styles = useStyles();
  const { colors, prefs: themePrefs } = useTheme();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccountId, setActiveAccountIdState] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({});
  const [swipePrefs, setSwipePrefs] = useState<SwipePrefs>(DEFAULT_SWIPE_PREFS);
  const [customServerUrl, setCustomServerUrlState] = useState<string | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [savingPref, setSavingPref] = useState<string | null>(null);
  const [prefError, setPrefError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const [sheet, setSheet] = useState<SheetName>(null);
  const [serverDraft, setServerDraft] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverSaving, setServerSaving] = useState(false);
  const [health, setHealth] = useState<HealthState>({ state: 'idle' });

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'refresh') setRefreshing(true);
    try {
      // Paint from the local mirror first, then replace with server data.
      const [cachedProfile, cachedAccounts, activeId, cachedPrefs, savedUrl] = await Promise.all([
        storage.getUserProfile<UserProfile>(),
        storage.getAccounts(),
        storage.getActiveAccountId(),
        readCachedPrefs(),
        storage.getCustomServerUrl(),
      ]);
      if (cachedProfile) setProfile(cachedProfile);
      setAccounts(cachedAccounts);
      setActiveAccountIdState(activeId);
      setCustomServerUrlState(savedUrl && savedUrl.trim() ? savedUrl.trim() : null);
      if (mode === 'initial') {
        setPrefs(cachedPrefs);
        setSwipePrefs(await loadSwipePrefs(cachedPrefs));
      }

      const [meRes, accountsRes, prefsRes] = await Promise.allSettled([fetchMe(), listAccounts(), fetchPrefs()]);
      const failures: unknown[] = [];

      if (meRes.status === 'fulfilled') setProfile(meRes.value);
      else failures.push(meRes.reason);

      if (accountsRes.status === 'fulfilled') {
        const list = accountsRes.value;
        setAccounts(list);
        await storage.saveAccounts(list);
        if (!list.some((a) => a.accountId === activeId)) {
          const nextId = list[0]?.accountId ?? null;
          await storage.setActiveAccountId(nextId);
          setActiveAccountIdState(nextId);
        }
      } else {
        failures.push(accountsRes.reason);
      }

      if (prefsRes.status === 'fulfilled') {
        setPrefs(prefsRes.value);
        setSwipePrefs(await loadSwipePrefs(prefsRes.value));
      } else {
        failures.push(prefsRes.reason);
      }

      setLoadError(
        failures.length > 0
          ? `${errorText(failures[0], 'Could not reach QuantMail.')} Showing settings saved on this device.`
          : null
      );
    } catch (err) {
      setLoadError(errorText(err, 'Could not load settings.'));
    } finally {
      setInitialLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load('initial');
  }, [load]);

  const closeSheet = () => setSheet(null);

  const activeAccount = accounts.find((a) => a.accountId === activeAccountId) ?? accounts[0] ?? null;
  const notificationPrefs = normalizeNotificationPrefs(prefs.notifications);
  const undoSeconds = typeof prefs.undoSendSeconds === 'number' ? prefs.undoSendSeconds : DEFAULT_UNDO_SECONDS;
  const displayName = profile?.displayName || activeAccount?.displayName || 'QuantMail';
  const primaryEmail = profile?.email || activeAccount?.email || '';

  // --------------------------------------------------------------------------
  // Accounts
  // --------------------------------------------------------------------------

  const switchAccount = async (account: Account) => {
    if (switchingId || account.accountId === activeAccount?.accountId) return;
    setSwitchingId(account.accountId);
    setAccountNotice(null);
    try {
      await storage.setActiveAccountId(account.accountId);
      setActiveAccountIdState(account.accountId);
      try {
        const resumed = await resumeAccount(account.accountId);
        if (resumed) {
          setAccounts((prev) => prev.map((a) => (a.accountId === resumed.accountId ? { ...a, ...resumed } : a)));
        }
      } catch (err) {
        setAccountNotice(`Switched to ${account.email}, but sync could not resume: ${errorText(err)}`);
      }
    } catch (err) {
      setAccountNotice(errorText(err, 'Could not switch accounts.'));
    } finally {
      setSwitchingId(null);
    }
  };

  const handleAccountConnected = (account: Account) => {
    setSheet(null);
    setAccounts((prev) => [account, ...prev.filter((a) => a.accountId !== account.accountId)]);
    setActiveAccountIdState(account.accountId);
    setAccountNotice(null);
    load('silent');
  };

  const closeAccountManager = () => {
    setSheet(null);
    load('silent');
  };

  // --------------------------------------------------------------------------
  // Preferences
  // --------------------------------------------------------------------------

  const updatePref = async (key: string, patch: Prefs) => {
    const previous = prefs;
    setPrefs((p) => ({ ...p, ...patch }));
    setSavingPref(key);
    setPrefError(null);
    try {
      const merged = await savePrefs(patch);
      setPrefs(merged);
    } catch (err) {
      setPrefs(previous);
      setPrefError(errorText(err, 'Could not save this setting.'));
    } finally {
      setSavingPref(null);
    }
  };

  const pickUndoSend = () => {
    Alert.alert('Undo send', 'How long QuantMail holds a message before sending it.', [
      ...UNDO_SEND_OPTIONS.map((seconds) => ({
        text: seconds === undoSeconds ? `${undoLabel(seconds)} (current)` : undoLabel(seconds),
        onPress: () => {
          if (seconds !== undoSeconds) updatePref('undoSend', { undoSendSeconds: seconds });
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  // --------------------------------------------------------------------------
  // Support, export, sign out
  // --------------------------------------------------------------------------

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const data = await exportData();
      const share = (rn as any).Share;
      if (!share?.share) throw new Error('Sharing is not available on this device.');
      await share.share({ title: 'QuantMail data export', message: JSON.stringify(data, null, 2) });
    } catch (err) {
      setExportError(errorText(err, 'Could not export your data.'));
    } finally {
      setExporting(false);
    }
  };

  const runLogout = async () => {
    setLoggingOut(true);
    try {
      const res = await logout();
      if (!res.revoked) {
        Alert.alert(
          'Signed out on this device',
          `The server could not revoke this session: ${res.error ?? 'unknown error'}.`
        );
      }
    } catch (err) {
      Alert.alert('Could not sign out', errorText(err));
    } finally {
      setLoggingOut(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert('Log out', `Sign out of ${primaryEmail || 'QuantMail'} on this device?`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Log out', style: 'destructive', onPress: runLogout },
    ]);
  };

  // --------------------------------------------------------------------------
  // Server endpoint
  // --------------------------------------------------------------------------

  const normalizedDraft = serverDraft.trim().replace(/\/+$/, '');

  const openServerSheet = () => {
    setServerDraft(customServerUrl ?? '');
    setServerError(null);
    setHealth({ state: 'idle' });
    setSheet('server');
  };

  const validateDraft = (): boolean => {
    if (normalizedDraft && !SERVER_URL_PATTERN.test(normalizedDraft)) {
      setServerError('Enter a full URL that starts with https://');
      return false;
    }
    setServerError(null);
    return true;
  };

  const testServer = async () => {
    if (!validateDraft()) return;
    setHealth({ state: 'checking' });
    apiClient.setBaseUrl(normalizedDraft || DEFAULT_API_BASE_URL);
    try {
      const res = await apiClient.checkHealth();
      setHealth({ state: 'ok', message: `Reachable · ${res.status}${res.version ? ` · v${res.version}` : ''}` });
    } catch (err) {
      setHealth({ state: 'error', message: errorText(err, 'Server did not respond.') });
    } finally {
      // Restore the saved endpoint until the user saves the draft.
      apiClient.setBaseUrl(customServerUrl);
    }
  };

  const saveServer = async () => {
    if (!validateDraft()) return;
    setServerSaving(true);
    try {
      const next = normalizedDraft || null;
      await storage.setCustomServerUrl(next);
      apiClient.setBaseUrl(next);
      setCustomServerUrlState(next);
      setSheet(null);
      load('silent');
    } catch (err) {
      setServerError(errorText(err, 'Could not save the server address.'));
    } finally {
      setServerSaving(false);
    }
  };

  // --------------------------------------------------------------------------
  // Render
  // --------------------------------------------------------------------------

  const iconColor = colors.textSecondary;

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.huge }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load('refresh')} tintColor={colors.muted} />
        }
      >
        <Text style={styles.title} accessibilityRole="header">
          Settings
        </Text>

        <View style={styles.profileCard}>
          <View style={[styles.avatar, { backgroundColor: avatarColor(primaryEmail || displayName) }]}>
            <Text style={styles.avatarText}>{initialsFor(displayName)}</Text>
          </View>
          <View style={styles.profileText}>
            <Text style={styles.profileName} numberOfLines={1}>
              {displayName}
            </Text>
            {primaryEmail ? (
              <Text style={styles.profileEmail} numberOfLines={1}>
                {primaryEmail}
              </Text>
            ) : null}
          </View>
          {initialLoading ? <ActivityIndicator size="small" color={colors.muted} /> : null}
        </View>

        {loadError ? (
          <View style={styles.stateBlock}>
            <InlineState error={loadError} onRetry={() => load('refresh')} />
          </View>
        ) : null}

        <SettingsSection title="Accounts" footer="Tap an address to make it your active mailbox.">
          {accounts.map((account) => {
            const isActive = account.accountId === activeAccount?.accountId;
            return (
              <SettingsRow
                key={account.accountId}
                icon={
                  <View style={[styles.avatarSmall, { backgroundColor: avatarColor(account.email) }]}>
                    <Text style={styles.avatarSmallText}>{initialsFor(account.displayName || account.email)}</Text>
                  </View>
                }
                label={account.email}
                subtitle={accountSubtitle(account)}
                onPress={() => switchAccount(account)}
                disabled={switchingId !== null}
                accessibilityHint={isActive ? 'Active mailbox' : 'Makes this the active mailbox'}
                rightElement={
                  switchingId === account.accountId ? (
                    <ActivityIndicator size="small" color={colors.muted} />
                  ) : isActive ? (
                    <Check size={18} color={colors.accent} />
                  ) : undefined
                }
              />
            );
          })}
          <SettingsRow
            icon={<UserPlus size={18} color={iconColor} />}
            label="Add account"
            subtitle="Gmail, Outlook or any IMAP mailbox"
            onPress={() => setSheet('addAccount')}
            showChevron
          />
          <SettingsRow
            icon={<Users size={18} color={iconColor} />}
            label="Manage accounts"
            subtitle="Sync or disconnect addresses"
            onPress={() => setSheet('accounts')}
            showChevron
            isLast
          />
        </SettingsSection>

        {!initialLoading && accounts.length === 0 && !loadError ? (
          <View style={styles.stateBlock}>
            <InlineState empty="No mailboxes connected yet." />
          </View>
        ) : null}
        {accountNotice ? (
          <View style={styles.stateBlock}>
            <InlineState error={accountNotice} />
          </View>
        ) : null}

        <SettingsSection title="Mail">
          <SettingsRow
            icon={<Sliders size={18} color={iconColor} />}
            label="Swipe actions"
            subtitle={`Left: ${getSwipeActionLabel(swipePrefs.left)} · Right: ${getSwipeActionLabel(swipePrefs.right)}`}
            onPress={() => setSheet('swipe')}
            showChevron
          />
          <SettingsRow
            icon={<Clock size={18} color={iconColor} />}
            label="Undo send"
            value={undoLabel(undoSeconds)}
            onPress={pickUndoSend}
            disabled={savingPref === 'undoSend'}
            showChevron
          />
          <SettingsRow
            icon={<FileText size={18} color={iconColor} />}
            label="Hide signatures in threads"
            rightElement={
              <ObsidianSwitch
                value={prefs.hideSignatures === true}
                onValueChange={(next) => updatePref('hideSignatures', { hideSignatures: next })}
                disabled={savingPref === 'hideSignatures'}
                accessibilityLabel="Hide signatures in threads"
              />
            }
          />
          <SettingsRow
            icon={<Tag size={18} color={iconColor} />}
            label="Labels"
            onPress={() => setSheet('labels')}
            showChevron
          />
          <SettingsRow
            icon={<Shield size={18} color={iconColor} />}
            label="Blocked senders"
            onPress={() => setSheet('blocked')}
            showChevron
          />
          <SettingsRow
            icon={<Users size={18} color={iconColor} />}
            label="Contacts"
            onPress={() => navigation.navigate('Contacts')}
            showChevron
          />
          <SettingsRow
            icon={<Mail size={18} color={iconColor} />}
            label="Templates"
            onPress={() => navigation.navigate('Templates')}
            showChevron
            isLast
          />
        </SettingsSection>

        {prefError ? (
          <View style={styles.stateBlock}>
            <InlineState error={prefError} />
          </View>
        ) : null}

        <SettingsSection title="Preferences">
          <SettingsRow
            icon={<Moon size={18} color={iconColor} />}
            label="Appearance"
            value={`${THEME_LABELS[themePrefs.theme]}${themePrefs.highContrast ? ' · High contrast' : ''}`}
            onPress={() => setSheet('theme')}
            showChevron
          />
          <SettingsRow
            icon={<Bell size={18} color={iconColor} />}
            label="Notifications"
            value={notificationPrefs.enabled ? NOTIFICATION_MODE_LABELS[notificationPrefs.mode] : 'Off'}
            onPress={() => setSheet('notifications')}
            showChevron
            isLast
          />
        </SettingsSection>

        <SettingsSection title="Support">
          <SettingsRow
            icon={<HelpCircle size={18} color={iconColor} />}
            label="Send feedback"
            onPress={() => setSheet('feedback')}
            showChevron
          />
          <SettingsRow
            icon={<FileText size={18} color={iconColor} />}
            label="Export my data"
            subtitle="Threads, drafts and labels as JSON"
            onPress={handleExport}
            disabled={exporting}
            rightElement={exporting ? <ActivityIndicator size="small" color={colors.muted} /> : undefined}
            isLast
          />
        </SettingsSection>

        {exportError ? (
          <View style={styles.stateBlock}>
            <InlineState error={exportError} onRetry={handleExport} />
          </View>
        ) : null}

        <SettingsSection title="Advanced">
          <SettingsRow
            icon={<Server size={18} color={iconColor} />}
            label="Server"
            value={customServerUrl ? hostOf(customServerUrl) : `${hostOf(DEFAULT_API_BASE_URL)} (default)`}
            onPress={openServerSheet}
            showChevron
          />
          <SettingsRow icon={<Info size={18} color={iconColor} />} label="Version" value={APP_VERSION_LABEL} isLast />
        </SettingsSection>

        <SettingsSection>
          <SettingsRow
            label={loggingOut ? 'Logging out…' : 'Log out'}
            destructive
            onPress={confirmLogout}
            disabled={loggingOut}
            isLast
          />
        </SettingsSection>
      </ScrollView>

      <SwipeSettingsModal
        visible={sheet === 'swipe'}
        initialPrefs={swipePrefs}
        onClose={closeSheet}
        onSave={setSwipePrefs}
      />
      <ThemeModal visible={sheet === 'theme'} onClose={closeSheet} />
      <NotificationsModal
        visible={sheet === 'notifications'}
        onClose={closeSheet}
        onChanged={(next) => setPrefs((p) => ({ ...p, notifications: next }))}
      />
      <LabelsModal visible={sheet === 'labels'} onClose={closeSheet} />
      <BlockedSendersModal visible={sheet === 'blocked'} onClose={closeSheet} />
      <FeedbackSheetModal
        visible={sheet === 'feedback'}
        accounts={accounts}
        activeAccount={activeAccount}
        userProfile={profile}
        onClose={closeSheet}
      />
      <AddAccountModal visible={sheet === 'addAccount'} onClose={closeSheet} onConnected={handleAccountConnected} />

      <Modal
        visible={sheet === 'accounts'}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeAccountManager}
      >
        <AccountScreen
          onClose={closeAccountManager}
          onAccountChanged={(account) => setActiveAccountIdState(account?.accountId ?? null)}
        />
      </Modal>

      <Modal visible={sheet === 'server'} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeSheet}>
        <View style={[styles.sheet, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
          <SheetHeader
            title="Server"
            onClose={closeSheet}
            actionLabel="Save"
            onAction={saveServer}
            actionBusy={serverSaving}
            actionDisabled={serverSaving}
          />
          <ScrollView contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.fieldLabel}>Server address</Text>
            <TextInput
              style={styles.input}
              value={serverDraft}
              onChangeText={(text: string) => {
                setServerDraft(text);
                setServerError(null);
                setHealth({ state: 'idle' });
              }}
              placeholder={DEFAULT_API_BASE_URL}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              accessibilityLabel="Server address"
            />
            <Text style={styles.helpText}>
              Leave empty to use the QuantMail server. Only change this if you run your own QuantMail backend.
            </Text>
            {serverError ? <InlineState error={serverError} /> : null}

            <View style={styles.serverActions}>
              <TouchableOpacity
                style={styles.secondaryButton}
                onPress={testServer}
                disabled={health.state === 'checking'}
                accessibilityRole="button"
              >
                {health.state === 'checking' ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Globe size={16} color={colors.text} />
                )}
                <Text style={styles.secondaryButtonText}>Test connection</Text>
              </TouchableOpacity>
              {customServerUrl || serverDraft ? (
                <TouchableOpacity
                  style={styles.secondaryButton}
                  onPress={() => {
                    setServerDraft('');
                    setServerError(null);
                    setHealth({ state: 'idle' });
                  }}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryButtonText}>Use default</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {health.state === 'ok' ? (
              <View style={styles.healthOk}>
                <Check size={16} color={colors.success} />
                <Text style={styles.healthOkText}>{health.message}</Text>
              </View>
            ) : null}
            {health.state === 'error' ? <InlineState error={health.message} onRetry={testServer} /> : null}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
};

const useStyles = makeStyles((c) => ({
  container: {
    flex: 1,
    backgroundColor: c.background,
  },
  content: {
    paddingHorizontal: spacing.base,
  },
  title: {
    fontSize: typography.fontSizes.display,
    lineHeight: typography.lineHeights.display,
    fontWeight: typography.fontWeights.bold,
    color: c.text,
    marginTop: spacing.md,
    marginBottom: spacing.lg,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: c.borderSubtle,
    padding: spacing.base,
    marginBottom: spacing.xl,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  profileText: {
    flex: 1,
    minWidth: 0,
  },
  profileName: {
    color: c.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
  },
  profileEmail: {
    color: c.textSecondary,
    fontSize: typography.fontSizes.sm,
    marginTop: spacing.xxs,
  },
  avatarSmall: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarSmallText: {
    color: '#FFFFFF',
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  stateBlock: {
    marginTop: -spacing.md,
    marginBottom: spacing.xl,
  },
  sheet: {
    flex: 1,
    backgroundColor: c.modalBackground,
  },
  sheetContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  fieldLabel: {
    color: c.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  input: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    color: c.text,
    fontSize: typography.fontSizes.base,
  },
  helpText: {
    color: c.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
  },
  serverActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.sm,
  },
  secondaryButtonText: {
    color: c.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
  healthOk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: c.successSubtle,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  healthOkText: {
    color: c.success,
    fontSize: typography.fontSizes.sm,
    flex: 1,
  },
}));
