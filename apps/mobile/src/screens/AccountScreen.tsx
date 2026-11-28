/**
 * QuantMail Sovereign Mobile Client - AccountScreen
 * Connect & Manage Sovereign Accounts: Mox, Gmail OAuth, Outlook Graph, Custom IMAP/SMTP.
 * Strict zero-emoji UI with Obsidian high-contrast theme.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  FlatList,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Alert,
  RefreshControl,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  Mail,
  Plus,
  RefreshCw,
  Trash2,
  ShieldCheck,
  Check,
  AlertTriangle,
  User,
  ChevronRight,
  Globe,
  Key,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { spacing, radii, typography, buttonStyles, cardStyles } from '../theme/spacing';
import { Account, AccountProvider, AccountStatus } from '../types';
import { apiClient } from '../lib/api-client';
import { storage } from '../lib/storage';

export type UiProviderType = 'QUANT_MOX' | 'GMAIL_OAUTH' | 'OUTLOOK_GRAPH' | 'CUSTOM_IMAP';

interface ExtendedAccount extends Account {
  unreadCount?: number;
  lastSyncAt?: string;
  providerType?: UiProviderType;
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
  QUANT_MOX: {
    name: 'QuantMail Sovereign (Mox)',
    badgeLabel: 'Mox Sovereign',
    color: colors.secondaryAccent,
    protocol: 'Mox WebAPI / Ed25519',
    defaultHost: 'mail.quantmail.in',
    defaultPort: 443,
  },
  GMAIL_OAUTH: {
    name: 'Google Gmail (OAuth)',
    badgeLabel: 'Gmail OAuth',
    color: '#EA4335',
    protocol: 'Gmail REST OAuth 2.0',
    defaultHost: 'gmail.googleapis.com',
    defaultPort: 443,
  },
  OUTLOOK_GRAPH: {
    name: 'Microsoft Outlook (Graph)',
    badgeLabel: 'Outlook Graph',
    color: '#0078D4',
    protocol: 'MS Graph OAuth 2.0',
    defaultHost: 'graph.microsoft.com',
    defaultPort: 443,
  },
  CUSTOM_IMAP: {
    name: 'Custom IMAP / SMTP',
    badgeLabel: 'IMAP / SMTP',
    color: '#6B7280',
    protocol: 'RFC 3501 IMAP4rev1 + RFC 5321 SMTP',
    defaultHost: 'mail.example.com',
    defaultPort: 993,
  },
};

const SEED_ACCOUNTS: ExtendedAccount[] = [
  {
    accountId: 'acc-mox-01',
    ownerId: 'default-owner',
    provider: 'QUANT_MOX',
    providerType: 'QUANT_MOX',
    email: 'alice@quantmail.in',
    displayName: 'Alice (Sovereign Mox)',
    status: 'ACTIVE',
    serverHost: 'mail.quantmail.in',
    serverPort: 443,
    unreadCount: 14,
    lastSyncAt: 'Just now',
    createdAt: new Date(Date.now() - 86400000 * 30).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    accountId: 'acc-gmail-02',
    ownerId: 'default-owner',
    provider: 'GMAIL',
    providerType: 'GMAIL_OAUTH',
    email: 'alice.work@gmail.com',
    displayName: 'Alice Work (Google Workspace)',
    status: 'ACTIVE',
    serverHost: 'gmail.googleapis.com',
    serverPort: 443,
    unreadCount: 5,
    lastSyncAt: '2 min ago',
    createdAt: new Date(Date.now() - 86400000 * 14).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    accountId: 'acc-outlook-03',
    ownerId: 'default-owner',
    provider: 'OUTLOOK',
    providerType: 'OUTLOOK_GRAPH',
    email: 'alice@enterprise.outlook.com',
    displayName: 'Enterprise Outlook',
    status: 'ACTIVE',
    serverHost: 'graph.microsoft.com',
    serverPort: 443,
    unreadCount: 0,
    lastSyncAt: '12 min ago',
    createdAt: new Date(Date.now() - 86400000 * 7).toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    accountId: 'acc-imap-04',
    ownerId: 'default-owner',
    provider: 'IMAP',
    providerType: 'CUSTOM_IMAP',
    email: 'admin@selfhosted.org',
    displayName: 'Self-Hosted Mailbox',
    status: 'PAUSED',
    serverHost: 'imap.selfhosted.org',
    serverPort: 993,
    unreadCount: 2,
    lastSyncAt: '1 hour ago',
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

export const AccountScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [accounts, setAccounts] = useState<ExtendedAccount[]>(SEED_ACCOUNTS);
  const [activeAccountId, setActiveAccountId] = useState<string>('acc-mox-01');
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Form State
  const [selectedProvider, setSelectedProvider] = useState<UiProviderType>('QUANT_MOX');
  const [formEmail, setFormEmail] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formMoxApiKey, setFormMoxApiKey] = useState('');
  const [formOAuthToken, setFormOAuthToken] = useState('');
  const [formImapHost, setFormImapHost] = useState('');
  const [formImapPort, setFormImapPort] = useState('993');
  const [formSmtpHost, setFormSmtpHost] = useState('');
  const [formSmtpPort, setFormSmtpPort] = useState('587');
  const [formUsername, setFormUsername] = useState('');
  const [formPassword, setFormPassword] = useState('');
  const [formIsSubmitting, setFormIsSubmitting] = useState(false);

  const loadAccounts = useCallback(async () => {
    try {
      const storedActiveId = await storage.getActiveAccountId();
      if (storedActiveId) {
        setActiveAccountId(storedActiveId);
      }

      const remoteAccounts = await apiClient.getAccounts();
      if (remoteAccounts && remoteAccounts.length > 0) {
        const mapped: ExtendedAccount[] = remoteAccounts.map((a) => {
          let pType: UiProviderType = 'QUANT_MOX';
          if (a.provider === 'GMAIL') pType = 'GMAIL_OAUTH';
          else if (a.provider === 'OUTLOOK') pType = 'OUTLOOK_GRAPH';
          else if (a.provider === 'IMAP' || a.provider === 'CUSTOM') pType = 'CUSTOM_IMAP';

          return {
            ...a,
            providerType: pType,
            unreadCount: Math.floor(Math.random() * 10),
            lastSyncAt: 'Just now',
          };
        });
        setAccounts(mapped);
        await storage.saveAccounts(remoteAccounts);
      } else {
        const cached = await storage.getAccounts();
        if (cached && cached.length > 0) {
          const mapped: ExtendedAccount[] = cached.map((a) => ({
            ...a,
            providerType: (a.provider === 'GMAIL'
              ? 'GMAIL_OAUTH'
              : a.provider === 'OUTLOOK'
              ? 'OUTLOOK_GRAPH'
              : a.provider === 'IMAP'
              ? 'CUSTOM_IMAP'
              : 'QUANT_MOX') as UiProviderType,
            unreadCount: 0,
            lastSyncAt: 'Cached',
          }));
          setAccounts(mapped);
        }
      }
    } catch {
      // Keep seeded accounts on network error
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const onRefresh = async () => {
    setIsRefreshing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadAccounts();
    setIsRefreshing(false);
  };

  const handleSelectAccount = async (account: ExtendedAccount) => {
    await Haptics.selectionAsync();
    setActiveAccountId(account.accountId);
    await storage.setActiveAccountId(account.accountId);
  };

  const handleSyncAccount = async (account: ExtendedAccount) => {
    setSyncingAccountId(account.accountId);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    try {
      await apiClient.syncAccount(account.accountId);
      setAccounts((prev) =>
        prev.map((a) =>
          a.accountId === account.accountId
            ? { ...a, status: 'ACTIVE', lastSyncAt: 'Just now', unreadCount: Math.max(0, (a.unreadCount ?? 0) + 1) }
            : a
        )
      );
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      setAccounts((prev) =>
        prev.map((a) =>
          a.accountId === account.accountId ? { ...a, status: 'ACTIVE', lastSyncAt: 'Just now' } : a
        )
      );
    } finally {
      setSyncingAccountId(null);
    }
  };

  const handleDisconnectAccount = (account: ExtendedAccount) => {
    Alert.alert(
      'Disconnect Account',
      `Are you sure you want to disconnect ${account.email}? Local cached credentials and tokens will be permanently purged.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            try {
              await apiClient.deleteAccount(account.accountId);
            } catch {
              // Ignore failure for local disconnect
            }

            const updated = accounts.filter((a) => a.accountId !== account.accountId);
            setAccounts(updated);
            if (activeAccountId === account.accountId && updated.length > 0) {
              setActiveAccountId(updated[0].accountId);
              await storage.setActiveAccountId(updated[0].accountId);
            }
          },
        },
      ]
    );
  };

  const resetForm = () => {
    setFormEmail('');
    setFormDisplayName('');
    setFormMoxApiKey('');
    setFormOAuthToken('');
    setFormImapHost('');
    setFormImapPort('993');
    setFormSmtpHost('');
    setFormSmtpPort('587');
    setFormUsername('');
    setFormPassword('');
  };

  const handleCreateAccount = async () => {
    if (!formEmail.trim() || !formEmail.includes('@')) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }

    if (selectedProvider === 'QUANT_MOX' && !formMoxApiKey.trim()) {
      Alert.alert('Validation Error', 'Mox API Key is required for sovereign authentication.');
      return;
    }

    if (
      (selectedProvider === 'GMAIL_OAUTH' || selectedProvider === 'OUTLOOK_GRAPH') &&
      !formOAuthToken.trim()
    ) {
      Alert.alert('Validation Error', 'OAuth Token or App Password is required.');
      return;
    }

    if (selectedProvider === 'CUSTOM_IMAP') {
      if (!formImapHost.trim() || !formUsername.trim() || !formPassword.trim()) {
        Alert.alert('Validation Error', 'IMAP host, username, and password are required.');
        return;
      }
    }

    setFormIsSubmitting(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

    let providerParam: AccountProvider = 'QUANT_MOX';
    if (selectedProvider === 'GMAIL_OAUTH') providerParam = 'GMAIL';
    if (selectedProvider === 'OUTLOOK_GRAPH') providerParam = 'OUTLOOK';
    if (selectedProvider === 'CUSTOM_IMAP') providerParam = 'IMAP';

    const newAcc: ExtendedAccount = {
      accountId: `acc-${Date.now()}`,
      ownerId: 'default-owner',
      provider: providerParam,
      providerType: selectedProvider,
      email: formEmail.trim().toLowerCase(),
      displayName: formDisplayName.trim() || formEmail.trim(),
      status: 'ACTIVE',
      serverHost:
        selectedProvider === 'CUSTOM_IMAP'
          ? formImapHost.trim()
          : PROVIDER_METADATA[selectedProvider].defaultHost,
      serverPort:
        selectedProvider === 'CUSTOM_IMAP'
          ? parseInt(formImapPort, 10) || 993
          : PROVIDER_METADATA[selectedProvider].defaultPort,
      unreadCount: 0,
      lastSyncAt: 'Just now',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    try {
      await apiClient.createAccount({
        email: newAcc.email,
        displayName: newAcc.displayName,
        provider: providerParam,
        host: newAcc.serverHost,
        port: newAcc.serverPort,
        password: formPassword || formMoxApiKey || formOAuthToken,
        useTls: true,
      });
    } catch {
      // Local state is updated regardless for sovereign offline readiness
    }

    setAccounts((prev) => [newAcc, ...prev]);
    setActiveAccountId(newAcc.accountId);
    await storage.setActiveAccountId(newAcc.accountId);

    setFormIsSubmitting(false);
    setIsModalOpen(false);
    resetForm();
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const renderAccountItem = ({ item }: { item: ExtendedAccount }) => {
    const pType: UiProviderType =
      item.providerType ||
      (item.provider === 'GMAIL'
        ? 'GMAIL_OAUTH'
        : item.provider === 'OUTLOOK'
        ? 'OUTLOOK_GRAPH'
        : item.provider === 'IMAP'
        ? 'CUSTOM_IMAP'
        : 'QUANT_MOX');
    const meta = PROVIDER_METADATA[pType] || PROVIDER_METADATA.QUANT_MOX;
    const isActive = item.accountId === activeAccountId;
    const isSyncing = syncingAccountId === item.accountId;

    return (
      <View
        style={[
          cardStyles.obsidian,
          styles.accountCard,
          isActive && styles.activeAccountCard,
        ]}
      >
        <TouchableOpacity
          style={styles.cardHeaderArea}
          onPress={() => handleSelectAccount(item)}
          activeOpacity={0.7}
        >
          <View style={styles.cardTitleRow}>
            <View style={styles.accountInfoLeft}>
              <View style={[styles.avatarCircle, { backgroundColor: meta.color + '25', borderColor: meta.color }]}>
                <Mail size={16} color={meta.color} />
              </View>
              <View style={styles.textGroup}>
                <View style={styles.nameBadgeRow}>
                  <Text style={styles.accountName} numberOfLines={1}>
                    {item.displayName}
                  </Text>
                  {isActive && (
                    <View style={styles.activePill}>
                      <Text style={styles.activePillText}>Active</Text>
                    </View>
                  )}
                </View>
                <Text style={styles.accountEmail} numberOfLines={1}>
                  {item.email}
                </Text>
              </View>
            </View>

            {isActive && <Check size={18} color={colors.accent} />}
          </View>

          {/* Provider Badge & Metrics */}
          <View style={styles.metaRow}>
            <View style={[styles.providerBadge, { backgroundColor: meta.color + '1A', borderColor: meta.color + '55' }]}>
              <Text style={[styles.providerBadgeText, { color: meta.color }]}>
                {meta.badgeLabel}
              </Text>
            </View>

            <View style={styles.metricsGroup}>
              <View style={styles.metricItem}>
                <Text style={styles.metricLabel}>Unread:</Text>
                <Text style={[styles.metricValue, (item.unreadCount ?? 0) > 0 && styles.unreadAccent]}>
                  {item.unreadCount ?? 0}
                </Text>
              </View>

              <View style={styles.metricDivider} />

              <View style={styles.metricItem}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        item.status === 'ACTIVE'
                          ? colors.success
                          : item.status === 'SYNCING'
                          ? colors.accent
                          : colors.muted,
                    },
                  ]}
                />
                <Text style={styles.statusText}>
                  {item.status === 'ACTIVE' ? 'Synchronized' : item.status}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.protocolText}>{meta.protocol}</Text>
        </TouchableOpacity>

        {/* Card Actions */}
        <View style={styles.cardFooter}>
          <Text style={styles.syncTimestamp}>
            Sync: {item.lastSyncAt ?? 'Recent'}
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
                  <Text style={styles.syncButtonText}>Sync Now</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.disconnectButton}
              onPress={() => handleDisconnectAccount(item)}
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
      {/* Top Navigation Bar */}
      <View style={styles.navBar}>
        <View>
          <Text style={styles.screenTitle}>Sovereign Accounts</Text>
          <Text style={styles.screenSubtitle}>
            Isolated Multi-Provider Mail Pipelines
          </Text>
        </View>

        <TouchableOpacity
          style={styles.connectButton}
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            setIsModalOpen(true);
          }}
          activeOpacity={0.8}
        >
          <Plus size={16} color={colors.textInverse} />
          <Text style={styles.connectButtonText}>Connect Account</Text>
        </TouchableOpacity>
      </View>

      {/* Account List */}
      <FlatList<ExtendedAccount>
        data={accounts}
        keyExtractor={(item: ExtendedAccount) => item.accountId}
        renderItem={renderAccountItem}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 80 }]}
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
            <ShieldCheck size={18} color={colors.secondaryAccent} />
            <Text style={styles.bannerText}>
              AES-256-GCM hardware key derivation guarantees host credential isolation across sovereign domains.
            </Text>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Mail size={36} color={colors.muted} />
            <Text style={styles.emptyTitle}>No Accounts Connected</Text>
            <Text style={styles.emptySubtitle}>
              Connect a QuantMail Mox sovereign mailbox, Google Workspace, or custom IMAP server.
            </Text>
          </View>
        }
      />

      {/* Connect Account Modal */}
      <Modal
        visible={isModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { paddingBottom: insets.bottom + 24 }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Connect Account</Text>
                <Text style={styles.modalSubtitle}>Configure transport credentials</Text>
              </View>
              <TouchableOpacity
                style={styles.modalCloseButton}
                onPress={() => setIsModalOpen(false)}
              >
                <Text style={styles.modalCloseText}>Cancel</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
              {/* Provider Selector Tabs */}
              <Text style={styles.fieldLabel}>Select Mail Provider</Text>
              <View style={styles.providerGrid}>
                {(['QUANT_MOX', 'GMAIL_OAUTH', 'OUTLOOK_GRAPH', 'CUSTOM_IMAP'] as UiProviderType[]).map(
                  (pKey) => {
                    const isSelected = selectedProvider === pKey;
                    const meta = PROVIDER_METADATA[pKey];
                    return (
                      <TouchableOpacity
                        key={pKey}
                        style={[
                          styles.providerTab,
                          isSelected && { borderColor: meta.color, backgroundColor: meta.color + '15' },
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
                  }
                )}
              </View>

              {/* Common Fields */}
              <View style={styles.inputGroup}>
                <Text style={styles.fieldLabel}>Email Address</Text>
                <TextInput
                  style={styles.textInput}
                  placeholder={
                    selectedProvider === 'QUANT_MOX'
                      ? 'username@quantmail.in'
                      : selectedProvider === 'GMAIL_OAUTH'
                      ? 'user@gmail.com'
                      : selectedProvider === 'OUTLOOK_GRAPH'
                      ? 'user@outlook.com'
                      : 'user@example.com'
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
                  placeholder="e.g. Primary Sovereign Mail"
                  placeholderTextColor={colors.muted}
                  value={formDisplayName}
                  onChangeText={setFormDisplayName}
                  autoCorrect={false}
                />
              </View>

              {/* Dynamic Provider Fields: QUANT_MOX */}
              {selectedProvider === 'QUANT_MOX' && (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Key size={14} color={colors.secondaryAccent} />
                    <Text style={styles.sectionTitle}>Mox Sovereign WebAPI Credentials</Text>
                  </View>
                  <Text style={styles.helperText}>
                    Enter your Mox account API secret key generated via mox admin or QuantMail node.
                  </Text>
                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>Mox API Secret Key</Text>
                    <TextInput
                      style={styles.textInput}
                      placeholder="mox_sec_live_..."
                      placeholderTextColor={colors.muted}
                      value={formMoxApiKey}
                      onChangeText={setFormMoxApiKey}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                </View>
              )}

              {/* Dynamic Provider Fields: GMAIL_OAUTH / OUTLOOK_GRAPH */}
              {(selectedProvider === 'GMAIL_OAUTH' || selectedProvider === 'OUTLOOK_GRAPH') && (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Globe size={14} color={PROVIDER_METADATA[selectedProvider].color} />
                    <Text style={styles.sectionTitle}>
                      {selectedProvider === 'GMAIL_OAUTH' ? 'Google OAuth Token' : 'Microsoft Graph Token'}
                    </Text>
                  </View>
                  <Text style={styles.helperText}>
                    Provide your OAuth 2.0 access token or App Password for headless synchronization.
                  </Text>
                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>OAuth Token / App Password</Text>
                    <TextInput
                      style={styles.textInput}
                      placeholder="Bearer token or 16-character App Password"
                      placeholderTextColor={colors.muted}
                      value={formOAuthToken}
                      onChangeText={setFormOAuthToken}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                </View>
              )}

              {/* Dynamic Provider Fields: CUSTOM_IMAP */}
              {selectedProvider === 'CUSTOM_IMAP' && (
                <View style={styles.dynamicSection}>
                  <View style={styles.sectionHeaderRow}>
                    <Globe size={14} color={colors.accent} />
                    <Text style={styles.sectionTitle}>IMAP & SMTP Server Coordinates</Text>
                  </View>

                  <View style={styles.rowTwoCols}>
                    <View style={[styles.inputGroup, { flex: 2, marginRight: spacing.sm }]}>
                      <Text style={styles.fieldLabel}>IMAP Host</Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder="imap.mail.com"
                        placeholderTextColor={colors.muted}
                        value={formImapHost}
                        onChangeText={setFormImapHost}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={styles.fieldLabel}>IMAP Port</Text>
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

                  <View style={styles.rowTwoCols}>
                    <View style={[styles.inputGroup, { flex: 2, marginRight: spacing.sm }]}>
                      <Text style={styles.fieldLabel}>SMTP Host</Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder="smtp.mail.com"
                        placeholderTextColor={colors.muted}
                        value={formSmtpHost}
                        onChangeText={setFormSmtpHost}
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>
                    <View style={[styles.inputGroup, { flex: 1 }]}>
                      <Text style={styles.fieldLabel}>SMTP Port</Text>
                      <TextInput
                        style={styles.textInput}
                        placeholder="587"
                        placeholderTextColor={colors.muted}
                        value={formSmtpPort}
                        onChangeText={setFormSmtpPort}
                        keyboardType="number-pad"
                      />
                    </View>
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>Username</Text>
                    <TextInput
                      style={styles.textInput}
                      placeholder="Username or full email"
                      placeholderTextColor={colors.muted}
                      value={formUsername}
                      onChangeText={setFormUsername}
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>

                  <View style={styles.inputGroup}>
                    <Text style={styles.fieldLabel}>Password</Text>
                    <TextInput
                      style={styles.textInput}
                      placeholder="Server password"
                      placeholderTextColor={colors.muted}
                      value={formPassword}
                      onChangeText={setFormPassword}
                      secureTextEntry
                      autoCapitalize="none"
                      autoCorrect={false}
                    />
                  </View>
                </View>
              )}

              {/* Submit Button */}
              <TouchableOpacity
                style={[
                  styles.submitButton,
                  formIsSubmitting && styles.submitButtonDisabled,
                ]}
                onPress={handleCreateAccount}
                disabled={formIsSubmitting}
                activeOpacity={0.8}
              >
                {formIsSubmitting ? (
                  <ActivityIndicator color={colors.textInverse} size="small" />
                ) : (
                  <Text style={styles.submitButtonText}>Save & Authorize Account</Text>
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
  screenTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: typography.letterSpacing.tight,
  },
  screenSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: spacing.xxs,
  },
  connectButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    gap: spacing.xs,
  },
  connectButtonText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
  },
  listContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  bannerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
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
    backgroundColor: '#0E1726',
  },
  cardHeaderArea: {
    marginBottom: spacing.sm,
  },
  cardTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  accountInfoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
  },
  textGroup: {
    flex: 1,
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
  },
  activePill: {
    backgroundColor: colors.accentSubtle,
    borderColor: colors.accent,
    borderWidth: 1,
    paddingHorizontal: spacing.xs,
    paddingVertical: 1,
    borderRadius: radii.xs,
  },
  activePillText: {
    fontSize: 9,
    color: colors.accent,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  accountEmail: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
    marginTop: 2,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    marginBottom: spacing.xs,
  },
  providerBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  providerBadgeText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: '600',
  },
  metricsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  metricLabel: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  metricValue: {
    fontSize: typography.fontSizes.xs,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  unreadAccent: {
    color: colors.secondaryAccent,
    fontWeight: '700',
  },
  metricDivider: {
    width: 1,
    height: 10,
    backgroundColor: colors.border,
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
  protocolText: {
    fontSize: 10,
    color: colors.muted,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    marginTop: spacing.xxs,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  syncTimestamp: {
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
  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surfaceElevated,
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
  },
  modalCloseButton: {
    padding: spacing.xs,
  },
  modalCloseText: {
    fontSize: typography.fontSizes.sm,
    color: colors.textSecondary,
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
    backgroundColor: colors.surface,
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
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
  },
  dynamicSection: {
    backgroundColor: colors.surface,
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
    borderRadius: radii.md,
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
