import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { radii, spacing, typography } from '../../theme/spacing';

export interface SettingsSectionProps {
  title: string;
  children: React.ReactNode;
  footer?: string;
}

export function SettingsSection({ title, children, footer }: SettingsSectionProps): React.ReactNode {
  return (
    <View style={styles.sectionWrap}>
      <Text style={styles.sectionHeader}>{title}</Text>
      <View style={styles.sectionCard}>{children}</View>
      {footer ? <Text style={styles.sectionFooter}>{footer}</Text> : null}
    </View>
  );
}

export interface SettingsRowProps {
  icon: React.ReactNode;
  label: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  showChevron?: boolean;
  destructive?: boolean;
  isLast?: boolean;
  disabled?: boolean;
}

export function SettingsRow({
  icon,
  label,
  subtitle,
  value,
  onPress,
  rightElement,
  showChevron = false,
  destructive = false,
  isLast = false,
  disabled = false,
}: SettingsRowProps): React.ReactNode {
  const Container: any = onPress ? TouchableOpacity : View;
  return (
    <Container
      style={[styles.row, !isLast && styles.rowDivider, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.72}
    >
      <View style={[styles.iconBadge, destructive && styles.iconBadgeDestructive]}>{icon}</View>
      <View style={styles.rowTextWrap}>
        <Text style={[styles.rowLabel, destructive && styles.rowLabelDestructive]} numberOfLines={1}>
          {label}
        </Text>
        {subtitle ? (
          <Text style={styles.rowSubtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.rowRight}>
        {value ? (
          <Text style={styles.rowValue} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {rightElement}
        {showChevron ? <ChevronRight size={16} color={colors.muted} /> : null}
      </View>
    </Container>
  );
}

export interface ObsidianSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
}

export function ObsidianSwitch({
  value,
  onValueChange,
  disabled = false,
}: ObsidianSwitchProps): React.ReactNode {
  return (
    <TouchableOpacity
      style={[styles.switchTrack, value ? styles.switchTrackOn : styles.switchTrackOff, disabled && styles.rowDisabled]}
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
    >
      <View style={[styles.switchThumb, value ? styles.switchThumbOn : styles.switchThumbOff]} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  sectionWrap: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    fontSize: typography.fontSizes.xs,
    fontWeight: typography.fontWeights.semibold,
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: typography.letterSpacing.wider,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  sectionFooter: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
    lineHeight: typography.lineHeights.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    minHeight: 54,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSubtle,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  iconBadgeDestructive: {
    backgroundColor: colors.dangerSubtle,
    borderColor: 'rgba(244, 33, 46, 0.25)',
  },
  rowTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: spacing.sm,
  },
  rowLabel: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.medium,
    color: colors.text,
  },
  rowLabelDestructive: {
    color: colors.danger,
  },
  rowSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: colors.muted,
    marginTop: 2,
    lineHeight: typography.lineHeights.xs,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  rowValue: {
    fontSize: typography.fontSizes.sm,
    color: colors.muted,
    maxWidth: 130,
  },
  switchTrack: {
    width: 46,
    height: 28,
    borderRadius: radii.full,
    padding: 3,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: colors.accent,
  },
  switchTrackOff: {
    backgroundColor: colors.surfaceActive,
    borderWidth: 1,
    borderColor: colors.border,
  },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.text,
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  switchThumbOff: {
    alignSelf: 'flex-start',
  },
});
