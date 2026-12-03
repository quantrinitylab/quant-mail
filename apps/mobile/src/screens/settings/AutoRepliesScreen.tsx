/** Automatic replies (Outlook iOS 099): toggle, time range, messages and audience -> prefs.autoReply. */

import React, { useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { InlineState, ObsidianSwitch, SettingsRow, SettingsSection } from '../../components/settings/SettingsPrimitives';
import { AutoReplyAudience, AutoReplyPrefs } from '../../lib/api-settings';
import { SubScreenProps, SubScreenShell, saveErrorText, useFieldStyles } from './SubScreenShell';

const AUDIENCES: { key: AutoReplyAudience; label: string }[] = [
  { key: 'none', label: 'No one outside' },
  { key: 'contacts', label: 'My contacts only' },
  { key: 'all', label: 'Everyone' },
];

const MESSAGE_MAX = 10000;
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** ISO string -> "YYYY-MM-DD HH:MM" in local time for editing. */
function toLocalText(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "YYYY-MM-DD[ HH:MM]" (local) -> ISO, or null when empty, or undefined when invalid. */
function fromLocalText(text: string): string | null | undefined {
  const t = text.trim();
  if (!t) return null;
  const m = DATE_TIME_RE.exec(t);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0));
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

export function AutoRepliesScreen({ prefs, onSave, onBack }: SubScreenProps): React.ReactNode {
  const f = useFieldStyles();
  const { colors } = useTheme();
  const current = prefs.autoReply;
  const [enabled, setEnabled] = useState(current?.enabled === true);
  const [useRange, setUseRange] = useState(Boolean(current?.start || current?.end));
  const [startText, setStartText] = useState(toLocalText(current?.start));
  const [endText, setEndText] = useState(toLocalText(current?.end));
  const [internalMessage, setInternalMessage] = useState(current?.internalMessage ?? '');
  const [externalMessage, setExternalMessage] = useState(current?.externalMessage ?? '');
  const [audience, setAudience] = useState<AutoReplyAudience>(current?.externalAudience ?? 'none');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    let start: string | null = null;
    let end: string | null = null;
    if (useRange) {
      const s = fromLocalText(startText);
      const e = fromLocalText(endText);
      if (s === undefined || e === undefined) {
        setError('Enter dates as YYYY-MM-DD or YYYY-MM-DD HH:MM.');
        return;
      }
      if (s && e && new Date(e).getTime() <= new Date(s).getTime()) {
        setError('The end time must be after the start time.');
        return;
      }
      start = s;
      end = e;
    }
    if (enabled && !internalMessage.trim() && !externalMessage.trim()) {
      setError('Write a reply message before turning automatic replies on.');
      return;
    }
    const next: AutoReplyPrefs = {
      enabled,
      start,
      end,
      internalMessage,
      externalMessage,
      externalAudience: audience,
    };
    setSaving(true);
    try {
      await onSave({ autoReply: next });
      onBack();
    } catch (err) {
      setError(saveErrorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SubScreenShell title="Automatic replies" onBack={onBack} onDone={save} doneBusy={saving} doneDisabled={saving}>
      {error ? <InlineState error={error} /> : null}

      <SettingsSection footer="QuantMail replies at most once to each sender every 4 days.">
        <SettingsRow
          label="Automatic replies"
          rightElement={
            <ObsidianSwitch value={enabled} onValueChange={setEnabled} accessibilityLabel="Automatic replies" />
          }
        />
        <SettingsRow
          label="Reply within a time range"
          subtitle="Send replies only during a time period"
          isLast
          rightElement={
            <ObsidianSwitch value={useRange} onValueChange={setUseRange} accessibilityLabel="Reply within a time range" />
          }
        />
      </SettingsSection>

      {useRange ? (
        <View>
          <Text style={f.label}>Starts</Text>
          <TextInput
            style={f.input}
            value={startText}
            onChangeText={setStartText}
            placeholder="YYYY-MM-DD HH:MM (blank = now)"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Start time"
          />
          <Text style={f.label}>Ends</Text>
          <TextInput
            style={f.input}
            value={endText}
            onChangeText={setEndText}
            placeholder="YYYY-MM-DD HH:MM (blank = until switched off)"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="End time"
          />
        </View>
      ) : null}

      <Text style={f.label}>Reply to everyone with</Text>
      <View style={f.chipRow}>
        {AUDIENCES.map((a) => {
          const on = a.key === audience;
          return (
            <TouchableOpacity
              key={a.key}
              style={[f.chip, on && f.chipOn]}
              onPress={() => setAudience(a.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
            >
              <Text style={[f.chipText, on && f.chipTextOn]}>{a.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={f.label}>Message for people in my organization</Text>
      <TextInput
        style={[f.input, f.multiline]}
        value={internalMessage}
        onChangeText={(t: string) => setInternalMessage(t.slice(0, MESSAGE_MAX))}
        placeholder="I am away right now."
        placeholderTextColor={colors.muted}
        multiline
        accessibilityLabel="Internal reply message"
      />

      <Text style={f.label}>Message for everyone else</Text>
      <TextInput
        style={[f.input, f.multiline]}
        value={externalMessage}
        onChangeText={(t: string) => setExternalMessage(t.slice(0, MESSAGE_MAX))}
        placeholder="Thanks for your email. I will reply when I am back."
        placeholderTextColor={colors.muted}
        multiline
        accessibilityLabel="External reply message"
      />
    </SubScreenShell>
  );
}
