import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Paperclip } from 'lucide-react-native';
import { makeStyles, useTheme, type ThemeColors } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';
import { ActiveFormats, InlineKind, ListKind } from './markdown';

export interface FormattingToolbarProps {
  formats: ActiveFormats;
  expanded: boolean;
  linkOpen: boolean;
  onToggleExpanded: () => void;
  onInline: (kind: InlineKind) => void;
  onList: (kind: ListKind) => void;
  onOpenLink: () => void;
  onCloseLink: () => void;
  onSubmitLink: (url: string) => boolean;
  onAttach: () => void;
  onDone: () => void;
}

function ListGlyph({ numbered, color }: { numbered: boolean; color: string }): React.ReactNode {
  const styles = useStyles();
  return (
    <View style={styles.glyph}>
      {[1, 2, 3].map((n) => (
        <View key={n} style={styles.glyphRow}>
          {numbered ? (
            <Text style={[styles.glyphNumber, { color }]}>{n}</Text>
          ) : (
            <View style={[styles.glyphDot, { backgroundColor: color }]} />
          )}
          <View style={[styles.glyphLine, { backgroundColor: color }]} />
        </View>
      ))}
    </View>
  );
}

interface ToolButtonProps {
  label: string;
  active?: boolean;
  onPress: () => void;
  children: React.ReactNode;
  outlined?: boolean;
}

function ToolButton({ label, active, onPress, children, outlined }: ToolButtonProps): React.ReactNode {
  const styles = useStyles();
  return (
    <TouchableOpacity
      style={[styles.tool, active && styles.toolActive, outlined && styles.toolOutlined]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
    >
      {children}
    </TouchableOpacity>
  );
}

export function FormattingToolbar({
  formats,
  expanded,
  linkOpen,
  onToggleExpanded,
  onInline,
  onList,
  onOpenLink,
  onCloseLink,
  onSubmitLink,
  onAttach,
  onDone,
}: FormattingToolbarProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState(false);

  useEffect(() => {
    if (!linkOpen) {
      setUrl('');
      setUrlError(false);
    }
  }, [linkOpen]);

  if (linkOpen) {
    return (
      <View style={styles.bar}>
        <TextInput
          value={url}
          onChangeText={(text: string) => {
            setUrl(text);
            setUrlError(false);
          }}
          placeholder="Paste or type a link"
          placeholderTextColor={colors.muted}
          style={[styles.linkInput, urlError && styles.linkInputError]}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="done"
          onSubmitEditing={() => {
            if (!onSubmitLink(url)) setUrlError(true);
          }}
          accessibilityLabel="Link address"
        />
        <TouchableOpacity
          style={styles.textButton}
          onPress={() => {
            if (!onSubmitLink(url)) setUrlError(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="Add link"
        >
          <Text style={styles.textButtonAccent}>Add</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.textButton}
          onPress={onCloseLink}
          accessibilityRole="button"
          accessibilityLabel="Cancel link"
        >
          <Text style={styles.textButtonMuted}>Cancel</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!expanded) {
    return (
      <View style={styles.bar}>
        <ToolButton label="Show text formatting" onPress={onToggleExpanded} outlined>
          <Text style={styles.aa}>Aa</Text>
        </ToolButton>
        <ToolButton label="Attach file" onPress={onAttach}>
          <Paperclip size={18} color={colors.textSecondary} />
        </ToolButton>
        <View style={styles.spacer} />
        <TouchableOpacity style={styles.textButton} onPress={onDone} accessibilityRole="button" accessibilityLabel="Hide keyboard">
          <Text style={styles.textButtonAccent}>Done</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.bar}>
      <ToolButton label="Hide text formatting" onPress={onToggleExpanded}>
        <Text style={styles.chevrons}>{'\u00AB'}</Text>
      </ToolButton>
      <ToolButton label="Bold" active={formats.bold} onPress={() => onInline('bold')}>
        <Text style={[styles.glyphText, styles.bold, formats.bold && styles.glyphTextActive]}>B</Text>
      </ToolButton>
      <ToolButton label="Italic" active={formats.italic} onPress={() => onInline('italic')}>
        <Text style={[styles.glyphText, styles.italic, formats.italic && styles.glyphTextActive]}>I</Text>
      </ToolButton>
      <ToolButton label="Underline" active={formats.underline} onPress={() => onInline('underline')}>
        <Text style={[styles.glyphText, styles.underline, formats.underline && styles.glyphTextActive]}>U</Text>
      </ToolButton>
      <View style={styles.divider} />
      <ToolButton label="Bulleted list" active={formats.bullet} onPress={() => onList('bullet')}>
        <ListGlyph numbered={false} color={formats.bullet ? colors.accent : colors.textSecondary} />
      </ToolButton>
      <ToolButton label="Numbered list" active={formats.numbered} onPress={() => onList('numbered')}>
        <ListGlyph numbered color={formats.numbered ? colors.accent : colors.textSecondary} />
      </ToolButton>
      <ToolButton label="Insert link" onPress={onOpenLink}>
        <Text style={[styles.glyphText, styles.underline]}>Link</Text>
      </ToolButton>
      <View style={styles.spacer} />
      <TouchableOpacity style={styles.textButton} onPress={onDone} accessibilityRole="button" accessibilityLabel="Hide keyboard">
        <Text style={styles.textButtonAccent}>Done</Text>
      </TouchableOpacity>
    </View>
  );
}

const useStyles = makeStyles((colors: ThemeColors) => StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    minHeight: 48,
  },
  spacer: {
    flex: 1,
  },
  tool: {
    minWidth: 40,
    height: 36,
    paddingHorizontal: spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  toolActive: {
    backgroundColor: colors.accentSubtle,
  },
  toolOutlined: {
    borderWidth: 1,
    borderColor: colors.accent,
  },
  aa: {
    color: colors.accent,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  chevrons: {
    color: colors.accent,
    fontSize: typography.fontSizes.lg,
    fontWeight: typography.fontWeights.bold,
  },
  glyphText: {
    color: colors.textSecondary,
    fontSize: typography.fontSizes.md,
  },
  glyphTextActive: {
    color: colors.accent,
  },
  bold: {
    fontWeight: typography.fontWeights.heavy,
  },
  italic: {
    fontStyle: 'italic',
    fontWeight: typography.fontWeights.semibold,
  },
  underline: {
    textDecorationLine: 'underline',
    fontWeight: typography.fontWeights.semibold,
  },
  divider: {
    width: 1,
    height: 20,
    backgroundColor: colors.border,
    marginHorizontal: spacing.xs,
  },
  glyph: {
    gap: 2,
    width: 18,
  },
  glyphRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    height: 6,
  },
  glyphDot: {
    width: 3,
    height: 3,
    borderRadius: 2,
  },
  glyphNumber: {
    fontSize: 6,
    width: 4,
    lineHeight: 7,
  },
  glyphLine: {
    flex: 1,
    height: 2,
    borderRadius: 1,
  },
  textButton: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  textButtonAccent: {
    color: colors.accent,
    fontSize: typography.fontSizes.base,
    fontWeight: typography.fontWeights.semibold,
  },
  textButtonMuted: {
    color: colors.muted,
    fontSize: typography.fontSizes.base,
  },
  linkInput: {
    flex: 1,
    color: colors.text,
    fontSize: typography.fontSizes.base,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  linkInputError: {
    borderColor: colors.danger,
  },
}));
