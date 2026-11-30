/**
 * QuantMail Sovereign Mobile Client - ContactsScreen
 * Address book with instant search, VIP star toggles, and one-tap 'Compose' navigation.
 * Strict zero-emoji UI with Obsidian high-contrast theme.
 */

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  FlatList,
  TextInput,
  StyleSheet,
  Modal,
  Alert,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  Users,
  Search,
  Star,
  Send,
  UserPlus,
  X,
  Briefcase,
} from 'lucide-react-native';

import { colors } from '../theme/colors';
import { spacing, radii, typography } from '../theme/spacing';
import { Contact } from '../types';
import { storage } from '../lib/storage';
import { avatarColor, initialsFor, isValidEmail } from '../lib/mail-utils';

const CONTACTS_STORAGE_KEY = 'quantmail:contacts';

const SEED_CONTACTS: Contact[] = [
  {
    contactId: 'cnt-01',
    name: 'Elena Vance',
    email: 'elena.vance@quantmail.in',
    role: 'Principal Security Architect',
    organization: 'QuantOS Core',
    vip: true,
    lastContactedAt: 'Today',
  },
  {
    contactId: 'cnt-02',
    name: 'Marcus Chen',
    email: 'marcus@quantmail.in',
    role: 'Head of Product Design',
    organization: 'QuantMail',
    vip: true,
    lastContactedAt: 'Yesterday',
  },
  {
    contactId: 'cnt-03',
    name: 'Priya Nair',
    email: 'priya@acme-infra.io',
    role: 'VP Infrastructure',
    organization: 'Acme Cloud',
    vip: true,
    lastContactedAt: '2 days ago',
  },
  {
    contactId: 'cnt-04',
    name: 'David Park',
    email: 'david@quantmail.in',
    role: 'Distributed Systems Lead',
    organization: 'QuantOS Core',
    vip: false,
    lastContactedAt: '3 days ago',
  },
  {
    contactId: 'cnt-05',
    name: 'Sofia Lindqvist',
    email: 'sofia@nordic-security.se',
    role: 'Cryptography Auditor',
    organization: 'NordicSec Labs',
    vip: false,
    lastContactedAt: 'Last week',
  },
  {
    contactId: 'cnt-06',
    name: 'Mox Operations Desk',
    email: 'ops@quantmail.in',
    role: 'Relay & DNS Operations',
    organization: 'QuantMail Infrastructure',
    vip: false,
    lastContactedAt: 'Last week',
  },
];

export function ContactsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [query, setQuery] = useState('');
  const [vipOnly, setVipOnly] = useState(false);

  // New Contact Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('');
  const [newOrg, setNewOrg] = useState('');

  const loadContacts = useCallback(async () => {
    try {
      const raw = await storage.getItem(CONTACTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Contact[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setContacts(parsed);
          return;
        }
      }
    } catch {
      // Fallback to seed contacts
    }
    setContacts(SEED_CONTACTS);
    await storage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(SEED_CONTACTS));
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const persistContacts = async (next: Contact[]) => {
    setContacts(next);
    await storage.setItem(CONTACTS_STORAGE_KEY, JSON.stringify(next));
  };

  const toggleVip = async (contactId: string) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const next = contacts.map((c) =>
      c.contactId === contactId ? { ...c, vip: !c.vip } : c
    );
    await persistContacts(next);
  };

  const handleComposeTo = async (contact: Contact) => {
    await Haptics.selectionAsync();
    navigation.navigate('Compose', { to: [contact.email] });
  };

  const handleAddContact = async () => {
    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanName) {
      Alert.alert('Validation', 'Please enter a contact name.');
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      Alert.alert('Validation', 'Please enter a valid email address.');
      return;
    }

    const created: Contact = {
      contactId: `cnt-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      role: newRole.trim() || undefined,
      organization: newOrg.trim() || undefined,
      vip: false,
      lastContactedAt: 'Just added',
    };

    await persistContacts([created, ...contacts]);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNewName('');
    setNewEmail('');
    setNewRole('');
    setNewOrg('');
    setAddOpen(false);
  };

  const vipCount = useMemo(() => contacts.filter((c) => c.vip).length, [contacts]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts
      .filter((c) => (vipOnly ? c.vip : true))
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          (c.organization ?? '').toLowerCase().includes(q) ||
          (c.role ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.vip !== b.vip) return a.vip ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [contacts, query, vipOnly]);

  const renderContact = ({ item }: { item: Contact }) => (
    <View style={styles.contactCard}>
      <View style={styles.contactRow}>
        <View style={[styles.avatar, { backgroundColor: avatarColor(item.email) }]}>
          <Text style={styles.avatarText}>{initialsFor(item.name)}</Text>
        </View>

        <View style={styles.contactInfo}>
          <View style={styles.nameRow}>
            <Text style={styles.contactName} numberOfLines={1}>
              {item.name}
            </Text>
            {item.vip ? (
              <View style={styles.vipBadge}>
                <Text style={styles.vipBadgeText}>VIP</Text>
              </View>
            ) : null}
          </View>

          <Text style={styles.contactEmail} numberOfLines={1}>
            {item.email}
          </Text>

          {item.role || item.organization ? (
            <View style={styles.orgRow}>
              <Briefcase size={11} color={colors.muted} />
              <Text style={styles.orgText} numberOfLines={1}>
                {[item.role, item.organization].filter(Boolean).join(' - ')}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.contactActions}>
          <TouchableOpacity
            style={[styles.vipToggleBtn, item.vip && styles.vipToggleBtnActive]}
            onPress={() => void toggleVip(item.contactId)}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={item.vip ? `Remove ${item.name} from VIP` : `Mark ${item.name} as VIP`}
          >
            <Star
              size={16}
              color={item.vip ? colors.secondaryAccent : colors.muted}
              fill={item.vip ? colors.secondaryAccent : 'transparent'}
            />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.composeBtn}
            onPress={() => void handleComposeTo(item)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`Compose email to ${item.name}`}
          >
            <Send size={13} color={colors.textInverse} />
            <Text style={styles.composeBtnText}>Compose</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={styles.headerTitleBox}>
          <View style={styles.titleRow}>
            <Users size={18} color={colors.accent} />
            <Text style={styles.screenTitle}>Contacts</Text>
          </View>
          <Text style={styles.screenSubtitle}>
            {contacts.length} contacts, {vipCount} VIP
          </Text>
        </View>

        <TouchableOpacity
          style={styles.addBtn}
          onPress={() => setAddOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Add contact"
        >
          <UserPlus size={16} color={colors.textInverse} />
          <Text style={styles.addBtnText}>Add</Text>
        </TouchableOpacity>
      </View>

      {/* Search & VIP Filter */}
      <View style={styles.searchSection}>
        <View style={styles.searchBox}>
          <Search size={16} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search name, email, or organization..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query.length > 0 ? (
            <TouchableOpacity
              onPress={() => setQuery('')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <X size={16} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          <TouchableOpacity
            style={[styles.filterChip, !vipOnly && styles.filterChipActive]}
            onPress={() => {
              void Haptics.selectionAsync();
              setVipOnly(false);
            }}
          >
            <Text style={[styles.filterChipText, !vipOnly && styles.filterChipTextActive]}>
              All ({contacts.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, vipOnly && styles.filterChipVipActive]}
            onPress={() => {
              void Haptics.selectionAsync();
              setVipOnly(true);
            }}
          >
            <Star
              size={12}
              color={vipOnly ? colors.secondaryAccent : colors.muted}
              fill={vipOnly ? colors.secondaryAccent : 'transparent'}
            />
            <Text
              style={[
                styles.filterChipText,
                vipOnly && { color: colors.secondaryAccent, fontWeight: '700' },
              ]}
            >
              VIP Only ({vipCount})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Contacts List */}
      <FlatList
        data={filteredContacts}
        keyExtractor={(item: Contact) => item.contactId}
        renderItem={renderContact}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <Users size={34} color={colors.border} />
            <Text style={styles.emptyTitle}>No Contacts Found</Text>
            <Text style={styles.emptySubtitle}>
              {query.trim()
                ? `No contacts match "${query.trim()}".`
                : 'Add a contact or toggle VIP filtering.'}
            </Text>
          </View>
        }
      />

      {/* Add Contact Modal */}
      <Modal
        visible={addOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAddOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setAddOpen(false)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Add Contact</Text>
              <TouchableOpacity onPress={() => setAddOpen(false)}>
                <X size={20} color={colors.muted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Full Name</Text>
            <TextInput
              style={styles.modalInput}
              value={newName}
              onChangeText={setNewName}
              placeholder="Ada Lovelace"
              placeholderTextColor={colors.muted}
              autoFocus
            />

            <Text style={styles.inputLabel}>Email Address</Text>
            <TextInput
              style={styles.modalInput}
              value={newEmail}
              onChangeText={setNewEmail}
              placeholder="ada@quantmail.in"
              placeholderTextColor={colors.muted}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <Text style={styles.inputLabel}>Role (Optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={newRole}
              onChangeText={setNewRole}
              placeholder="Systems Architect"
              placeholderTextColor={colors.muted}
            />

            <Text style={styles.inputLabel}>Organization (Optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={newOrg}
              onChangeText={setNewOrg}
              placeholder="QuantOS"
              placeholderTextColor={colors.muted}
            />

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={() => void handleAddContact()}
            >
              <Text style={styles.modalPrimaryBtnText}>Save Contact</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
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
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  backButton: {
    padding: spacing.xs,
  },
  headerTitleBox: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  screenTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
    letterSpacing: typography.letterSpacing.tight,
  },
  screenSubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    marginTop: 2,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  addBtnText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  searchSection: {
    padding: spacing.base,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
    gap: spacing.sm,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingVertical: spacing.sm,
  },
  filterRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  filterChipVipActive: {
    borderColor: colors.secondaryAccent,
    backgroundColor: colors.secondaryAccentSubtle,
  },
  filterChipText: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.medium,
  },
  filterChipTextActive: {
    color: colors.accent,
    fontWeight: typography.fontWeights.bold,
  },
  listContent: {
    padding: spacing.base,
    gap: spacing.sm,
  },
  contactCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    padding: spacing.md,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.heavy,
  },
  contactInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  contactName: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    flexShrink: 1,
  },
  vipBadge: {
    backgroundColor: colors.secondaryAccentSubtle,
    borderColor: colors.secondaryAccent,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.xs,
  },
  vipBadgeText: {
    color: colors.secondaryAccent,
    fontSize: 9,
    fontWeight: typography.fontWeights.heavy,
  },
  contactEmail: {
    color: colors.accent,
    fontSize: typography.fontSizes.xs,
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
  },
  orgRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  orgText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    flex: 1,
  },
  contactActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  vipToggleBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vipToggleBtnActive: {
    borderColor: colors.secondaryAccent,
    backgroundColor: colors.secondaryAccentSubtle,
  },
  composeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.accent,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.md,
    height: 34,
  },
  composeBtnText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  emptyCard: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.lg,
    gap: spacing.sm,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  emptySubtitle: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  modalSheet: {
    backgroundColor: colors.modalBackground,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: radii.full,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
  },
  inputLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  modalInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    color: colors.text,
    fontSize: typography.fontSizes.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  modalPrimaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  modalPrimaryBtnText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
  },
});
