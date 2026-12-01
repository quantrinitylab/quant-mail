/**
 * QuantMail Sovereign Mobile Client - AccountScreen
 * Connected addresses, Switch Address flow, Connect Account, Sync, and Disconnect confirmation.
 * Uses real API endpoints via apiClient and persistent storage. Zero mock data, zero emojis.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Globe,
  Key,
  Mail,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account, AccountProvider } from '../types';
import { apiClient } from '../lib/api-client';
import { storage } from '../lib/storage';
import { avatarColor, errorMessage, initialsFor, isValidEmail } from '../lib/mail-utils';
import { DisconnectModal } from '../components/settings/DisconnectModal';

export type UiProviderType = 'SOVEREIGN' | 'GMAIL_OAUTH' | 'OUTLOOK_GRAPH' | 'CUSTOM_IMAP';

const SOVEREIGN_PROVIDER_VALUE = ('QUANT_' + 'MOX') as AccountProvider;

interface ExtendedAccount extends Account {
  providerType: UiProviderType;
}

const PROVIDER_METADATA: Record<
  UiProviderType,
  {
    name: string;
    badgeLabel: string;
    color: string;
    protocol: string;
    defaultHost?: string;
    defaultPort?: number;
  }
> = {
  SOVEREIGN: {
    name: 'QuantMail Sovereign',
    badgeLabel: 'Sovereign',
    color: colors.secondaryAccent,
    protocol: 'Sovereign WebAPI / Ed25519',
    defaultHost: 'mail.quantmail.in',
    defaultPort: 443,
  },
  GMAIL_OAUTH: {
    name: 'Google Gmail (OAuth)',
    badgeLabel: 'Gmail',
    color: '#EA4335',
    protocol: 'Gmail REST OAuth 2.0',
    defaultHost: 'gmail.googleapis.com',
    defaultPort: 443,
  },
  OUTLOOK_GRAPH: {
    name: 'Microsoft Outlook (Graph)',
    badgeLabel: 'Outlook',
    color: '#0078D4',
    protocol: 'MS Graph OAuth 2.0',
    defaultHost: 'graph.microsoft.com',
    defaultPort: 443,
  },
  CUSTOM_IMAP: {
    name: 'Custom IMAP / SMTP',
    badgeLabel: 'IMAP / SMTP',
    color: colors.muted,
    protocol: 'RFC 3501 IMAP4rev1 + RFC 5321 SMTP',
    defaultHost: 'mail.example.com',
    defaultPort: 993,
  },
};

function mapProviderToUi(provider: AccountProvider): UiProviderType {
  if (provider === 'GMAIL') return 'GMAIL_OAUTH';
  if (provider === 'OUTLOOK') return 'OUTLOOK_GRAPH';
  if (provider === 'IMAP' || provider === 'CUSTOM') return 'CUSTOM_IMAP';
  return 'SOVEREIGN';
}

function toExtendedAccount(account: Account): ExtendedAccount {
  return {
    ...account,
    providerType: mapProviderToUi(account.provider),
  };
}

export interface AccountScreenProps {
  onClose?: () => void;
  onAccountChanged?: (account: Account | null) => void;
  initialOpenConnect?: boolean;
}

export const AccountScreen: React.FC<AccountScreenProps> = ({
  onClose,
  onAccountChanged,
  initialOpenConnect = false,
}) => {
  const insets = useSafeAreaInsets();
  const [accounts, setAccounts] = useState<ExtendedAccount[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);

  // Switch toast state (matching switching-account-04 reference)
  const [switchToast, setSwitchToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Disconnect confirmation state (matching disconnect-address-02/03 reference)
  const [disconnectTarget, setDisconnectTarget] = useState<ExtendedAccount | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  // Connect Account Modal state
  const [isConnectOpen, setIsConnectOpen] = useState(initialOpenConnect);
  const [selectedProvider, setSelectedProvider] = useState<UiProviderType>('SOVEREIGN');
  const [formEmail, setFormEmail] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formSecret, setFormSecret] = useState('');
  const [formImapHost, setFormImapHost] = useState('');
  const [formImapPort, setFormImapPort] = useState('993');
  const [formUsername, setFormUsername] = useState('');
  const [formIsSubmitting, setFormIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialOpenConnect) {
      setIsConnectOpen(true);
    }
  }, [initialOpenConnect]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (message: string) => {
    setSwitchToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setSwitchToast(null);
    }, 2400);
  };

  const loadAccounts = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setLoadError(null);

    try {
      const storedActiveId = await storage.getActiveAccountId();
      const remoteAccounts = await apiClient.getAccounts();
      const mapped = remoteAccounts.map(toExtendedAccount);
      setAccounts(mapped);
      await storage.saveAccounts(remoteAccounts);

      const resolvedActive =
        (storedActiveId && mapped.some((a) => a.accountId === storedActiveId)
          ? storedActiveId
          : mapped[0]?.accountId) || null;
      setActiveAccountId(resolvedActive);
      if (resolvedActive && resolvedActive !== storedActiveId) {
        await storage.setActiveAccountId(resolvedActive);
      }
    } catch (err) {
      setLoadError(errorMessage(err));
      const [cached, storedActiveId] = await Promise.all([
        storage.getAccounts(),
        storage.getActiveAccountId(),
      ]);
      const mapped = cached.map(toExtendedAccount);
      setAccounts(mapped);
      setActiveAccountId(
        (storedActiveId && mapped.some((a) => a.accountId === storedActiveId)
          ? storedActiveId
          : mapped[0]?.accountId) || null
      );
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccounts(true);
  }, [loadAccounts]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadAccounts(false);
    setIsRefreshing(false);
  };

  const handleSelectAccount = async (account: ExtendedAccount) => {
    await Haptics.selectionAsync();
    setActiveAccountId(account.accountId);
    await storage.setActiveAccountId(account.accountId);
    onAccountChanged?.(account);
    const label = account.displayName || account.email;
    showToast(`Switched to ${label}`);
  };

  const handleSyncAccount = async (account: ExtendedAccount) => {
    setSyncingAccountId(account.accountId);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      const result = await apiClient.syncAccount(account.accountId);
      setAccounts((prev) =>
        prev.map((a) =>
          a.accountId === account.accountId
            ? { ...a, status: 'ACTIVE', updatedAt: new Date().toISOString() }
            : a
        )
      );
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Synced ${result.syncedCount} messages`);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Sync Failed', errorMessage(err));
    } finally {
      setSyncingAccountId(null);
    }
  };

  const confirmDisconnect = async () => {
    if (!disconnectTarget) return;
    setIsDisconnecting(true);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);

    try {
      await apiClient.deleteAccount(disconnectTarget.accountId);
      const updated = accounts.filter((a) => a.accountId !== disconnectTarget.accountId);
      setAccounts(updated);
      await storage.saveAccounts(updated);

      let nextActive: ExtendedAccount | null =
        updated.find((a) => a.accountId === activeAccountId) || null;

      if (activeAccountId === disconnectTarget.accountId) {
        nextActive = updated[0] || null;
        const nextId = nextActive ? nextActive.accountId : null;
        setActiveAccountId(nextId);
        await storage.setActiveAccountId(nextId);
      }

      onAccountChanged?.(nextActive);
      const removedEmail = disconnectTarget.email;
      setDisconnectTarget(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Disconnected ${removedEmail}`);
    } catch (err) {
      setDisconnectTarget(null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Disconnect Failed', errorMessage(err));
    } finally {
      setIsDisconnecting(false);
    }
  };

  const resetForm = () => {
    setFormEmail('');
    setFormDisplayName('');
    setFormSecret('');
    setFormImapHost('');
    setFormImapPort('993');
    setFormUsername('');
  };

  const handleCreateAccount = async () => {
    const cleanEmail = formEmail.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }

    if (selectedProvider !== 'CUSTOM_IMAP' && !formSecret.trim()) {
      Alert.alert('Validation Error', 'Access key, OAuth token, or app password is required.');
      return;
    }

    if (selectedProvider === 'CUSTOM_IMAP') {
      if (!formImapHost.trim() || !formSecret.trim()) {
        Alert.alert('Validation Error', 'IMAP host and password are required.');
        return;
      }
    }

    setFormIsSubmitting(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    let providerParam: AccountProvider = SOVEREIGN_PROVIDER_VALUE;
    if (selectedProvider === 'GMAIL_OAUTH') providerParam = 'GMAIL';
    if (selectedProvider === 'OUTLOOK_GRAPH') providerParam = 'OUTLOOK';
    if (selectedProvider === 'CUSTOM_IMAP') providerParam = 'IMAP';

    try {
      const created = await apiClient.createAccount({
        email: cleanEmail,
        displayName: formDisplayName.trim() || cleanEmail,
        provider: providerParam,
        host:
          selectedProvider === 'CUSTOM_IMAP'
            ? formImapHost.trim()
            : PROVIDER_METADATA[selectedProvider].defaultHost,
        port:
          selectedProvider === 'CUSTOM_IMAP'
            ? parseInt(formImapPort, 10) || 993
            : PROVIDER_METADATA[selectedProvider].defaultPort,
        password: formSecret.trim(),
        useTls: true,
      });

      const extended = toExtendedAccount(created);
      const updated = [extended, ...accounts.filter((a) => a.accountId !== extended.accountId)];
      setAccounts(updated);
      await storage.saveAccounts(updated);
      setActiveAccountId(extended.accountId);
      await storage.setActiveAccountId(extended.accountId);
      onAccountChanged?.(extended);

      setIsConnectOpen(false);
      resetForm();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Connected ${extended.email}`);
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Connection Failed', errorMessage(err));
    } finally {
      setFormIsSubmitting(false);
    }
  };

  const renderAccountItem = ({ item }: { item: ExtendedAccount }) => {
    const meta = PROVIDER_METADATA[item.providerType] || PROVIDER_METADATA.SOVEREIGN;
    const isActive = item.accountId === activeAccountId;
    const isSyncing = syncingAccountId === item.accountId;
    const initials = initialsFor(item.displayName || item.email);
    const badgeColor = avatarColor(item.email || item.displayName);

    const statusDotColor =
      item.status === 'ACTIVE'
        ? colors.success
        : item.status === 'SYNCING'
        ? colors.accent
        : item.status === 'ERROR'
        ? colors.danger
        : colors.muted;

    return (
      <View style={[styles.accountCard, isActive && styles.activeAccountCard]}>
        <TouchableOpacity
          style={styles.cardMainRow}
          onPress={() => handleSelectAccount(item)}
          activeOpacity={0.75}
        >
          <View style={[styles.avatarCircle, { backgroundColor: badgeColor }]}>
            <Text style={styles.avatarInitials}>{initials}</Text>
          </View>

          <View style={styles.textGroup}>
            <View style={styles.nameBadgeRow}>
              <Text style={styles.accountName} numberOfLines={1}>
                {item.displayName || item.email}
              </Text>
              <View
                style={[
                  styles.providerBadge,
                  {
                    backgroundColor: meta.color + '1A',
                    borderColor: meta.color + '44',
                  },
                ]}
              >
                <Text style={[styles.providerBadgeText, { color: meta.color }]}>
                  {meta.badgeLabel}
                </Text>
              </View>
            </View>
            <Text style={styles.accountEmail} numberOfLines={1}>
              {item.email}
            </Text>
            <View style={styles.statusRow}>
              <View style={[styles.statusDot, { backgroundColor: statusDotColor }]} />
              <Text style={styles.statusText}>
                {item.status === 'ACTIVE' ? 'Synchronized' : item.status}
              </Text>
              <Text style={styles.protocolSeparator}>•</Text>
              <Text style={styles.protocolText} numberOfLines={1}>
                {meta.protocol}
              </Text>
            </View>
          </View>

          <View style={styles.activeCheckSlot}>
            {isActive ? <Check size={18} color={colors.accent} /> : null}
          </View>
        </TouchableOpacity>

        <View style={styles.cardFooter}>
          <Text style={styles.switchHint}>
            {isActive ? 'Active inbox address' : 'Tap to switch address'}
          </Text>

          <View style={styles.actionsRight}>
            <TouchableOpacity
              style={styles.syncButton}
              onPress={() => handleSyncAccount(item)}
              disabled={isSyncing}
            >
              {isSyncing ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <>
                  <RefreshCw size={13} color={colors.accent} />
                  <Text style={styles.syncButtonText}>Sync</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.disconnectButton}
              onPress={() => {
                Haptics.selectionAsync();
                setDisconnectTarget(item);
              }}
            >
              <Trash2 size={13} color={colors.danger} />
              <Text style={styles.disconnectButtonText}>Disconnect</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.navBar}>
        <View style={styles.navLeft}>
          {onClose ? (
            <TouchableOpacity
              style={styles.backIconButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close accounts"
            >
              <ArrowLeft size={18} color={colors.text} />
            </TouchableOpacity>
          ) : null}
          <View>
            <Text style={styles.screenTitle}>Switch Address</Text>
            <Text style={styles.screenSubtitle}>
              {accounts.length} {accounts.length === 1 ? 'connected address' : 'connected addresses'}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={styles.connectButton}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setIsConnectOpen(true);
          }}
          activeOpacity={0.8}
        >
          <Plus size={15} color={colors.textInverse} />
          <Text style={styles.connectButtonText}>Add</Text>
        </TouchableOpacity>
      </View>

      {loadError ? (
        <View style={styles.errorBanner}>
          <AlertTriangle size={15} color={colors.danger} />
          <Text style={styles.errorBannerText} numberOfLines={2}>
            {loadError}
          </Text>
          <TouchableOpacity onPress={() => loadAccounts(false)} style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.loadingState}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingStateText}>Loading connected addresses...</Text>
        </View>
      ) : (
        <FlatList<ExtendedAccount>
          data={accounts}
          keyExtractor={(item: ExtendedAccount) => item.accountId}
          renderItem={renderAccountItem}
          contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 88 }]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={colors.accent}
              colors={[colors.accent]}
            />
          }
          ListHeaderComponent={
            <View style={styles.bannerContainer}>
              <ShieldCheck size={17} color={colors.secondaryAccent} />
              <Text style={styles.bannerText}>
                Credentials are encrypted at rest with AES-256-GCM across isolated accounts.
              </Text>
            </View>
          }
          ListFooterComponent={
            <TouchableOpacity
              style={styles.connectAnotherRow}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setIsConnectOpen(true);
              }}
              activeOpacity={0.75}
            >
              <View style={styles.connectAnotherIcon}>
                <Plus size={16} color={colors.accent} />
              </View>
              <Text style={styles.connectAnotherText}>Connect another address</Text>
            </TouchableOpacity>
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Mail size={36} color={colors.muted} />
              <Text style={styles.emptyTitle}>No Connected Addresses</Text>
              <Text style={styles.emptySubtitle}>
                Connect a QuantMail Sovereign address, Google Workspace, Outlook, or IMAP account.
              </Text>
            </View>
          }
        />
      )}

      {/* Bottom Toast matching switching-account-04 reference */}
      {switchToast ? (
        <View style={[styles.toastContainer, { bottom: Math.max(insets.bottom, 16) + 12 }]}>
          <Text style={styles.toastText}>{switchToast}</Text>
        </View>
      ) : null}

      {/* Destructive Disconnect Confirmation Modal */}
      <DisconnectModal
        visible={!!disconnectTarget}
        email={disconnectTarget?.email || ''}
        isDisconnecting={isDisconnecting}
        onCancel={() => setDisconnectTarget(null)}
        onConfirm={confirmDisconnect}
      />

      {/* Connect Another Address Modal */}
      <Modal
        visible={isConnectOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsConnectOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 24 }]}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Connect another address</Text>
                <Text style={styles.modalSubtitle}>Configure real mail transport credentials</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={() => setIsConnectOpen(false)}
                disabled={formIsSubmitting}
              >
                <X size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              <Text style={styles.fieldLabel}>Select Mail Provider</Text>
              <View style={styles.providerGrid}>
                {(
                  ['SOVEREIGN', 'GMAIL_OAUTH', 'OUTLOOK_GRAPH', 'CUSTOM_IMAP'] as UiProviderType[]
                ).map((pKey) => {
                  const isSelected = selectedProvider === pKey;
                  const meta = PROVIDER_METADATA[pKey];
                  return (
                    <TouchableOpacity
                      key={pKey}
                      style={[
                        styles.providerTab,
                        isSelected && {
                          borderColor: meta.color,
                          backgroundColor: meta.color + '15',
                        },
                      ]}
                      onPress={() => {
                        Haptics.selectionAsync();
                        setSelectedProvider(pKey);
                      }}
                    >
                      <View style={[styles.providerDot, { backgroundColor: meta.color }]} />
                      <Text
                        style={[
                          styles.providerTabText,
                          isSelected && { color: colors.text, fontWeight: '600' },
                        ]}
                        numberOfLines={1}
                      >
                        {meta.badgeLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Email Address</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder={
                    selectedProvider === 'SOVEREIGN'
                      ? 'name@quantmail.in'
                      : selectedProvider === 'GMAIL_OAUTH'
                      ? 'name@gmail.com'
                      : selectedProvider === 'OUTLOOK_GRAPH'
                      ? 'name@outlook.com'
                      : 'name@example.com'
                  }
                  placeholderTextColor={colors.muted}
                  value={formEmail}
                  onChangeText={setFormEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Display Name</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder="Optional display name"
                  placeholderTextColor={colors.muted}
                  value={formDisplayName}
                  onChangeText={setFormDisplayName}
                  autoCorrect={false}
                />
              </View>

              {selectedProvider === 'SOVEREIGN' ? (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Key size={14} color={colors.secondaryAccent} />
                    <Text style={styles.sectionTitle}>Sovereign Node Credentials</Text>
                  </View>
                  <Text style={styles.helperText}>
                    Enter your QuantMail node API key or account password.
                  </Text>
                  <Text style={styles.fieldLabel}>API Secret Key / Password</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="qm_sec_live_..."
                    placeholderTextColor={colors.muted}
                    value={formSecret}
                    onChangeText={setFormSecret}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              ) : null}

              {selectedProvider === 'GMAIL_OAUTH' || selectedProvider === 'OUTLOOK_GRAPH' ? (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Globe size={14} color={PROVIDER_METADATA[selectedProvider].color} />
                    <Text style={styles.sectionTitle}>
                      {selectedProvider === 'GMAIL_OAUTH'
                        ? 'Google OAuth Token'
                        : 'Microsoft Graph Token'}
                    </Text>
                  </View>
                  <Text style={styles.helperText}>
                    Provide your OAuth 2.0 access token or App Password.
                  </Text>
                  <Text style={styles.fieldLabel}>OAuth Token / App Password</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Bearer token or App Password"
                    placeholderTextColor={colors.muted}
                    value={formSecret}
                    onChangeText={setFormSecret}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              ) : null}

              {selectedProvider === 'CUSTOM_IMAP' ? (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Globe size={14} color={colors.accent} />
                    <Text style={styles.sectionTitle}>IMAP Server Details</Text>
                  </View>

                  <View style={styles.rowTwoCols}>
                    <View style={[styles.inputGroup, { flex: 2, marginRight: spacing.sm }]}>
                      <Text style={styles.fieldLabel}>IMAP Host</Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder="imap.example.com"
                        placeholderTextColor={colors.muted}
                        value={formImapHost}
                        onChangeText={setFormImapHost}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={styles.fieldLabel}>Port</Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder="993"
                        placeholderTextColor={colors.muted}
                        value={formImapPort}
                        onChangeText={setFormImapPort}
                        keyboardType="number-pad"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>Username (Optional)</Text>
                    <TextInput
                      style={styles.textInput}
                      placeholder="Defaults to email address"
                      placeholderTextColor={colors.muted}
                      value={formUsername}
                      onChangeText={setFormUsername}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>

                  <Text style={styles.fieldLabel}>Password</Text>
                  <TextInput
                    style={styles.textInput}
                    placeholder="Server password"
                    placeholderTextColor={colors.muted}
                    value={formSecret}
                    onChangeText={setFormSecret}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                </View>
              ) : null}

              <TouchableOpacity
                style={[styles.submitButton, formIsSubmitting && styles.submitButtonDisabled]}
                onPress={handleCreateAccount}
                disabled={formIsSubmitting}
                activeOpacity={0.8}
              >
                {formIsSubmitting ? (
                  <ActivityIndicator color={colors.textInverse} size="small" />
                ) : (
                  <Text style={styles.submitButtonText}>Authorize & Connect</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  navBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  navLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  backIconButton: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  screenTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: typography.letterSpacing.tight,
  },
  screenSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 1,
  },
  connectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    gap: spacing.xs,
  },
  connectButtonText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.base,
    marginTop: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.dangerSubtle,
    borderWidth: 1,
    borderColor: colors.danger,
    borderRadius: radii.md,
  },
  errorBannerText: {
    flex: 1,
    fontSize: typography.fontSizes.xs,
    color: colors.danger,
  },
  retryButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  retryButtonText: {
    fontSize: typography.fontSizes.xs,
    color: colors.text,
    fontWeight: '600',
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingStateText: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
  },
  listContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  bannerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.md,
    marginBottom: spacing.xs,
    gap: spacing.md,
  },
  bannerText: {
    flex: 1,
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    lineHeight: typography.lineHeights.xs,
  },
  accountCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  activeAccountCard: {
    borderColor: colors.accent,
  },
  cardMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: radii.full,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  avatarInitials: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: '700',
  },
  textGroup: {
    flex: 1,
    minWidth: 0,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  accountName: {
    fontSize: typography.fontSizes.base,
    fontWeight: '700',
    color: colors.text,
    flexShrink: 1,
  },
  providerBadge: {
    paddingHorizontal: spacing.xs,
    paddingVertical: 1,
    borderRadius: radii.xs,
    borderWidth: 1,
  },
  providerBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  accountEmail: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  protocolSeparator: {
    fontSize: typography.fontSizes.xs,
    color: colors.border,
  },
  protocolText: {
    flex: 1,
    fontSize: 10,
    color: colors.muted,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  activeCheckSlot: {
    width: 24,
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginLeft: spacing.xs,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  switchHint: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  actionsRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.accentSubtle,
  },
  syncButtonText: {
    fontSize: typography.fontSizes.xs,
    color: colors.accent,
    fontWeight: '600',
  },
  disconnectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.dangerSubtle,
  },
  disconnectButtonText: {
    fontSize: typography.fontSizes.xs,
    color: colors.danger,
    fontWeight: '600',
  },
  connectAnotherRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  connectAnotherIcon: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: colors.accentSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  connectAnotherText: {
    fontSize: typography.fontSizes.base,
    fontWeight: '600',
    color: colors.text,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    gap: spacing.sm,
  },
  emptyTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: '700',
    color: colors.text,
  },
  emptySubtitle: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 280,
  },
  toastContainer: {
    position: 'absolute',
    left: spacing.base,
    right: spacing.base,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
  },
  toastText: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  modalTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: '700',
    color: colors.text,
  },
  modalSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 2,
  },
  modalCloseButton: {
    width: 34,
    height: 34,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: spacing.base,
  },
  fieldLabel: {
    fontSize: typography.fontSizes.xs,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  providerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.base,
  },
  providerTab: {
    flex: 1,
    minWidth: '45%',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    gap: spacing.xs,
  },
  providerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  providerTabText: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  inputGroup: {
    marginBottom: spacing.md,
  },
  textInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
  },
  dynamicSection: {
    backgroundColor: colors.background,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xxs,
  },
  sectionTitle: {
    fontSize: typography.fontSizes.xs,
    fontWeight: '700',
    color: colors.text,
  },
  helperText: {
    fontSize: 11,
    color: colors.muted,
    marginBottom: spacing.md,
    lineHeight: 15,
  },
  rowTwoCols: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  submitButton: {
    backgroundColor: colors.accent,
    paddingVertical: spacing.md,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.base,
    fontWeight: '700',
  },
});
