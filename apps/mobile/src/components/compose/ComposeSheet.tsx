import React from 'react';
import { Modal, StyleSheet, TouchableOpacity, View } from 'react-native';
import { makeStyles, type ThemeColors } from '../../theme/ThemeProvider';
import { radii, spacing } from '../../theme/spacing';

export interface ComposeSheetProps {
  visible: boolean;
  onClose: () => void;
  children?: React.ReactNode;
  dismissLabel?: string;
}

export function ComposeSheet({ visible, onClose, children, dismissLabel }: ComposeSheetProps): React.ReactNode {
  const styles = useStyles();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          activeOpacity={1}
          onPress={onClose}
          accessibilityLabel={dismissLabel ?? 'Dismiss'}
        />
        <View style={styles.sheet}>{children}</View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((colors: ThemeColors) => StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: colors.overlay,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  sheet: {
    backgroundColor: colors.modalBackground,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.base,
    paddingBottom: spacing.xxxl,
    maxHeight: '82%',
  },
}));
