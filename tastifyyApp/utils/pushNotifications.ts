import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import api from '../api/axios';

const DEFAULT_ANDROID_CHANNEL_ID = 'tastifyy_orders';

let handlerConfigured = false;

export function isPushSupportedRuntime(): boolean {
  if (Platform.OS === 'web') return false;
  // Expo Go (StoreClient) removed remote Android FCM push notifications in SDK 53+
  return Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;
}

export function ensureNotificationHandlerConfigured() {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Gracefully ignore in unsupported runtimes
  }
}

export async function registerAndSyncPushToken(): Promise<string | null> {
  if (!isPushSupportedRuntime()) return null;

  ensureNotificationHandlerConfigured();

  try {
    if (Platform.OS === 'android') {
      const notificationsNs = Notifications as unknown as {
        AndroidImportance?: { MAX?: number };
      };
      await Notifications.setNotificationChannelAsync(DEFAULT_ANDROID_CHANNEL_ID, {
        name: 'Order & Delivery Updates',
        importance: notificationsNs.AndroidImportance?.MAX ?? 5,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#FF7900',
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }

    const deviceToken = await Notifications.getDevicePushTokenAsync();
    const token = typeof deviceToken?.data === 'string' ? deviceToken.data.trim() : '';
    if (!token) {
      return null;
    }

    await api.post('/auth/fcm-token', { token });
    return token;
  } catch (err: any) {
    // Non-blocking: missing google-services.json or Play Services should never crash auth
    console.warn('[Push] Unable to register FCM device token:', err?.message || err);
    return null;
  }
}

export async function unregisterPushToken(): Promise<void> {
  if (!isPushSupportedRuntime()) return;
  try {
    await api.delete('/auth/fcm-token');
  } catch {
    // Non-blocking: logout should always proceed even if offline
  }
}

export interface NotificationRouteData {
  orderId?: string;
  order_id?: string;
  type?: string;
  screen?: string;
  [key: string]: unknown;
}

export function attachNotificationListeners(options: {
  onReceive?: (notification: Notifications.Notification) => void;
  onTap?: (data: NotificationRouteData, response: Notifications.NotificationResponse) => void;
}): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }

  ensureNotificationHandlerConfigured();

  const receivedSub = Notifications.addNotificationReceivedListener((notification) => {
    options.onReceive?.(notification);
  });

  const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = (response?.notification?.request?.content?.data || {}) as NotificationRouteData;
    options.onTap?.(data, response);
  });

  Notifications.getLastNotificationResponseAsync()
    .then((lastResponse) => {
      if (lastResponse) {
        const data = (lastResponse.notification?.request?.content?.data || {}) as NotificationRouteData;
        options.onTap?.(data, lastResponse);
      }
    })
    .catch(() => {});

  return () => {
    receivedSub.remove();
    responseSub.remove();
  };
}

/**
 * Displays a sticky ongoing Android notification for active order tracking progress.
 */
export async function showActiveOrderOngoingNotification(params: {
  orderId: string;
  title: string;
  body: string;
}): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    ensureNotificationHandlerConfigured();
    await Notifications.scheduleNotificationAsync({
      identifier: `order-ongoing-${params.orderId}`,
      content: {
        title: params.title,
        body: params.body,
        sticky: true,
        data: { orderId: params.orderId, screen: 'order_tracking' },
      },
      trigger: null,
    });
  } catch {
    // Non-fatal in Expo Go / headless environments
  }
}

export async function dismissActiveOrderOngoingNotification(orderId: string): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.dismissNotificationAsync(`order-ongoing-${orderId}`);
  } catch {
    // Non-fatal
  }
}
