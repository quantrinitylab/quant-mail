import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { makeStyles, useTheme } from '../theme/ThemeProvider';
import { radii, spacing, typography } from '../theme/spacing';
import { Category, Focus } from '../types';
import type { MailView } from '../lib/api-mail';

export type CategoryFilter = Category | 'ALL';
export type FocusTab = Focus | 'ALL';

export interface CategoryChipsProps {
  category: CategoryFilter;
  focus: FocusTab;
  onCategoryChange: (category: CategoryFilter) => void;
  onFocusChange: (focus: FocusTab) => void;
  focusedUnreadCount?: number;
  otherUnreadCount?: number;
  disabled?: boolean;
  /** Saved views from GET /v1/views, rendered as extra chips after the categories. */
  views?: MailView[];
  activeViewId?: string | null;
  onViewChange?: (view: MailView | null) => void;
}

const CATEGORY_ORDER: ReadonlyArray<{ id: CategoryFilter; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'PRIMARY', label: 'Primary' },
  { id: 'SOCIAL', label: 'Social' },
  { id: 'UPDATES', label: 'Updates' },
  { id: 'PROMOTIONS', label: 'Promotions' },
  { id: 'FORUMS', label: 'Forums' },
];

export function CategoryChips({
  category,
  focus,
  onCategoryChange,
  onFocusChange,
  focusedUnreadCount = 0,
  otherUnreadCount = 0,
  disabled = false,
  views = [],
  activeViewId = null,
  onViewChange,
}: CategoryChipsProps): React.ReactNode {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.container}>
      <View style={styles.focusTrack}>
        <TouchableOpacity
          activeOpacity={0.8}
          disabled={disabled}
          accessibilityRole="tab"
          accessibilityState={{ selected: focus === 'FOCUSED', disabled }}
          accessibilityLabel={`Focused mail${focusedUnreadCount > 0 ? `, ${focusedUnreadCount} unread` : ''}`}
          onPress={() => onFocusChange('FOCUSED')}
          style={[styles.focusTab, focus === 'FOCUSED' && styles.focusTabActive]}
        >
          <Text style={[styles.focusLabel, focus === 'FOCUSED' && styles.focusLabelActive]}>
            Focused
          </Text>
          {focusedUnreadCount > 0 ? (
            <View
              style={[
                styles.unreadBadge,
                focus === 'FOCUSED' ? styles.unreadBadgeActive : styles.unreadBadgeInactive,
              ]}
            >
              <Text
                style={[
                  styles.unreadBadgeText,
                  focus === 'FOCUSED' ? styles.unreadBadgeTextActive : styles.unreadBadgeTextInactive,
                ]}
              >
                {focusedUnreadCount > 99 ? '99+' : focusedUnreadCount}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.8}
          disabled={disabled}
          accessibilityRole="tab"
          accessibilityState={{ selected: focus === 'OTHER', disabled }}
          accessibilityLabel={`Other mail${otherUnreadCount > 0 ? `, ${otherUnreadCount} unread` : ''}`}
          onPress={() => onFocusChange('OTHER')}
          style={[styles.focusTab, focus === 'OTHER' && styles.focusTabActive]}
        >
          <Text style={[styles.focusLabel, focus === 'OTHER' && styles.focusLabelActive]}>
            Other
          </Text>
          {otherUnreadCount > 0 ? (
            <View
              style={[
                styles.unreadBadge,
                focus === 'OTHER' ? styles.unreadBadgeActive : styles.unreadBadgeInactive,
              ]}
            >
              <Text
                style={[
                  styles.unreadBadgeText,
                  focus === 'OTHER' ? styles.unreadBadgeTextActive : styles.unreadBadgeTextInactive,
                ]}
              >
                {otherUnreadCount > 99 ? '99+' : otherUnreadCount}
              </Text>
            </View>
          ) : null}
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryRow}
      >
        {CATEGORY_ORDER.map((item) => {
          const active = item.id === category && !activeViewId;
          const tint = item.id === 'ALL' ? colors.accent : colors.categories[item.id];
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.8}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              accessibilityLabel={`${item.label} category`}
              onPress={() => {
                if (activeViewId) onViewChange?.(null);
                onCategoryChange(item.id);
              }}
              style={[
                styles.categoryPill,
                active
                  ? { backgroundColor: `${tint}22`, borderColor: tint }
                  : { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <View style={[styles.categoryDot, { backgroundColor: active ? tint : colors.muted }]} />
              <Text style={[styles.categoryLabel, active && { color: tint, fontWeight: typography.fontWeights.bold }]}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        {onViewChange
          ? views.map((view) => {
              const active = view.id === activeViewId;
              return (
                <TouchableOpacity
                  key={`view-${view.id}`}
                  activeOpacity={0.8}
                  disabled={disabled}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active, disabled }}
                  accessibilityLabel={`${view.name} view`}
                  onPress={() => onViewChange(active ? null : view)}
                  style={[
                    styles.categoryPill,
                    active
                      ? { backgroundColor: colors.accentSubtle, borderColor: colors.accent }
                      : { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
                  ]}
                >
                  <Text
                    style={[
                      styles.categoryLabel,
                      active && { color: colors.accent, fontWeight: typography.fontWeights.bold },
                    ]}
                    numberOfLines={1}
                  >
                    {view.icon ? `${view.icon} ` : ''}
                    {view.name}
                  </Text>
                </TouchableOpacity>
              );
            })
          : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: {
    gap: spacing.sm,
    paddingTop: spacing.xs,
  },
  focusTrack: {
    flexDirection: 'row',
    marginHorizontal: spacing.base,
    padding: spacing.xxs,
    backgroundColor: colors.surface,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  focusTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radii.full,
    gap: spacing.xs,
  },
  focusTabActive: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  focusLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    letterSpacing: typography.letterSpacing.wide,
  },
  focusLabelActive: {
    color: colors.text,
  },
  unreadBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.full,
    minWidth: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadBadgeActive: {
    backgroundColor: colors.accentSubtle,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  unreadBadgeInactive: {
    backgroundColor: colors.surfaceHover,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  unreadBadgeText: {
    fontSize: typography.fontSizes.tiny,
    fontWeight: typography.fontWeights.bold,
  },
  unreadBadgeTextActive: {
    color: colors.accent,
  },
  unreadBadgeTextInactive: {
    color: colors.muted,
  },
  categoryRow: {
    paddingHorizontal: spacing.base,
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  categoryDot: {
    width: 6,
    height: 6,
    borderRadius: radii.full,
  },
  categoryLabel: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
  },
}));

