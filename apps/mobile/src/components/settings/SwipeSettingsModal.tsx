import React, { useEffect, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  Archive,
  ArrowLeft,
  Check,
  Mail,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { radii, spacing, typography } from '../../theme/spacing';
import { storage } from '../../lib/storage';

export const SWIPE_PREFS_STORAGE_KEY = 'quantmail.swipePrefs';

export type SwipeActionValue = 'archive' | 'trash' | 'mark_read' | 'star' | 'none';

export interface SwipePrefs {
  left: SwipeActionValue;
  right: SwipeActionValue;
}

export const DEFAULT_SWIPE_PREFS: SwipePrefs = {
  left: 'trash',
  right: 'archive',
};

interface SwipeActionMeta {
  value: SwipeActionValue;
  label: string;
  description: string;
  color: string;
  renderIcon: (color: string, size?: number) => React.ReactNode;
}

export const SWIPE_ACTION_OPTIONS: SwipeActionMeta[] = [
  {
    value: 'archive',
    label: 'Archive',
    description: 'Move thread out of Inbox into Archive',
    color: colors.success,
    renderIcon: (c, s = 16) => <Archive size={s} color={c} />,
  },
  {
    value: 'trash',
    label: 'Trash',
    description: 'Move thread to Trash',
    color: colors.danger,
    renderIcon: (c, s = 16) => <Trash2 size={s} color={c} />,
  },
  {
    value: 'mark_read',
    label: 'Mark read/unread',
    description: 'Toggle read and unread state',
    color: colors.accent,
    renderIcon: (c, s = 16) => <Mail size={s} color={c} />,
  },
  {
    value: 'star',
    label: 'Star',
    description: 'Toggle star flag on thread',
    color: colors.secondaryAccent,
    renderIcon: (c, s = 16) => <Star size={s} color={c} />,
  },
  {
    value: 'none',
    label: 'None',
    description: 'Disable swipe action for this direction',
    color: colors.muted,
    renderIcon: (c, s = 16) => <XCircle size={s} color={c} />,
  },
];

export function getSwipeActionLabel(value: string): string {
  const found = SWIPE_ACTION_OPTIONS.find((opt) => opt.value === value);
  return found ? found.label : 'None';
}

function getSwipeActionMeta(value: SwipeActionValue): SwipeActionMeta {
  return SWIPE_ACTION_OPTIONS.find((opt) => opt.value === value) || SWIPE_ACTION_OPTIONS[4];
}

export async function loadSwipePrefs(): Promise<SwipePrefs> {
  try {
    const raw = await storage.getItem(SWIPE_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_SWIPE_PREFS;
    const parsed = JSON.parse(raw) as Partial<SwipePrefs>;
    const validValues = new Set<SwipeActionValue>(['archive', 'trash', 'mark_read', 'star', 'none']);
    const left = parsed.left && validValues.has(parsed.left) ? parsed.left : DEFAULT_SWIPE_PREFS.left;
    const right = parsed.right && validValues.has(parsed.right) ? parsed.right : DEFAULT_SWIPE_PREFS.right;
    return { left, right };
  } catch {
    return DEFAULT_SWIPE_PREFS;
  }
}

export interface SwipeSettingsModalProps {
  visible: boolean;
  initialPrefs: SwipePrefs;
  onClose: () => void;
  onSave: (prefs: SwipePrefs) => void;
}

export function SwipeSettingsModal({
  visible,
  initialPrefs,
  onClose,
  onSave,
}: SwipeSettingsModalProps): React.ReactNode {
  const insets = useSafeAreaInsets();
  const [prefs, setPrefs] = useState<SwipePrefs>(initialPrefs);
  const [editingSide, setEditingSide] = useState<'right' | 'left' | null>(null);

  useEffect(() => {
    if (visible) {
      setPrefs(initialPrefs);
      setEditingSide(null);
    }
  }, [visible, initialPrefs]);

  const persist = async (next: SwipePrefs) => {
    setPrefs(next);
    await storage.setItem(SWIPE_PREFS_STORAGE_KEY, JSON.stringify(next));
    onSave(next);
  };

  const handleSelect = async (side: 'left' | 'right', value: SwipeActionValue) => {
    await Haptics.selectionAsync();
    const next: SwipePrefs = {
      ...prefs,
      [side]: value,
    };
    await persist(next);
    setEditingSide(null);
  };

  const rightMeta = getSwipeActionMeta(prefs.right);
  const leftMeta = getSwipeActionMeta(prefs.left);

  return (
    <Modal visible={visible} animationType="slide" transparent={false} onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {/* Header matching Notion Mail iOS Swipe Settings */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Back to Settings"
          >
            <ArrowLeft size={20} color={colors.text} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Swipe Settings</Text>
          <View style={styles.headerSpacer} />
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 32 }]}
          showsVerticalScrollIndicator={false}
        >
          {/* Visual Inbox Preview Card */}
          <View style={styles.previewBox}>
            <View style={styles.previewHeader}>
              <Mail size={14} color={colors.accent} />
              <Text style={styles.previewHeaderText}>Inbox Gesture Preview</Text>
            </View>

            {/* Right swipe preview row */}
            <View style={styles.previewRowContainer}>
              <View style={[styles.previewActionTile, { backgroundColor: rightMeta.color }]}>
                {rightMeta.renderIcon(colors.text, 16)}
              </View>
              <View style={styles.previewSkeletonRow}>
                <View style={styles.previewAvatar} />
                <View style={styles.previewLines}>
                  <View style={styles.previewLineShort} />
                  <View style={styles.previewLineLong} />
                </View>
              </View>
            </View>

            {/* Left swipe preview row */}
            <View style={styles.previewRowContainer}>
              <View style={styles.previewSkeletonRow}>
                <View style={styles.previewAvatar} />
                <View style={styles.previewLines}>
                  <View style={styles.previewLineShort} />
                  <View style={styles.previewLineLong} />
                </View>
              </View>
              <View style={[styles.previewActionTile, { backgroundColor: leftMeta.color }]}>
                {leftMeta.renderIcon(colors.text, 16)}
              </View>
            </View>
          </View>

          {/* Right Swipe Group */}
          <View style={styles.group}>
            <View style={styles.groupHeaderRow}>
              <Text style={styles.groupTitle}>Right swipe</Text>
              <Text style={styles.groupHint}>Swipe left to right</Text>
            </View>

            <TouchableOpacity
              style={[styles.activeActionPill, editingSide === 'right' && styles.activeActionPillExpanded]}
              onPress={() => {
                Haptics.selectionAsync();
                setEditingSide(editingSide === 'right' ? null : 'right');
              }}
              activeOpacity={0.75}
            >
              <View style={[styles.actionColorDot, { backgroundColor: rightMeta.color }]} />
              <View style={styles.actionIconWrap}>{rightMeta.renderIcon(rightMeta.color, 17)}</View>
              <View style={styles.actionTextWrap}>
                <Text style={styles.actionTitle}>{rightMeta.label}</Text>
                <Text style={styles.actionSubtitle}>{rightMeta.description}</Text>
              </View>
              <Text style={styles.changeText}>{editingSide === 'right' ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>

            {(editingSide === 'right' || editingSide === null) && (
              <View style={styles.optionsCard}>
                {SWIPE_ACTION_OPTIONS.map((opt, idx) => {
                  const selected = prefs.right === opt.value;
                  return (
                    <TouchableOpacity
                      key={`right-${opt.value}`}
                      style={[
                        styles.optionRow,
                        idx < SWIPE_ACTION_OPTIONS.length - 1 && styles.optionRowDivider,
                        selected && styles.optionRowSelected,
                      ]}
                      onPress={() => handleSelect('right', opt.value)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.optionIconCircle, { borderColor: opt.color + '44' }]}>
                        {opt.renderIcon(opt.color, 15)}
                      </View>
                      <View style={styles.optionTextWrap}>
                        <Text style={styles.optionLabel}>{opt.label}</Text>
                        <Text style={styles.optionDescription}>{opt.description}</Text>
                      </View>
                      {selected ? <Check size={18} color={colors.accent} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>

          {/* Left Swipe Group */}
          <View style={styles.group}>
            <View style={styles.groupHeaderRow}>
              <Text style={styles.groupTitle}>Left swipe</Text>
              <Text style={styles.groupHint}>Swipe right to left</Text>
            </View>

            <TouchableOpacity
              style={[styles.activeActionPill, editingSide === 'left' && styles.activeActionPillExpanded]}
              onPress={() => {
                Haptics.selectionAsync();
                setEditingSide(editingSide === 'left' ? null : 'left');
              }}
              activeOpacity={0.75}
            >
              <View style={[styles.actionColorDot, { backgroundColor: leftMeta.color }]} />
              <View style={styles.actionIconWrap}>{leftMeta.renderIcon(leftMeta.color, 17)}</View>
              <View style={styles.actionTextWrap}>
                <Text style={styles.actionTitle}>{leftMeta.label}</Text>
                <Text style={styles.actionSubtitle}>{leftMeta.description}</Text>
              </View>
              <Text style={styles.changeText}>{editingSide === 'left' ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>

            {(editingSide === 'left' || editingSide === null) && (
              <View style={styles.optionsCard}>
                {SWIPE_ACTION_OPTIONS.map((opt, idx) => {
                  const selected = prefs.left === opt.value;
                  return (
                    <TouchableOpacity
                      key={`left-${opt.value}`}
                      style={[
                        styles.optionRow,
                        idx < SWIPE_ACTION_OPTIONS.length - 1 && styles.optionRowDivider,
                        selected && styles.optionRowSelected,
                      ]}
                      onPress={() => handleSelect('left', opt.value)}
                      activeOpacity={0.7}
                    >
                      <View style={[styles.optionIconCircle, { borderColor: opt.color + '44' }]}>
                        {opt.renderIcon(opt.color, 15)}
                      </View>
                      <View style={styles.optionTextWrap}>
                        <Text style={styles.optionLabel}>{opt.label}</Text>
                        <Text style={styles.optionDescription}>{opt.description}</Text>
                      </View>
                      {selected ? <Check size={18} color={colors.accent} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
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
  backButton: {
    width: 38,
    height: 38,
    borderRadius: radii.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: colors.text,
  },
  headerSpacer: {
    width: 38,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.base,
    gap: spacing.xl,
  },
  previewBox: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.xl,
    padding: spacing.base,
    gap: spacing.sm,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  previewHeaderText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
  },
  previewRowContainer: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  previewActionTile: {
    width: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewSkeletonRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  previewAvatar: {
    width: 24,
    height: 24,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
  },
  previewLines: {
    flex: 1,
    gap: spacing.xs,
  },
  previewLineShort: {
    width: '42%',
    height: 8,
    borderRadius: radii.xs,
    backgroundColor: colors.surfaceElevated,
  },
  previewLineLong: {
    width: '86%',
    height: 8,
    borderRadius: radii.xs,
    backgroundColor: colors.surface,
  },
  group: {
    gap: spacing.sm,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs,
  },
  groupTitle: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.textSecondary,
  },
  groupHint: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
  },
  activeActionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    gap: spacing.sm,
  },
  activeActionPillExpanded: {
    borderColor: colors.accent,
  },
  actionColorDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  actionIconWrap: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionTextWrap: {
    flex: 1,
  },
  actionTitle: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  actionSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 1,
  },
  changeText: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.accent,
  },
  optionsCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  optionRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  optionRowSelected: {
    backgroundColor: colors.accentSubtle,
  },
  optionIconCircle: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTextWrap: {
    flex: 1,
  },
  optionLabel: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: colors.text,
  },
  optionDescription: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 1,
  },
});
