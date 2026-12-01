import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight, X } from 'lucide-react-native';
import { makeStyles, useTheme } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';

export interface SettingsSectionProps {
  title?: string;
  children: React.ReactNode;
  footer?: string;
}

export function SettingsSection({ title, children, footer }: SettingsSectionProps): React.ReactNode {
  const styles = useStyles();
  return (
    <View style={styles.sectionWrap}>
      {title ? (
        <Text style={styles.sectionHeader} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <View style={styles.sectionCard}>{children}</View>
      {footer ? <Text style={styles.sectionFooter}>{footer}</Text> : null}
    </View>
  );
}

export interface SettingsRowProps {
  icon?: React.ReactNode;
  label: string;
  subtitle?: string;
  value?: string;
  onPress?: () => void;
  rightElement?: React.ReactNode;
  showChevron?: boolean;
  destructive?: boolean;
  isLast?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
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
  accessibilityHint,
}: SettingsRowProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  const Container: any = onPress ? TouchableOpacity : View;
  return (
    <Container
      style={[styles.row, !isLast && styles.rowDivider, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.72}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
    >
      {icon ? <View style={[styles.iconBadge, destructive && styles.iconBadgeDestructive]}>{icon}</View> : null}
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
  accessibilityLabel?: string;
}

export function ObsidianSwitch({
  value,
  onValueChange,
  disabled = false,
  accessibilityLabel,
}: ObsidianSwitchProps): React.ReactNode {
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[styles.switchTrack, value ? styles.switchTrackOn : styles.switchTrackOff, disabled && styles.rowDisabled]}
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
    >
      <View style={[styles.switchThumb, value ? styles.switchThumbOn : styles.switchThumbOff]} />
    </TouchableOpacity>
  );
}

export interface SheetHeaderProps {
  title: string;
  onClose: () => void;
  /** Optional right-side action, e.g. "Done" or "Save". */
  actionLabel?: string;
  onAction?: () => void;
  actionDisabled?: boolean;
  actionBusy?: boolean;
}

/** Sheet header: close on the left, centered title, optional text action on the right. */
export function SheetHeader({
  title,
  onClose,
  actionLabel,
  onAction,
  actionDisabled = false,
  actionBusy = false,
}: SheetHeaderProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.sheetHeader}>
      <TouchableOpacity
        style={styles.sheetHeaderSide}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close"
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
      >
        <X size={20} color={colors.textSecondary} />
      </TouchableOpacity>
      <Text style={styles.sheetTitle} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <View style={[styles.sheetHeaderSide, styles.sheetHeaderRight]}>
        {actionLabel && onAction ? (
          actionBusy ? (
            <ActivityIndicator size="small" color={colors.accent} />
          ) : (
            <TouchableOpacity
              onPress={onAction}
              disabled={actionDisabled}
              accessibilityRole="button"
              accessibilityState={{ disabled: actionDisabled }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={[styles.sheetAction, actionDisabled && styles.sheetActionDisabled]}>{actionLabel}</Text>
            </TouchableOpacity>
          )
        ) : null}
      </View>
    </View>
  );
}

export interface InlineStateProps {
  loading?: boolean;
  error?: string | null;
  empty?: string | null;
  onRetry?: () => void;
}

/** Shared loading / error / empty block for lists backed by real endpoints. */
export function InlineState({ loading, error, empty, onRetry }: InlineStateProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  if (loading) {
    return (
      <View style={styles.stateWrap}>
        <ActivityIndicator color={colors.muted} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.stateWrap}>
        <Text style={styles.stateError}>{error}</Text>
        {onRetry ? (
          <TouchableOpacity onPress={onRetry} accessibilityRole="button" style={styles.stateRetry}>
            <Text style={styles.stateRetryText}>Try again</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }
  if (empty) {
    return (
      <View style={styles.stateWrap}>
        <Text style={styles.stateEmpty}>{empty}</Text>
      </View>
    );
  }
  return null;
}

const useStyles = makeStyles((c) => ({
  sectionWrap: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.medium,
    color: c.muted,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  sectionCard: {
    backgroundColor: c.surface,
    borderRadius: radii.lg,
    overflow: 'hidden',
  },
  sectionFooter: {
    fontSize: typography.fontSizes.xs,
    color: c.muted,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.xs,
    lineHeight: typography.lineHeights.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: c.borderSubtle,
  },
  rowDisabled: {
    opacity: 0.5,
  },
  iconBadge: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.md,
  },
  iconBadgeDestructive: {},
  rowTextWrap: {
    flex: 1,
    minWidth: 0,
    marginRight: spacing.sm,
  },
  rowLabel: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.regular,
    color: c.text,
  },
  rowLabelDestructive: {
    color: c.danger,
  },
  rowSubtitle: {
    fontSize: typography.fontSizes.xs,
    color: c.muted,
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
    color: c.muted,
    maxWidth: 160,
  },
  switchTrack: {
    width: 46,
    height: 28,
    borderRadius: radii.full,
    padding: 3,
    justifyContent: 'center',
  },
  switchTrackOn: {
    backgroundColor: c.accent,
  },
  switchTrackOff: {
    backgroundColor: c.surfaceActive,
    borderWidth: 1,
    borderColor: c.border,
  },
  switchThumb: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  switchThumbOff: {
    alignSelf: 'flex-start',
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.base,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: c.borderSubtle,
  },
  sheetHeaderSide: {
    width: 64,
    minHeight: 28,
    justifyContent: 'center',
  },
  sheetHeaderRight: {
    alignItems: 'flex-end',
  },
  sheetTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.semibold,
    color: c.text,
  },
  sheetAction: {
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
    color: c.accent,
  },
  sheetActionDisabled: {
    color: c.textDisabled,
  },
  stateWrap: {
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.base,
    alignItems: 'center',
  },
  stateError: {
    fontSize: typography.fontSizes.sm,
    color: c.danger,
    textAlign: 'center',
  },
  stateEmpty: {
    fontSize: typography.fontSizes.sm,
    color: c.muted,
    textAlign: 'center',
  },
  stateRetry: {
    marginTop: spacing.sm,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  stateRetryText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: c.accent,
  },
}));
