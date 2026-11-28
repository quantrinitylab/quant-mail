import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../theme/colors';
import { radii, spacing, typography } from '../theme/spacing';
import { Category, Focus } from '../types';

export type FocusTab = Focus | 'ALL';

export interface CategoryChipsProps {
  category: Category;
  focus: FocusTab;
  onCategoryChange: (category: Category) => void;
  onFocusChange: (focus: FocusTab) => void;
  disabled?: boolean;
}

const CATEGORY_ORDER: ReadonlyArray<{ id: Category; label: string }> = [
  { id: 'PRIMARY', label: 'Primary' },
  { id: 'UPDATES', label: 'Updates' },
  { id: 'SOCIAL', label: 'Social' },
  { id: 'PROMOTIONS', label: 'Promotions' },
  { id: 'FORUMS', label: 'Forums' },
];

const FOCUS_ORDER: ReadonlyArray<{ id: FocusTab; label: string }> = [
  { id: 'ALL', label: 'All' },
  { id: 'FOCUSED', label: 'Focused' },
  { id: 'OTHER', label: 'Other' },
];

export function CategoryChips({
  category,
  focus,
  onCategoryChange,
  onFocusChange,
  disabled = false,
}: CategoryChipsProps): React.ReactNode {
  return (
    <View style={styles.container}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.categoryRow}
      >
        {CATEGORY_ORDER.map((item) => {
          const active = item.id === category;
          const tint = colors.categories[item.id];
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.8}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ selected: active, disabled }}
              accessibilityLabel={`${item.label} category`}
              onPress={() => onCategoryChange(item.id)}
              style={[
                styles.categoryPill,
                active
                  ? { backgroundColor: `${tint}22`, borderColor: tint }
                  : { backgroundColor: colors.surface, borderColor: colors.borderSubtle },
              ]}
            >
              <View style={[styles.categoryDot, { backgroundColor: active ? tint : colors.muted }]} />
              <Text style={[styles.categoryLabel, active && { color: tint }]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <View style={styles.focusTrack}>
        {FOCUS_ORDER.map((item) => {
          const active = item.id === focus;
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.8}
              disabled={disabled}
              accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled }}
              accessibilityLabel={`${item.label} mail`}
              onPress={() => onFocusChange(item.id)}
              style={[styles.focusTab, active && styles.focusTabActive]}
            >
              <Text style={[styles.focusLabel, active && styles.focusLabelActive]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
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
    paddingVertical: spacing.xs,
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
    fontWeight: typography.fontWeights.semibold,
  },
  focusTrack: {
    flexDirection: 'row',
    marginHorizontal: spacing.base,
    padding: spacing.xxs,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  focusTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radii.sm,
  },
  focusTabActive: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  focusLabel: {
    color: colors.muted,
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    letterSpacing: typography.letterSpacing.wide,
  },
  focusLabelActive: {
    color: colors.text,
  },
});
