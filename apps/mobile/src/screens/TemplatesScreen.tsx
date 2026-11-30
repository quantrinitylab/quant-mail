/**
 * QuantMail Sovereign Mobile Client - TemplatesScreen
 * Saved email snippets and quick replies with Copy and Insert-into-Compose actions.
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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  FileText,
  Copy,
  Send,
  Plus,
  Search,
  Check,
  X,
  Tag,
} from 'lucide-react-native';

import { colors } from '../theme/colors';
import { spacing, radii, typography } from '../theme/spacing';
import { EmailTemplateSnippet, TemplateCategory } from '../types';
import { storage } from '../lib/storage';

const TEMPLATES_STORAGE_KEY = 'quantmail:templates';

const SEED_TEMPLATES: EmailTemplateSnippet[] = [
  {
    templateId: 'tpl-01',
    title: 'Acknowledge & Review Today',
    category: 'QUICK_REPLY',
    subject: 'Re: Follow-up',
    shortcut: '/ack',
    body: 'Thanks for sending this over. I am reviewing the details now and will follow up with feedback later today.',
  },
  {
    templateId: 'tpl-02',
    title: 'Schedule 15-Min Sync',
    category: 'QUICK_REPLY',
    subject: 'Quick Sync Availability',
    shortcut: '/sync',
    body: 'Happy to discuss this live. Do you have 15 minutes tomorrow between 10:00 AM and 12:00 PM? Feel free to drop a QuantMeet invite.',
  },
  {
    templateId: 'tpl-03',
    title: 'Sovereign Security Verification',
    category: 'SNIPPET',
    subject: 'DKIM / SPF Verification Confirmation',
    shortcut: '/sec',
    body: 'Verified that DKIM, SPF, and DMARC alignment passed for your domain. No credential anomalies or tracking pixels detected on this thread.',
  },
  {
    templateId: 'tpl-04',
    title: 'API Key & Webhook Onboarding',
    category: 'OUTREACH',
    subject: 'QuantMail Sovereign API Access Ready',
    shortcut: '/api',
    body: 'Your QuantMail Developer Portal workspace is provisioned.\n\nNext steps:\n1. Generate an API key in the Dev Portal tab.\n2. Add your sending domain and verify DNS records.\n3. Register your webhook endpoint for delivery events.',
  },
  {
    templateId: 'tpl-05',
    title: 'Polite Decline / Out of Bandwidth',
    category: 'QUICK_REPLY',
    shortcut: '/pass',
    body: 'Thank you for reaching out. Our engineering schedule is currently at full capacity this quarter, so we will have to pass for now. Let us reconnect next month.',
  },
];

const CATEGORY_LABELS: Record<TemplateCategory, { label: string; color: string; bg: string }> = {
  QUICK_REPLY: { label: 'Quick Reply', color: colors.accent, bg: colors.accentSubtle },
  SNIPPET: { label: 'Snippet', color: colors.secondaryAccent, bg: colors.secondaryAccentSubtle },
  OUTREACH: { label: 'Outreach', color: colors.success, bg: colors.successSubtle },
};

export function TemplatesScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<any>();

  const [templates, setTemplates] = useState<EmailTemplateSnippet[]>([]);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<TemplateCategory | 'ALL'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New Template Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newCategory, setNewCategory] = useState<TemplateCategory>('QUICK_REPLY');

  const loadTemplates = useCallback(async () => {
    try {
      const raw = await storage.getItem(TEMPLATES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as EmailTemplateSnippet[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setTemplates(parsed);
          return;
        }
      }
    } catch {
      // Fallback to seed templates
    }
    setTemplates(SEED_TEMPLATES);
    await storage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(SEED_TEMPLATES));
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const persistTemplates = async (next: EmailTemplateSnippet[]) => {
    setTemplates(next);
    await storage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(next));
  };

  const handleCopy = async (item: EmailTemplateSnippet) => {
    await Clipboard.setStringAsync(item.body);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopiedId(item.templateId);
    setTimeout(() => {
      setCopiedId((current) => (current === item.templateId ? null : current));
    }, 1800);
  };

  const handleInsert = async (item: EmailTemplateSnippet) => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    navigation.navigate('Compose', {
      subject: item.subject || '',
      body: item.body,
    });
  };

  const handleCreateTemplate = async () => {
    if (!newTitle.trim() || !newBody.trim()) {
      Alert.alert('Validation', 'Please provide both a title and template body.');
      return;
    }

    const created: EmailTemplateSnippet = {
      templateId: `tpl-${Date.now()}`,
      title: newTitle.trim(),
      category: newCategory,
      subject: newSubject.trim() || undefined,
      body: newBody.trim(),
    };

    await persistTemplates([created, ...templates]);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setNewTitle('');
    setNewSubject('');
    setNewBody('');
    setCreateOpen(false);
  };

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return templates
      .filter((t) => (categoryFilter === 'ALL' ? true : t.category === categoryFilter))
      .filter((t) => {
        if (!q) return true;
        return (
          t.title.toLowerCase().includes(q) ||
          t.body.toLowerCase().includes(q) ||
          (t.subject ?? '').toLowerCase().includes(q) ||
          (t.shortcut ?? '').toLowerCase().includes(q)
        );
      });
  }, [templates, query, categoryFilter]);

  const renderTemplateCard = ({ item }: { item: EmailTemplateSnippet }) => {
    const meta = CATEGORY_LABELS[item.category];
    const isCopied = copiedId === item.templateId;

    return (
      <View style={styles.templateCard}>
        <View style={styles.cardHeader}>
          <View style={styles.titleWrap}>
            <Text style={styles.templateTitle} numberOfLines={1}>
              {item.title}
            </Text>
            {item.shortcut ? (
              <View style={styles.shortcutPill}>
                <Text style={styles.shortcutText}>{item.shortcut}</Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.categoryBadge, { backgroundColor: meta.bg }]}>
            <Text style={[styles.categoryBadgeText, { color: meta.color }]}>
              {meta.label}
            </Text>
          </View>
        </View>

        {item.subject ? (
          <Text style={styles.subjectPreview} numberOfLines={1}>
            Subject: {item.subject}
          </Text>
        ) : null}

        <Text style={styles.bodyPreview} numberOfLines={4}>
          {item.body}
        </Text>

        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={[styles.copyBtn, isCopied && styles.copyBtnSuccess]}
            onPress={() => void handleCopy(item)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Copy ${item.title}`}
          >
            {isCopied ? (
              <Check size={14} color={colors.success} />
            ) : (
              <Copy size={14} color={colors.textSecondary} />
            )}
            <Text style={[styles.copyBtnText, isCopied && { color: colors.success }]}>
              {isCopied ? 'Copied' : 'Copy'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.insertBtn}
            onPress={() => void handleInsert(item)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`Insert ${item.title} into Compose`}
          >
            <Send size={14} color={colors.textInverse} />
            <Text style={styles.insertBtnText}>Insert</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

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
            <FileText size={18} color={colors.secondaryAccent} />
            <Text style={styles.screenTitle}>Templates & Snippets</Text>
          </View>
          <Text style={styles.screenSubtitle}>
            {templates.length} saved quick replies and reusable snippets
          </Text>
        </View>

        <TouchableOpacity
          style={styles.newBtn}
          onPress={() => setCreateOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Create template"
        >
          <Plus size={16} color={colors.textInverse} />
          <Text style={styles.newBtnText}>New</Text>
        </TouchableOpacity>
      </View>

      {/* Search & Category Filters */}
      <View style={styles.filterSection}>
        <View style={styles.searchBox}>
          <Search size={16} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search templates, shortcuts, or text..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query.length > 0 ? (
            <TouchableOpacity onPress={() => setQuery('')}>
              <X size={16} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.chipsRow}>
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'QUICK_REPLY', label: 'Quick Replies' },
              { id: 'SNIPPET', label: 'Snippets' },
              { id: 'OUTREACH', label: 'Outreach' },
            ] as const
          ).map((chip) => {
            const active = categoryFilter === chip.id;
            return (
              <TouchableOpacity
                key={chip.id}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  setCategoryFilter(chip.id);
                }}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Templates List */}
      <FlatList
        data={filteredTemplates}
        keyExtractor={(item: EmailTemplateSnippet) => item.templateId}
        renderItem={renderTemplateCard}
        contentContainerStyle={[styles.listContent, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyCard}>
            <FileText size={34} color={colors.border} />
            <Text style={styles.emptyTitle}>No Matching Templates</Text>
            <Text style={styles.emptySubtitle}>
              Create a reusable snippet or quick reply for one-tap insertion.
            </Text>
          </View>
        }
      />

      {/* Create Template Modal */}
      <Modal
        visible={createOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCreateOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setCreateOpen(false)}
          />
          <View style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>New Email Snippet</Text>
              <TouchableOpacity onPress={() => setCreateOpen(false)}>
                <X size={20} color={colors.muted} />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>Category</Text>
            <View style={styles.modalCatRow}>
              {(['QUICK_REPLY', 'SNIPPET', 'OUTREACH'] as const).map((cat) => {
                const active = newCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[styles.modalCatBtn, active && styles.modalCatBtnActive]}
                    onPress={() => setNewCategory(cat)}
                  >
                    <Tag size={12} color={active ? colors.accent : colors.muted} />
                    <Text
                      style={[
                        styles.modalCatText,
                        active && { color: colors.accent, fontWeight: '700' },
                      ]}
                    >
                      {CATEGORY_LABELS[cat].label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel}>Title</Text>
            <TextInput
              style={styles.modalInput}
              value={newTitle}
              onChangeText={setNewTitle}
              placeholder="Meeting Follow-Up"
              placeholderTextColor={colors.muted}
              autoFocus
            />

            <Text style={styles.inputLabel}>Subject (Optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={newSubject}
              onChangeText={setNewSubject}
              placeholder="Following up on our call"
              placeholderTextColor={colors.muted}
            />

            <Text style={styles.inputLabel}>Snippet Body</Text>
            <TextInput
              style={[styles.modalInput, styles.modalTextArea]}
              value={newBody}
              onChangeText={setNewBody}
              placeholder="Write reusable text..."
              placeholderTextColor={colors.muted}
              multiline
              textAlignVertical="top"
            />

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={() => void handleCreateTemplate()}
            >
              <Text style={styles.modalPrimaryBtnText}>Save Snippet</Text>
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
  newBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.secondaryAccent,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  newBtnText: {
    color: colors.textInverse,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.bold,
  },
  filterSection: {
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
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  filterChip: {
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
    gap: spacing.md,
  },
  templateCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing.base,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  templateTitle: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.bold,
    flexShrink: 1,
  },
  shortcutPill: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xs,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  shortcutText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
  },
  categoryBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.full,
  },
  categoryBadgeText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  subjectPreview: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  bodyPreview: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    lineHeight: typography.lineHeights.sm,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xxs,
  },
  copyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
  },
  copyBtnSuccess: {
    borderColor: colors.success,
    backgroundColor: colors.successSubtle,
  },
  copyBtnText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
  },
  insertBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accent,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
  },
  insertBtnText: {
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
  modalCatRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  modalCatBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalCatBtnActive: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSubtle,
  },
  modalCatText: {
    color: colors.muted,
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.semibold,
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
  modalTextArea: {
    minHeight: 100,
  },
  modalPrimaryBtn: {
    marginTop: spacing.lg,
    backgroundColor: colors.secondaryAccent,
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
