/** Change password -> POST /v1/auth/password (204). Wrong current password answers 403 INVALID_CREDENTIALS. */

import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { InlineState } from '../../components/settings/SettingsPrimitives';
import { changePassword, errorText } from '../../lib/api-settings';
import { isApiError } from '../../lib/api-client';
import { SubScreenShell, useFieldStyles } from './SubScreenShell';

const MIN_PASSWORD_LENGTH = 8;

export function ChangePasswordScreen({ onBack }: { onBack: () => void }): React.ReactNode {
  const f = useFieldStyles();
  const { colors } = useTheme();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (saving) return;
    setError(null);
    if (!current) return setError('Enter your current password.');
    if (next.length < MIN_PASSWORD_LENGTH) return setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
    if (next !== confirm) return setError('The new passwords do not match.');
    if (next === current) return setError('Choose a password different from your current one.');
    setSaving(true);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      if (isApiError(err) && (err.status === 403 || err.code === 'INVALID_CREDENTIALS')) {
        setError('Your current password is incorrect.');
      } else {
        setError(errorText(err, 'Could not change your password.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const canSubmit = !saving && current.length > 0 && next.length > 0 && confirm.length > 0;

  return (
    <SubScreenShell title="Change password" onBack={onBack}>
      {error ? <InlineState error={error} /> : null}
      <Text style={f.label}>Current password</Text>
      <TextInput
        style={f.input}
        value={current}
        onChangeText={(t: string) => {
          setCurrent(t);
          setDone(false);
        }}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Current password"
      />
      <Text style={f.label}>New password</Text>
      <TextInput
        style={f.input}
        value={next}
        onChangeText={setNext}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        placeholderTextColor={colors.muted}
        accessibilityLabel="New password"
      />
      <Text style={f.help}>At least {MIN_PASSWORD_LENGTH} characters.</Text>
      <Text style={f.label}>Confirm new password</Text>
      <TextInput
        style={f.input}
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        placeholderTextColor={colors.muted}
        accessibilityLabel="Confirm new password"
      />
      <TouchableOpacity
        style={[f.primaryButton, !canSubmit && f.primaryButtonDisabled]}
        onPress={submit}
        disabled={!canSubmit}
        accessibilityRole="button"
        accessibilityLabel="Change password"
      >
        <Text style={f.primaryButtonText}>{saving ? 'Changing…' : 'Change password'}</Text>
      </TouchableOpacity>
      {done ? <Text style={f.notice}>Your password has been changed.</Text> : null}
    </SubScreenShell>
  );
}
