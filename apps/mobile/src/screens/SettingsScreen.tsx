/**
 * QuantMail Sovereign Mobile Client - SettingsScreen
 * Notion Mail iOS parity settings grouped by:
 *   Account, Mail, Swipe actions, Notifications, Feedback, About/version, Log out.
 * Real API & storage only. Strict Obsidian palette and zero emojis.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import {
  Bell,
  Check,
  FileText,
  HelpCircle,
  Info,
  Mail,
  Moon,
  Plus,
  Server,
  ShieldCheck,
  Sliders,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Account } from '../types';
import { apiClient, UserProfile } from '../lib/api-client';
import { storage } from '../lib/storage';
import { avatarColor, errorMessage, initialsFor } from '../lib/mail-utils';
import {
  ObsidianSwitch,
  SettingsRow,
  SettingsSection,
} from '../components/settings/SettingsPrimitives';
import {
  DEFAULT_SWIPE_PREFS,
  getSwipeActionLabel,
  loadSwipePrefs,
  SwipePrefs,
  SwipeSettingsModal,
} from '../components/settings/SwipeSettingsModal';
import {
  APP_VERSION_LABEL,
  FeedbackSheetModal,
} from '../components/settings/FeedbackSheetModal';
import { DisconnectModal } from '../components/settings/DisconnectModal';
import { AccountScreen } from './AccountScreen';

const NOTIFICATION_PREFS_KEY = 'quantmail.notificationPrefs';
const SIGNATURE_PREFS_KEY = 'quantmail.signaturePrefs';
const THEME_PREF_KEY = 'quantmail.themePref';

type ObsidianThemeChoice = 'OBSIDIAN_PURE' | 'INDUSTRIAL_DIM';

interface NotificationPrefs {
  pushEnabled: boolean;
  primaryOnly: boolean;
  securityAlerts: boolean;
}

interface SignaturePrefs {
  defaultSignatureEnabled: boolean;
  perAccount: Record<string, string>;
}

const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  pushEnabled: true,
  primaryOnly: true,
  securityAlerts: true,
};

const DEFAULT_SIGNATURE_PREFS: SignaturePrefs = {
  defaultSignatureEnabled: true,
  perAccount: {},
};

export const SettingsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  // Real data state
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Persisted preferences
  const [swipePrefs, setSwipePrefs] = useState<SwipePrefs>(DEFAULT_SWIPE_PREFS);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPrefs>(
    DEFAULT_NOTIFICATION_PREFS
  );
  const [signaturePrefs, setSignaturePrefs] = useState<SignaturePrefs>(DEFAULT_SIGNATURE_PREFS);
  const [themeChoice, setThemeChoice] = useState<ObsidianThemeChoice>('OBSIDIAN_PURE');
  const [customServerUrl, setCustomServerUrl] = useState<string>('');
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  // Modals (in-file modals where navigation routes do not exist)
  const [swipeModalOpen, setSwipeModalOpen] = useState(false);
  const [feedbackModalOpen, setFeedbackModalOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalStartConnect, setAccountModalStartConnect] = useState(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [themeModalOpen, setThemeModalOpen] = useState(false);

  // Disconnect confirmation state
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);

  // Signature draft
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [signatureDraft, setSignatureDraft] = useState<string>('');

  const loadSettingsState = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    try {
      const [storedActiveId, storedSwipe, rawNotif, rawSig, rawTheme, savedUrl] =
        await Promise.all([
          storage.getActiveAccountId(),
          loadSwipePrefs(),
          storage.getItem(NOTIFICATION_PREFS_KEY),
          storage.getItem(SIGNATURE_PREFS_KEY),
          storage.getItem(THEME_PREF_KEY),
          storage.getCustomServerUrl(),
        ]);

      setSwipePrefs(storedSwipe);
      if (savedUrl) setCustomServerUrl(savedUrl);
      if (rawTheme === 'OBSIDIAN_PURE' || rawTheme === 'INDUSTRIAL_DIM') {
        setThemeChoice(rawTheme);
      }

      if (rawNotif) {
        try {
          setNotificationPrefs({ ...DEFAULT_NOTIFICATION_PREFS, ...JSON.parse(rawNotif) });
        } catch {
          // Keep defaults
        }
      }
      if (rawSig) {
        try {
          setSignaturePrefs({ ...DEFAULT_SIGNATURE_PREFS, ...JSON.parse(rawSig) });
        } catch {
          // Keep defaults
        }
      }

      const [remoteAccounts, me] = await Promise.all([
        apiClient.getAccounts().catch(async () => storage.getAccounts()),
        apiClient.getMe().catch(() => null),
      ]);

      setAccounts(remoteAccounts);
      if (remoteAccounts.length > 0) {
        await storage.saveAccounts(remoteAccounts);
      }
      setUserProfile(me);

      const resolvedActive =
        (storedActiveId && remoteAccounts.some((a) => a.accountId === storedActiveId)
          ? storedActiveId
          : remoteAccounts[0]?.accountId) || null;
      setActiveAccountId(resolvedActive);
    } finally {
      if (isInitial) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettingsState(true);
  }, [loadSettingsState]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await loadSettingsState(false);
    setRefreshing(false);
  };

  const activeAccount =
    accounts.find((a) => a.accountId === activeAccountId) || accounts[0] || null;

  const profileName =
    activeAccount?.displayName || userProfile?.displayName || 'QuantMail Account';
  const profileEmail =
    activeAccount?.email || userProfile?.email || 'No connected address';
  const profileInitials = initialsFor(
    activeAccount?.displayName || activeAccount?.email || userProfile?.email || 'QM'
  );
  const profileBadgeColor = avatarColor(profileEmail);

  const persistNotificationPrefs = async (next: NotificationPrefs) => {
    setNotificationPrefs(next);
    await storage.setItem(NOTIFICATION_PREFS_KEY, JSON.stringify(next));
  };

  const persistSignaturePrefs = async (next: SignaturePrefs) => {
    setSignaturePrefs(next);
    await storage.setItem(SIGNATURE_PREFS_KEY, JSON.stringify(next));
  };

  const handleToggleDefaultSignature = async (enabled: boolean) => {
    await Haptics.selectionAsync();
    await persistSignaturePrefs({
      ...signaturePrefs,
      defaultSignatureEnabled: enabled,
    });
  };

  const openSignatureEditor = () => {
    const targetAccId = activeAccount?.accountId || accounts[0]?.accountId || null;
    setEditingAccountId(targetAccId);
    setSignatureDraft(
      (targetAccId && signaturePrefs.perAccount[targetAccId]) ||
        'Sent from QuantMail'
    );
    setSignatureModalOpen(true);
  };

  const handleSaveSignatureDraft = async () => {
    if (!editingAccountId) return;
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await persistSignaturePrefs({
      ...signaturePrefs,
      perAccount: {
        ...signaturePrefs.perAccount,
        [editingAccountId]: signatureDraft,
      },
    });
    setSignatureModalOpen(false);
  };

  const handleSelectTheme = async (choice: ObsidianThemeChoice) => {
    await Haptics.selectionAsync();
    setThemeChoice(choice);
    await storage.setItem(THEME_PREF_KEY, choice);
    setThemeModalOpen(false);
  };

  const handleSaveServerUrl = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const cleaned = customServerUrl.trim();
      await storage.setCustomServerUrl(cleaned || null);
      apiClient.setBaseUrl(cleaned || null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        'Server Endpoint Saved',
        cleaned
          ? `Requests will route to ${cleaned}`
          : 'Reverted to default loopback routing.'
      );
    } catch {
      Alert.alert('Storage Error', 'Could not persist server endpoint.');
    }
  };

  const handlePingHealth = async () => {
    setCheckingHealth(true);
    setHealthStatus(null);
    try {
      const res = await apiClient.checkHealth();
      setHealthStatus(`Healthy: ${res.status} (v${res.version})`);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setHealthStatus(`Error: ${errorMessage(err)}`);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleConfirmDisconnectActive = async () => {
    if (!activeAccount) return;
    setIsDisconnecting(true);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);

    try {
      await apiClient.deleteAccount(activeAccount.accountId);
      const remaining = accounts.filter((a) => a.accountId !== activeAccount.accountId);
      setAccounts(remaining);
      await storage.saveAccounts(remaining);
      const nextActive = remaining[0] || null;
      setActiveAccountId(nextActive?.accountId || null);
      await storage.setActiveAccountId(nextActive?.accountId || null);
      setDisconnectOpen(false);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      setDisconnectOpen(false);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert('Disconnect Failed', errorMessage(err));
    } finally {
      setIsDisconnecting(false);
    }
  };

  const handleLogOut = () => {
    Alert.alert(
      'Log out of QuantMail?',
      'Your local session token and profile will be cleared from this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Log out',
          style: 'destructive',
          onPress: async () => {
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            apiClient.setAuthToken(null);
            await storage.removeUserProfile();
            await storage.setActiveAccountId(null);
            await storage.removeAuthToken();
          },
        },
      ]
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Top Bar */}
      <View style={styles.navBar}>
        <Text style={styles.navTitle}>Settings</Text>
        <TouchableOpacity
          style={styles.switchAddressPill}
          onPress={() => {
            Haptics.selectionAsync();
            setAccountModalStartConnect(false);
            setAccountModalOpen(true);
          }}
          activeOpacity={0.75}
        >
          <User size={13} color={colors.accent} />
          <Text style={styles.switchAddressPillText}>Switch address</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 96 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
          />
        }
      >
        {/* Profile Header matching Notion Mail iOS settings-02 */}
        <View style={styles.profileHero}>
          <View style={[styles.heroAvatar, { backgroundColor: profileBadgeColor }]}>
            <Text style={styles.heroAvatarText}>{profileInitials}</Text>
          </View>
          <Text style={styles.heroName} numberOfLines={1}>
            {profileName}
          </Text>
          <Text style={styles.heroEmail} numberOfLines={1}>
            {profileEmail}
          </Text>
          {loading ? (
            <ActivityIndicator size="small" color={colors.accent} style={{ marginTop: spacing.xs }} />
          ) : null}
        </View>

        {/* 1. Account */}
        <SettingsSection title="Account">
          <SettingsRow
            icon={<User size={16} color={colors.accent} />}
            label="Connected addresses"
            subtitle={activeAccount ? activeAccount.email : 'Manage and switch accounts'}
            value={`${accounts.length}`}
            showChevron
            onPress={() => {
              Haptics.selectionAsync();
              setAccountModalStartConnect(false);
              setAccountModalOpen(true);
            }}
          />
          <SettingsRow
            icon={<Plus size={16} color={colors.success} />}
            label="Connect another address"
            subtitle="Sovereign, Gmail, Outlook, or IMAP"
            showChevron
            onPress={() => {
              Haptics.selectionAsync();
              setAccountModalStartConnect(true);
              setAccountModalOpen(true);
            }}
          />
          <SettingsRow
            icon={<Trash2 size={16} color={colors.danger} />}
            label="Disconnect address"
            subtitle={activeAccount ? activeAccount.email : 'No active address selected'}
            destructive
            disabled={!activeAccount}
            isLast
            onPress={() => {
              if (!activeAccount) return;
              Haptics.selectionAsync();
              setDisconnectOpen(true);
            }}
          />
        </SettingsSection>

        {/* 2. Mail */}
        <SettingsSection title="Mail">
          <SettingsRow
            icon={<Mail size={16} color={colors.secondaryAccent} />}
            label="Default signature"
            subtitle='Include "Sent from QuantMail" in emails'
            rightElement={
              <ObsidianSwitch
                value={signaturePrefs.defaultSignatureEnabled}
                onValueChange={handleToggleDefaultSignature}
              />
            }
          />
          <SettingsRow
            icon={<FileText size={16} color={colors.textSecondary} />}
            label="Custom account signature"
            subtitle={
              activeAccount && signaturePrefs.perAccount[activeAccount.accountId]
                ? signaturePrefs.perAccount[activeAccount.accountId]
                : 'Edit signature per connected address'
            }
            showChevron
            onPress={openSignatureEditor}
          />
          <SettingsRow
            icon={<Moon size={16} color={colors.accent} />}
            label="Theme"
            value={themeChoice === 'OBSIDIAN_PURE' ? 'Obsidian' : 'Dim'}
            showChevron
            onPress={() => {
              Haptics.selectionAsync();
              setThemeModalOpen(true);
            }}
          />
          <SettingsRow
            icon={<Users size={16} color={colors.accent} />}
            label="Contacts & VIP directory"
            showChevron
            onPress={() => navigation.navigate('Contacts')}
          />
          <SettingsRow
            icon={<FileText size={16} color={colors.secondaryAccent} />}
            label="Templates & snippets"
            showChevron
            onPress={() => navigation.navigate('Templates')}
          />
          <SettingsRow
            icon={<Server size={16} color={colors.muted} />}
            label="Server endpoint"
            value={customServerUrl ? 'Custom' : 'Default'}
            showChevron
            isLast
            onPress={() => {
              Haptics.selectionAsync();
              setServerModalOpen(true);
            }}
          />
        </SettingsSection>

        {/* 3. Swipe actions */}
        <SettingsSection title="Swipe actions">
          <SettingsRow
            icon={<Sliders size={16} color={colors.accent} />}
            label="Swipe settings"
            subtitle={`Left: ${getSwipeActionLabel(swipePrefs.left)}  •  Right: ${getSwipeActionLabel(swipePrefs.right)}`}
            showChevron
            isLast
            onPress={() => {
              Haptics.selectionAsync();
              setSwipeModalOpen(true);
            }}
          />
        </SettingsSection>

        {/* 4. Notifications */}
        <SettingsSection title="Notifications">
          <SettingsRow
            icon={<Bell size={16} color={colors.secondaryAccent} />}
            label="Notifications"
            subtitle={
              notificationPrefs.pushEnabled
                ? notificationPrefs.primaryOnly
                  ? 'Primary inbox & security alerts'
                  : 'All incoming messages'
                : 'Muted'
            }
            value={notificationPrefs.pushEnabled ? 'On' : 'Off'}
            showChevron
            isLast
            onPress={() => {
              Haptics.selectionAsync();
              setNotificationsModalOpen(true);
            }}
          />
        </SettingsSection>

        {/* 5. Feedback */}
        <SettingsSection title="Feedback">
          <SettingsRow
            icon={<HelpCircle size={16} color={colors.accent} />}
            label="Support & feedback"
            subtitle="Send feedback email to feedback@quantmail.in"
            showChevron
            isLast
            onPress={() => {
              Haptics.selectionAsync();
              setFeedbackModalOpen(true);
            }}
          />
        </SettingsSection>

        {/* 6. About / Version */}
        <SettingsSection title="About">
          <SettingsRow
            icon={<Info size={16} color={colors.muted} />}
            label="QuantMail Mobile"
            subtitle="Sovereign Mail Engine • RFC 5322 • Zero Trackers"
            value={`v${APP_VERSION_LABEL}`}
          />
          <SettingsRow
            icon={<ShieldCheck size={16} color={colors.success} />}
            label="Security vault"
            subtitle="AES-256-GCM credentials • Local FTS5 index"
            value="Active"
            isLast
          />
        </SettingsSection>

        {/* 7. Log out */}
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={handleLogOut}
          activeOpacity={0.75}
        >
          <Text style={styles.logoutButtonText}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* In-file Swipe Settings Sub-screen Modal (no SwipeSettings route in navigation) */}
      <SwipeSettingsModal
        visible={swipeModalOpen}
        initialPrefs={swipePrefs}
        onClose={() => setSwipeModalOpen(false)}
        onSave={(next) => setSwipePrefs(next)}
      />

      {/* In-file Feedback Sheet Modal */}
      <FeedbackSheetModal
        visible={feedbackModalOpen}
        accounts={accounts}
        activeAccount={activeAccount}
        userProfile={userProfile}
        onClose={() => setFeedbackModalOpen(false)}
      />

      {/* In-file Account Switcher & Manager Modal (no Accounts route in navigation) */}
      <Modal
        visible={accountModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => {
          setAccountModalOpen(false);
          loadSettingsState(false);
        }}
      >
        <AccountScreen
          initialOpenConnect={accountModalStartConnect}
          onClose={() => {
            setAccountModalOpen(false);
            loadSettingsState(false);
          }}
          onAccountChanged={(acc) => {
            setActiveAccountId(acc?.accountId || null);
            loadSettingsState(false);
          }}
        />
      </Modal>

      {/* Disconnect Active Address Modal */}
      <DisconnectModal
        visible={disconnectOpen}
        email={activeAccount?.email || ''}
        isDisconnecting={isDisconnecting}
        onCancel={() => setDisconnectOpen(false)}
        onConfirm={handleConfirmDisconnectActive}
      />

      {/* Notifications Preferences Modal */}
      <Modal
        visible={notificationsModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setNotificationsModalOpen(false)}
      >
        <View style={[styles.subModalContainer, { paddingTop: insets.top }]}>
          <View style={styles.subModalHeader}>
            <TouchableOpacity
              style={styles.subModalCloseBtn}
              onPress={() => setNotificationsModalOpen(false)}
            >
              <X size={18} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.subModalTitle}>Notifications</Text>
            <View style={styles.subModalSpacer} />
          </View>

          <ScrollView contentContainerStyle={styles.subModalBody}>
            <SettingsSection
              title="Alert Preferences"
              footer="Notification preferences are stored locally on this device."
            >
              <SettingsRow
                icon={<Bell size={16} color={colors.accent} />}
                label="Push notifications"
                subtitle="Enable alerts for incoming mail"
                rightElement={
                  <ObsidianSwitch
                    value={notificationPrefs.pushEnabled}
                    onValueChange={(val) => {
                      Haptics.selectionAsync();
                      persistNotificationPrefs({ ...notificationPrefs, pushEnabled: val });
                    }}
                  />
                }
              />
              <SettingsRow
                icon={<Mail size={16} color={colors.success} />}
                label="Primary inbox only"
                subtitle="Mute promotional and forum updates"
                disabled={!notificationPrefs.pushEnabled}
                rightElement={
                  <ObsidianSwitch
                    value={notificationPrefs.primaryOnly}
                    disabled={!notificationPrefs.pushEnabled}
                    onValueChange={(val) => {
                      Haptics.selectionAsync();
                      persistNotificationPrefs({ ...notificationPrefs, primaryOnly: val });
                    }}
                  />
                }
              />
              <SettingsRow
                icon={<ShieldCheck size={16} color={colors.danger} />}
                label="Security & phishing alerts"
                subtitle="Immediate warning on high-risk mail"
                isLast
                disabled={!notificationPrefs.pushEnabled}
                rightElement={
                  <ObsidianSwitch
                    value={notificationPrefs.securityAlerts}
                    disabled={!notificationPrefs.pushEnabled}
                    onValueChange={(val) => {
                      Haptics.selectionAsync();
                      persistNotificationPrefs({ ...notificationPrefs, securityAlerts: val });
                    }}
                  />
                }
              />
            </SettingsSection>
          </ScrollView>
        </View>
      </Modal>

      {/* Custom Signature Editor Modal */}
      <Modal
        visible={signatureModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setSignatureModalOpen(false)}
      >
        <View style={[styles.subModalContainer, { paddingTop: insets.top }]}>
          <View style={styles.subModalHeader}>
            <TouchableOpacity
              style={styles.subModalCloseBtn}
              onPress={() => setSignatureModalOpen(false)}
            >
              <X size={18} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.subModalTitle}>Account Signature</Text>
            <TouchableOpacity
              style={styles.saveTextBtn}
              onPress={handleSaveSignatureDraft}
              disabled={!editingAccountId}
            >
              <Text style={styles.saveTextBtnLabel}>Save</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={styles.subModalBody}>
            {accounts.length === 0 ? (
              <Text style={styles.emptyHelper}>
                Connect an account first to configure per-address signatures.
              </Text>
            ) : (
              <>
                <View style={styles.chipsRow}>
                  {accounts.map((acc) => {
                    const selected = acc.accountId === editingAccountId;
                    return (
                      <TouchableOpacity
                        key={acc.accountId}
                        style={[styles.accountChip, selected && styles.accountChipSelected]}
                        onPress={() => {
                          Haptics.selectionAsync();
                          setEditingAccountId(acc.accountId);
                          setSignatureDraft(
                            signaturePrefs.perAccount[acc.accountId] || 'Sent from QuantMail'
                          );
                        }}
                      >
                        <Text
                          style={[
                            styles.accountChipText,
                            selected && styles.accountChipTextSelected,
                          ]}
                        >
                          {acc.email}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <TextInput
                  style={styles.signatureInput}
                  value={signatureDraft}
                  onChangeText={setSignatureDraft}
                  multiline
                  numberOfLines={5}
                  placeholder="Enter email signature..."
                  placeholderTextColor={colors.muted}
                  textAlignVertical="top"
                />
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Theme Selector Modal */}
      <Modal
        visible={themeModalOpen}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setThemeModalOpen(false)}
      >
        <View style={styles.sheetOverlay}>
          <View style={[styles.sheetCard, { paddingBottom: insets.bottom + 20 }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Theme</Text>
              <TouchableOpacity onPress={() => setThemeModalOpen(false)}>
                <X size={18} color={colors.muted} />
              </TouchableOpacity>
            </View>

            {(
              [
                {
                  id: 'OBSIDIAN_PURE',
                  label: 'Obsidian Pure',
                  desc: 'True #000000 OLED dark surface',
                  swatch: '#000000',
                },
                {
                  id: 'INDUSTRIAL_DIM',
                  label: 'Industrial Dim',
                  desc: 'High-contrast #16181C slate surface',
                  swatch: '#16181C',
                },
              ] as Array<{ id: ObsidianThemeChoice; label: string; desc: string; swatch: string }>
            ).map((opt) => {
              const selected = themeChoice === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  style={[styles.themeOptionRow, selected && styles.themeOptionRowActive]}
                  onPress={() => handleSelectTheme(opt.id)}
                >
                  <View style={[styles.themeSwatch, { backgroundColor: opt.swatch }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.themeOptionTitle}>{opt.label}</Text>
                    <Text style={styles.themeOptionDesc}>{opt.desc}</Text>
                  </View>
                  {selected ? <Check size={18} color={colors.accent} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </Modal>

      {/* Server Endpoint Configuration Modal */}
      <Modal
        visible={serverModalOpen}
        animationType="slide"
        transparent={false}
        onRequestClose={() => setServerModalOpen(false)}
      >
        <View style={[styles.subModalContainer, { paddingTop: insets.top }]}>
          <View style={styles.subModalHeader}>
            <TouchableOpacity
              style={styles.subModalCloseBtn}
              onPress={() => setServerModalOpen(false)}
            >
              <X size={18} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.subModalTitle}>Server Endpoint</Text>
            <View style={styles.subModalSpacer} />
          </View>

          <ScrollView contentContainerStyle={styles.subModalBody}>
            <Text style={styles.fieldLabel}>Custom QuantMail Backend URL</Text>
            <TextInput
              style={styles.urlInput}
              value={customServerUrl}
              onChangeText={setCustomServerUrl}
              placeholder={
                Platform.OS === 'android'
                  ? 'http://10.0.2.2:4200 (Default)'
                  : 'http://localhost:4200 (Default)'
              }
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={styles.serverButtonsRow}>
              <TouchableOpacity
                style={styles.secondaryActionBtn}
                onPress={handlePingHealth}
                disabled={checkingHealth}
              >
                {checkingHealth ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Text style={styles.secondaryActionText}>Ping Health</Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.primaryActionBtn}
                onPress={handleSaveServerUrl}
              >
                <Text style={styles.primaryActionText}>Save URL</Text>
              </TouchableOpacity>
            </View>

            {healthStatus ? (
              <View style={styles.healthBox}>
                <Text style={styles.healthText}>{healthStatus}</Text>
              </View>
            ) : null}
          </ScrollView>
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
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  navTitle: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
    letterSpacing: typography.letterSpacing.tight,
  },
  switchAddressPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  switchAddressPillText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.lg,
  },
  profileHero: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  heroAvatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  heroAvatarText: {
    fontSize: typography.fontSizes.xl,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  heroName: {
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  heroEmail: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    marginTop: 2,
  },
  logoutButton: {
    marginTop: spacing.xs,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutButtonText: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
    color: colors.danger,
  },
  subModalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  subModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  subModalCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  subModalTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  subModalSpacer: {
    width: 38,
  },
  subModalBody: {
    padding: spacing.base,
  },
  saveTextBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    backgroundColor: colors.accent,
    borderRadius: radii.full,
  },
  saveTextBtnLabel: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  emptyHelper: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    textAlign: 'center',
    marginTop: spacing.xl,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  accountChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  accountChipSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  accountChipText: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  accountChipTextSelected: {
    color: colors.accent,
    fontWeight: typography.fontWeights.bold,
  },
  signatureInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.md,
    minHeight: 120,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.base,
    gap: spacing.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  sheetTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  themeOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  themeOptionRowActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  themeSwatch: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  themeOptionTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  themeOptionDesc: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 1,
  },
  fieldLabel: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  urlInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  serverButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  secondaryActionBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.full,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  primaryActionBtn: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: radii.full,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: colors.textInverse,
  },
  healthBox: {
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  healthText: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
  },
});
