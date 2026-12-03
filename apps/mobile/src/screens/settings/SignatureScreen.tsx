/** Signature editor: prefs.signature (<= 10000 chars) and prefs.signatureEnabled. */

import React, { useState } from 'react';
import { Text, TextInput } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { InlineState, ObsidianSwitch, SettingsRow, SettingsSection } from '../../components/settings/SettingsPrimitives';
import { SubScreenProps, SubScreenShell, saveErrorText, useFieldStyles } from './SubScreenShell';

const SIGNATURE_MAX = 10000;

export function SignatureScreen({ prefs, onSave, onBack }: SubScreenProps): React.ReactNode {
  const f = useFieldStyles();
  const { colors } = useTheme();
  const [signature, setSignature] = useState(typeof prefs.signature === 'string' ? prefs.signature : '');
  const [enabled, setEnabled] = useState(prefs.signatureEnabled === true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ signature, signatureEnabled: enabled && signature.trim().length > 0 });
      onBack();
    } catch (err) {
      setError(saveErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SubScreenShell title="Signature" onBack={onBack} onDone={save} doneBusy={saving} doneDisabled={saving}>
      {error ? <InlineState error={error} /> : null}
      <SettingsSection footer="When on, the signature is added to the bottom of new messages. You can also insert it from the compose toolbar.">
        <SettingsRow
          label="Use signature"
          isLast
          rightElement={
            <ObsidianSwitch value={enabled} onValueChange={setEnabled} accessibilityLabel="Use signature" />
          }
        />
      </SettingsSection>
      <Text style={f.label}>Signature text</Text>
      <TextInput
        style={[f.input, f.multiline]}
        value={signature}
        onChangeText={(text: string) => setSignature(text.slice(0, SIGNATURE_MAX))}
        placeholder="Best regards,"
        placeholderTextColor={colors.muted}
        multiline
        accessibilityLabel="Signature text"
      />
      <Text style={f.help}>
        {signature.length} / {SIGNATURE_MAX}
      </Text>
    </SubScreenShell>
  );
}
