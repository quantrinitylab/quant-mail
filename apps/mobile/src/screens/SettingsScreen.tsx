/**
 * QuantMail Sovereign Mobile Client - SettingsScreen
 * Unified configuration for Sovereign QuantMail:
 *  - Email Signatures per account
 *  - Swipe Action configuration (Left swipe: Trash vs Archive, Right swipe: Read vs Flag)
 *  - Theme mode (Dark / Dim / Light)
 *  - Notifications toggle
 *  - About QuantMail v3.0 Sovereign Platform
 * Strict zero-emoji UI with Obsidian high-contrast theme.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  StyleSheet,
  Alert,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import {
  Sliders,
  Mail,
  ShieldCheck,
  Moon,
  Sun,
  Bell,
  Trash2,
  Archive,
  Star,
  Check,
  ChevronRight,
  Info,
  Server,
  Users,
  FileText,
} from 'lucide-react-native';
import { colors } from '../theme/colors';
import { spacing, radii, typography, cardStyles } from '../theme/spacing';
import { storage } from '../lib/storage';

export type SwipeLeftAction = 'TRASH' | 'ARCHIVE';
export type SwipeRightAction = 'MARK_READ' | 'FLAG';
export type ThemeMode = 'DARK' | 'DIM' | 'LIGHT';

interface AccountSignature {
  accountId: string;
  email: string;
  signature: string;
}

export const SettingsScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  // Settings State
  const [swipeLeft, setSwipeLeft] = useState<SwipeLeftAction>('TRASH');
  const [swipeRight, setSwipeRight] = useState<SwipeRightAction>('MARK_READ');
  const [themeMode, setThemeMode] = useState<ThemeMode>('DARK');
  const [notificationsEnabled, setNotificationsEnabled] = useState<boolean>(true);
  const [customServerUrl, setCustomServerUrl] = useState<string>('');

  // Per-account signatures
  const [signatures, setSignatures] = useState<AccountSignature[]>([
    {
      accountId: 'acc-mox-01',
      email: 'alice@quantmail.in',
      signature: 'Sent from my Sovereign QuantMail Node',
    },
    {
      accountId: 'acc-gmail-02',
      email: 'alice.work@gmail.com',
      signature: 'Best regards,\nAlice | QuantOS Architecture',
    },
  ]);
  const [editingAccountId, setEditingAccountId] = useState<string>('acc-mox-01');

  useEffect(() => {
    (async () => {
      try {
        const savedUrl = await storage.getCustomServerUrl();
        if (savedUrl) setCustomServerUrl(savedUrl);
      } catch {
        // Fallback
      }
    })();
  }, []);

  const handleSaveSignature = async (accountId: string, newSig: string) => {
    setSignatures((prev) =>
      prev.map((s) => (s.accountId === accountId ? { ...s, signature: newSig } : s))
    );
  };

  const handleSaveServerUrl = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await storage.setCustomServerUrl(customServerUrl.trim() || null);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(
        'Server Endpoint Saved',
        customServerUrl.trim()
          ? `QuantMail will route requests to: ${customServerUrl.trim()}`
          : 'Reverted to default local loopback routing.'
      );
    } catch {
      Alert.alert('Storage Error', 'Could not persist custom server URL.');
    }
  };

  const currentSignatureObj =
    signatures.find((s) => s.accountId === editingAccountId) || signatures[0];

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.navBar}>
        <View style={styles.headerLeft}>
          <Sliders size={20} color={colors.accent} />
          <View>
            <Text style={styles.screenTitle}>Settings & Preferences</Text>
            <Text style={styles.screenSubtitle}>Sovereign Mail Engine & Client Configuration</Text>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 80 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Section 1: Email Signatures */}
        <View style={[cardStyles.obsidian, styles.sectionCard]}>
          <View style={styles.sectionTitleRow}>
            <Mail size={16} color={colors.secondaryAccent} />
            <Text style={styles.sectionTitle}>Account Signatures</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            Configure outbound plain-text and HTML signatures per sovereign identity
          </Text>

          {/* Account Selector Chips */}
          <View style={styles.accountChipsRow}>
            {signatures.map((sig) => {
              const isSelected = editingAccountId === sig.accountId;
              return (
                <TouchableOpacity
                  key={sig.accountId}
                  style={[
                    styles.accountChip,
                    isSelected && styles.accountChipSelected,
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setEditingAccountId(sig.accountId);
                  }}
                >
                  <Text
                    style={[
                      styles.accountChipText,
                      isSelected && styles.accountChipTextSelected,
                    ]}
                  >
                    {sig.email}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Signature Editor */}
          <View style={styles.signatureInputBox}>
            <TextInput
              style={styles.signatureTextInput}
              value={currentSignatureObj?.signature || ''}
              onChangeText={(text: string) => handleSaveSignature(editingAccountId, text)}
              multiline
              numberOfLines={3}
              placeholder="Enter signature..."
              placeholderTextColor={colors.muted}
            />
          </View>
        </View>

        {/* Section 2: Swipe Gestures */}
        <View style={[cardStyles.obsidian, styles.sectionCard]}>
          <View style={styles.sectionTitleRow}>
            <Sliders size={16} color={colors.accent} />
            <Text style={styles.sectionTitle}>Swipe Gesture Actions</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            Tune capacitive touch thresholds for inbox swipe physics
          </Text>

          {/* Left Swipe Configuration */}
          <View style={styles.settingRow}>
            <View style={styles.settingLabelGroup}>
              <Text style={styles.settingLabel}>Swipe Left Action</Text>
              <Text style={styles.settingDescription}>
                Drag item from right to left across the screen
              </Text>
            </View>

            <View style={styles.segmentContainer}>
              <TouchableOpacity
                style={[
                  styles.segmentOption,
                  swipeLeft === 'TRASH' && styles.segmentOptionSelected,
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSwipeLeft('TRASH');
                }}
              >
                <Trash2 size={13} color={swipeLeft === 'TRASH' ? colors.danger : colors.muted} />
                <Text
                  style={[
                    styles.segmentText,
                    swipeLeft === 'TRASH' && { color: colors.danger, fontWeight: '700' },
                  ]}
                >
                  Trash
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.segmentOption,
                  swipeLeft === 'ARCHIVE' && styles.segmentOptionSelected,
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSwipeLeft('ARCHIVE');
                }}
              >
                <Archive size={13} color={swipeLeft === 'ARCHIVE' ? colors.accent : colors.muted} />
                <Text
                  style={[
                    styles.segmentText,
                    swipeLeft === 'ARCHIVE' && { color: colors.accent, fontWeight: '700' },
                  ]}
                >
                  Archive
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.divider} />

          {/* Right Swipe Configuration */}
          <View style={styles.settingRow}>
            <View style={styles.settingLabelGroup}>
              <Text style={styles.settingLabel}>Swipe Right Action</Text>
              <Text style={styles.settingDescription}>
                Drag item from left to right across the screen
              </Text>
            </View>

            <View style={styles.segmentContainer}>
              <TouchableOpacity
                style={[
                  styles.segmentOption,
                  swipeRight === 'MARK_READ' && styles.segmentOptionSelected,
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSwipeRight('MARK_READ');
                }}
              >
                <Check size={13} color={swipeRight === 'MARK_READ' ? colors.success : colors.muted} />
                <Text
                  style={[
                    styles.segmentText,
                    swipeRight === 'MARK_READ' && { color: colors.success, fontWeight: '700' },
                  ]}
                >
                  Read
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.segmentOption,
                  swipeRight === 'FLAG' && styles.segmentOptionSelected,
                ]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setSwipeRight('FLAG');
                }}
              >
                <Star size={13} color={swipeRight === 'FLAG' ? colors.warning : colors.muted} />
                <Text
                  style={[
                    styles.segmentText,
                    swipeRight === 'FLAG' && { color: colors.warning, fontWeight: '700' },
                  ]}
                >
                  Flag
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>

        {/* Section 3: Visual Theme Mode */}
        <View style={[cardStyles.obsidian, styles.sectionCard]}>
          <View style={styles.sectionTitleRow}>
            <Moon size={16} color={colors.accent} />
            <Text style={styles.sectionTitle}>Appearance & Theme</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            High-contrast dark modes engineered for OLED battery efficiency
          </Text>

          <View style={styles.themeOptionsGrid}>
            {(
              [
                { id: 'DARK', label: 'Obsidian Pure', bg: '#000000', border: colors.border },
                { id: 'DIM', label: 'Industrial Dim', bg: '#16181C', border: colors.border },
                { id: 'LIGHT', label: 'Daylight Light', bg: '#FFFFFF', border: '#E5E7EB' },
              ] as Array<{ id: ThemeMode; label: string; bg: string; border: string }>
            ).map((th) => {
              const isSelected = themeMode === th.id;
              return (
                <TouchableOpacity
                  key={th.id}
                  style={[
                    styles.themeOptionCard,
                    isSelected && styles.themeOptionCardSelected,
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync();
                    setThemeMode(th.id);
                  }}
                >
                  <View style={[styles.themePreviewBox, { backgroundColor: th.bg, borderColor: th.border }]} />
                  <Text
                    style={[
                      styles.themeOptionLabel,
                      isSelected && { color: colors.accent, fontWeight: '700' },
                    ]}
                  >
                    {th.label}
                  </Text>
                  {isSelected && <Check size={14} color={colors.accent} />}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Section 4: Notifications & Server Coordinates */}
        <View style={[cardStyles.obsidian, styles.sectionCard]}>
          <View style={styles.sectionTitleRow}>
            <Bell size={16} color={colors.secondaryAccent} />
            <Text style={styles.sectionTitle}>Notifications & Node Relay</Text>
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingLabelGroup}>
              <Text style={styles.settingLabel}>Push Notifications</Text>
              <Text style={styles.settingDescription}>
                Receive alerts for VIP, Primary and Security threat emails
              </Text>
            </View>

            <TouchableOpacity
              style={[
                styles.togglePill,
                notificationsEnabled && styles.togglePillActive,
              ]}
              onPress={() => {
                Haptics.selectionAsync();
                setNotificationsEnabled(!notificationsEnabled);
              }}
            >
              <View
                style={[
                  styles.toggleDot,
                  notificationsEnabled && styles.toggleDotActive,
                ]}
              />
              <Text style={styles.toggleText}>
                {notificationsEnabled ? 'ON' : 'OFF'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.divider} />

          {/* Custom Server Endpoint */}
          <View style={styles.endpointBox}>
            <View style={styles.endpointHeader}>
              <Server size={14} color={colors.muted} />
              <Text style={styles.settingLabel}>Custom QuantMail Backend URL</Text>
            </View>
            <TextInput
              style={styles.endpointInput}
              value={customServerUrl}
              onChangeText={setCustomServerUrl}
              placeholder="http://10.0.2.2:4200 (Default)"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={styles.saveEndpointBtn}
              onPress={handleSaveServerUrl}
            >
              <Text style={styles.saveEndpointBtnText}>Save Server Coordinate</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Section 5: Workspace Directory & Templates */}
        <View style={[cardStyles.obsidian, styles.sectionCard]}>
          <View style={styles.sectionTitleRow}>
            <Users size={16} color={colors.accent} />
            <Text style={styles.sectionTitle}>Workspace Tools</Text>
          </View>
          <Text style={styles.sectionSubtitle}>
            Manage VIP contacts and reusable message templates
          </Text>

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => navigation.navigate('Contacts')}
            activeOpacity={0.8}
          >
            <View style={styles.settingLabelGroup}>
              <Text style={styles.settingLabel}>Contacts & VIP Directory</Text>
              <Text style={styles.settingDescription}>
                Search contacts, toggle VIP stars, and quick-compose
              </Text>
            </View>
            <ChevronRight size={16} color={colors.muted} />
          </TouchableOpacity>

          <View style={styles.divider} />

          <TouchableOpacity
            style={styles.settingRow}
            onPress={() => navigation.navigate('Templates')}
            activeOpacity={0.8}
          >
            <View style={styles.settingLabelGroup}>
              <Text style={styles.settingLabel}>Templates & Snippets</Text>
              <Text style={styles.settingDescription}>
                Copy or insert saved email snippets and quick replies
              </Text>
            </View>
            <ChevronRight size={16} color={colors.muted} />
          </TouchableOpacity>
        </View>

        {/* Section 6: Platform Manifest & About */}
        <View style={[cardStyles.obsidian, styles.aboutCard]}>
          <View style={styles.aboutHeader}>
            <ShieldCheck size={20} color={colors.secondaryAccent} />
            <View>
              <Text style={styles.aboutTitle}>QuantMail Sovereign Platform</Text>
              <Text style={styles.aboutVersion}>Version 3.0.0 (Build 2026.11.29)</Text>
            </View>
          </View>

          <Text style={styles.aboutDescription}>
            QuantMail is an enterprise sovereign email client built for QuantOS. Features complete RFC 5322 threading, Ed25519 Mox WebAPI, native Resend Developer APIs, SQLite FTS5 search indexing, and hardware AES-256-GCM credential vaulting.
          </Text>

          <View style={styles.aboutSpecsGrid}>
            <View style={styles.specItem}>
              <Text style={styles.specLabel}>Architecture</Text>
              <Text style={styles.specVal}>React Native 0.76 (Hermes)</Text>
            </View>
            <View style={styles.specItem}>
              <Text style={styles.specLabel}>Security</Text>
              <Text style={styles.specVal}>Zero Remote Trackers</Text>
            </View>
            <View style={styles.specItem}>
              <Text style={styles.specLabel}>Encryption</Text>
              <Text style={styles.specVal}>AES-256-GCM / Ed25519</Text>
            </View>
            <View style={styles.specItem}>
              <Text style={styles.specLabel}>License</Text>
              <Text style={styles.specVal}>MIT Sovereign Open Source</Text>
            </View>
          </View>
        </View>
      </ScrollView>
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
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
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
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.base,
    gap: spacing.md,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.base,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xxs,
  },
  sectionTitle: {
    fontSize: typography.fontSizes.base,
    fontWeight: '700',
    color: colors.text,
  },
  sectionSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginBottom: spacing.md,
  },
  accountChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  accountChip: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
  },
  accountChipSelected: {
    borderColor: colors.secondaryAccent,
    backgroundColor: colors.secondaryAccentSubtle,
  },
  accountChipText: {
    fontSize: 11,
    color: colors.muted,
  },
  accountChipTextSelected: {
    color: colors.secondaryAccent,
    fontWeight: '700',
  },
  signatureInputBox: {
    backgroundColor: colors.background,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  signatureTextInput: {
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    minHeight: 60,
    textAlignVertical: 'top',
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  settingLabelGroup: {
    flex: 1,
    marginRight: spacing.md,
  },
  settingLabel: {
    fontSize: typography.fontSizes.sm,
    fontWeight: '600',
    color: colors.text,
  },
  settingDescription: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.sm,
    padding: 2,
  },
  segmentOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.xs,
  },
  segmentOptionSelected: {
    backgroundColor: colors.surfaceElevated,
  },
  segmentText: {
    fontSize: 11,
    color: colors.muted,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderSubtle,
    marginVertical: spacing.md,
  },
  themeOptionsGrid: {
    gap: spacing.sm,
  },
  themeOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.borderSubtle,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.md,
  },
  themeOptionCardSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  themePreviewBox: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  themeOptionLabel: {
    fontSize: typography.fontSizes.sm,
    color: colors.text,
    flex: 1,
  },
  togglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    gap: spacing.xs,
  },
  togglePillActive: {
    borderColor: colors.secondaryAccent,
    backgroundColor: colors.secondaryAccentSubtle,
  },
  toggleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.muted,
  },
  toggleDotActive: {
    backgroundColor: colors.secondaryAccent,
  },
  toggleText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.text,
  },
  endpointBox: {
    gap: spacing.xs,
  },
  endpointHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  endpointInput: {
    backgroundColor: colors.background,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.fontSizes.sm,
    color: colors.text,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  saveEndpointBtn: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    marginTop: spacing.xxs,
  },
  saveEndpointBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  aboutCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.md,
  },
  aboutHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  aboutTitle: {
    fontSize: typography.fontSizes.base,
    fontWeight: '700',
    color: colors.text,
  },
  aboutVersion: {
    fontSize: 11,
    color: colors.muted,
  },
  aboutDescription: {
    fontSize: typography.fontSizes.xs,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  aboutSpecsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
  },
  specItem: {
    flex: 1,
    minWidth: '45%',
  },
  specLabel: {
    fontSize: 10,
    color: colors.muted,
    textTransform: 'uppercase',
  },
  specVal: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
});
