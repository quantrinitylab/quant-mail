import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/colors';
import { radii, spacing, typography } from '../../theme/spacing';
import { isValidEmail } from '../../lib/mail-utils';

export interface RecipientFieldProps {
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  input: string;
  onInputChange: (text: string) => void;
  autoFocus?: boolean;
  disabled?: boolean;
}

export function uniqueAddresses(values: string[]): string[] {
  const seen = new Set<string>();
  const next: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    const key = trimmed.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    next.push(trimmed);
  }
  return next;
}

export function splitAddresses(raw: string): string[] {
  return raw.split(/[,;\s]+/).filter((part) => part.length > 0);
}

export function RecipientField({
  label,
  values,
  onChange,
  input,
  onInputChange,
  autoFocus,
  disabled,
}: RecipientFieldProps): React.ReactNode {
  const commit = (raw: string): void => {
    const parts = splitAddresses(raw);
    if (parts.length > 0) onChange(uniqueAddresses([...values, ...parts]));
    onInputChange('');
  };

  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.body}>
        {values.map((value) => {
          const valid = isValidEmail(value);
          return (
            <TouchableOpacity
              key={value}
              style={[styles.chip, !valid && styles.chipInvalid]}
              onPress={() => onChange(values.filter((candidate) => candidate !== value))}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`${valid ? 'Remove' : 'Remove invalid address'} ${value}`}
            >
              <Text style={[styles.chipText, !valid && styles.chipTextInvalid]} numberOfLines={1}>
                {value}
              </Text>
            </TouchableOpacity>
          );
        })}
        <TextInput
          value={input}
          onChangeText={(text: string) => {
            if (/[,;\s]$/.test(text) && text.trim().length > 0) {
              commit(text);
            } else {
              onInputChange(text);
            }
          }}
          onBlur={() => {
            if (input.trim().length > 0) commit(input);
          }}
          onSubmitEditing={() => {
            if (input.trim().length > 0) commit(input);
          }}
          onKeyPress={(event: any) => {
            if (event?.nativeEvent?.key === 'Backspace' && input.length === 0 && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          placeholder={values.length === 0 ? 'Add an email' : ''}
          placeholderTextColor={colors.muted}
          style={styles.input}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus={autoFocus}
          editable={!disabled}
          blurOnSubmit={false}
          returnKeyType="next"
          accessibilityLabel={label}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: spacing.xs,
    minHeight: 40,
  },
  label: {
    width: 40,
    color: colors.muted,
    fontSize: typography.fontSizes.base,
    paddingTop: spacing.sm,
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  chip: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.surfaceElevated,
    maxWidth: 260,
  },
  chipInvalid: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSubtle,
  },
  chipText: {
    color: colors.text,
    fontSize: typography.fontSizes.base,
  },
  chipTextInvalid: {
    color: colors.danger,
  },
  input: {
    flexGrow: 1,
    minWidth: 120,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    paddingVertical: spacing.sm,
  },
});
