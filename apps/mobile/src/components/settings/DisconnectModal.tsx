import React from 'react';
import { ActivityIndicator, Modal, Text, TouchableOpacity, View } from 'react-native';
import { makeStyles, useTheme } from '../../theme/ThemeProvider';
import { radii, spacing, typography } from '../../theme/spacing';

export interface DisconnectModalProps {
  visible: boolean;
  email: string;
  isDisconnecting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  /** Error from the last disconnect attempt, shown inline instead of closing. */
  error?: string | null;
}

export function DisconnectModal({
  visible,
  email,
  isDisconnecting,
  onCancel,
  onConfirm,
  error,
}: DisconnectModalProps): React.ReactNode {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isDisconnecting) onCancel();
      }}
    >
      <View style={styles.overlay}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">
            Disconnect account?
          </Text>
          <Text style={styles.description}>
            QuantMail will stop syncing <Text style={styles.emailHighlight}>{email}</Text> and remove its cached
            mail from this device. The mailbox itself is not deleted.
          </Text>
          {error ? (
            <Text style={styles.errorText} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <View style={styles.buttonRow}>
            <TouchableOpacity
              style={[styles.button, styles.cancelButton]}
              onPress={onCancel}
              disabled={isDisconnecting}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.button, styles.disconnectButton]}
              onPress={onConfirm}
              disabled={isDisconnecting}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ busy: isDisconnecting, disabled: isDisconnecting }}
            >
              {isDisconnecting ? (
                <ActivityIndicator size="small" color={colors.danger} />
              ) : (
                <Text style={styles.disconnectText}>Disconnect</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  overlay: {
    flex: 1,
    backgroundColor: c.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: c.modalBackground,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radii.xl,
    padding: spacing.lg,
  },
  title: {
    fontSize: typography.fontSizes.md,
    fontWeight: typography.fontWeights.bold,
    color: c.text,
    marginBottom: spacing.sm,
  },
  description: {
    fontSize: typography.fontSizes.sm,
    color: c.textSecondary,
    lineHeight: typography.lineHeights.sm,
    marginBottom: spacing.lg,
  },
  emailHighlight: {
    color: c.text,
    fontWeight: typography.fontWeights.semibold,
  },
  errorText: {
    fontSize: typography.fontSizes.sm,
    color: c.danger,
    lineHeight: typography.lineHeights.sm,
    marginBottom: spacing.md,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButton: {
    backgroundColor: c.surface,
    borderColor: c.border,
  },
  cancelText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.semibold,
    color: c.text,
  },
  disconnectButton: {
    backgroundColor: c.dangerSubtle,
    borderColor: c.danger,
  },
  disconnectText: {
    fontSize: typography.fontSizes.sm,
    fontWeight: typography.fontWeights.bold,
    color: c.danger,
  },
}));
