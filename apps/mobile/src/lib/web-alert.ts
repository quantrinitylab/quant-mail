/**
 * react-native-web ships Alert.alert as a no-op, so confirmations (log out, delete, ...)
 * silently do nothing in the web build. On web only, route Alert.alert to the browser's
 * native alert/confirm/prompt dialogs. Native platforms keep the real Alert.
 */
import { Alert, Platform } from 'react-native';

interface AlertButton {
  text?: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
}

export function installWebAlert(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;

  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = message ? `${title}\n\n${message}` : title;
    const list = buttons ?? [];
    const cancel = list.find((b) => b.style === 'cancel');
    const actions = list.filter((b) => b.style !== 'cancel');

    if (actions.length <= 1 && !cancel) {
      window.alert(text);
      actions[0]?.onPress?.();
      return;
    }

    if (actions.length === 1) {
      if (window.confirm(`${text}\n\nOK = ${actions[0].text ?? 'OK'}`)) actions[0].onPress?.();
      else cancel?.onPress?.();
      return;
    }

    const menu = actions.map((b, i) => `${i + 1}. ${b.text ?? ''}`).join('\n');
    const answer = window.prompt(`${text}\n\n${menu}\n\nType a number:`);
    const picked = answer ? actions[Number.parseInt(answer, 10) - 1] : undefined;
    if (picked) picked.onPress?.();
    else cancel?.onPress?.();
  };
}
