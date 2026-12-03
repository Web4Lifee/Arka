import * as Haptics from 'expo-haptics';
import { Alert } from 'react-native';

export const haptic = {
  tap: () => {
    Haptics.selectionAsync().catch(() => {});
  },
  success: () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  },
  warning: () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  },
};

type ConfirmOptions = {
  title: string;
  message?: string;
  confirmText?: string;
  destructive?: boolean;
};

export function confirm({ title, message, confirmText = 'OK', destructive }: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmText, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export function notify(title: string, message?: string) {
  Alert.alert(title, message);
}

export function showError(error: unknown) {
  const message = error instanceof Error ? error.message : undefined;
  notify('Something went wrong', message);
}

export function attempt<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch (e) {
    showError(e);
    return undefined;
  }
}
