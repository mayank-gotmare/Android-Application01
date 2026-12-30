import { useEffect, useRef } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, ActivityIndicator, Image, StyleSheet } from 'react-native';
import { useAuthStore } from '../store/authStore';
import { useActiveOrderStore } from '../store/activeOrderStore';
import { useNotificationStore } from '../store/notificationStore';
import { attachNotificationListeners } from '../utils/pushNotifications';
import { BrandColors } from '../constants/theme';
import { PopUpProvider } from '../components/ui/PopUpMessage';

export default function RootLayout() {
  const { initAuth, initialized, user, loading } = useAuthStore();
  const segments = useSegments();

  useEffect(() => {
    initAuth();
  }, []);

  const hasNavigatedRef = useRef(false);
  const handledNotificationRef = useRef<string | null>(null);
  const userId = user?.id;
  const userRole = user?.role;

  useEffect(() => {
    if (!initialized || !userId) return;

    return attachNotificationListeners({
      onReceive: (notification) => {
        const data = (notification?.request?.content?.data || {}) as {
          orderId?: string;
          order_id?: string;
          type?: string;
        };
        const title = notification?.request?.content?.title || 'Order Update';
        const body = notification?.request?.content?.body || '';
        const orderId = data.orderId || data.order_id;

        if (title || body) {
          useNotificationStore.getState().addIncoming({
            id: notification.request.identifier || `push-${Date.now()}`,
            type: data.type || 'push',
            title,
            body,
            is_read: false,
            created_at: new Date().toISOString(),
            order_id: orderId || null,
          });
        }
        if (userRole === 'customer') {
          useActiveOrderStore.getState().fetchActiveOrder().catch(() => {});
        }
      },
      onTap: (data, response) => {
        const notificationId = response?.notification?.request?.identifier;
        if (notificationId && handledNotificationRef.current === notificationId) return;
        if (notificationId) handledNotificationRef.current = notificationId;

        const orderId = data.orderId || data.order_id;
        if (orderId && userRole === 'customer') {
          router.push({ pathname: '/(customer)/order/[id]', params: { id: orderId } });
          return;
        }
        switch (userRole) {
          case 'customer':
            router.push('/(customer)/orders');
            break;
          case 'restaurant_partner':
            router.push('/(restaurant)/dashboard');
            break;
          case 'delivery_partner':
            router.push('/(delivery)/home');
            break;
          case 'admin':
            router.push('/(admin)/dashboard');
            break;
        }
      },
    });
  }, [initialized, userId, userRole]);

  useEffect(() => {
    if (!initialized) return;

    // Only route automatically once on launch or when auth identity switches
    if (!hasNavigatedRef.current) {
      hasNavigatedRef.current = true;
      if (!user) {
        // Keep dedicated auth deep links (e.g. restaurant-login, delivery-login, admin-login) intact
        if (segments[0] === '(auth)') {
          return;
        }
        router.replace('/(auth)/login');
        return;
      }

      // Route based on role
      switch (user.role) {
        case 'customer':
          router.replace('/(customer)/home');
          break;
        case 'restaurant_partner':
          router.replace('/(restaurant)/dashboard');
          break;
        case 'delivery_partner':
          router.replace('/(delivery)/home');
          break;
        case 'admin':
          router.replace('/(admin)/dashboard');
          break;
        default:
          router.replace('/(auth)/login');
      }
    }
  }, [initialized, userId, userRole]);

  // Splash / loading state
  if (!initialized || loading) {
    return (
      <View style={styles.splash}>
        <View style={styles.logoCard}>
          <Image
            source={require('../assets/images/splash-icon.png')}
            style={styles.logoImage}
            resizeMode="cover"
          />
        </View>
        <View style={styles.accent} />
        <ActivityIndicator color={BrandColors.primary} style={{ marginTop: 24 }} />
      </View>
    );
  }

  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          animationDuration: 220,
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(customer)" />
        <Stack.Screen name="(restaurant)" />
        <Stack.Screen name="(delivery)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="onboarding" />
      </Stack>
      <StatusBar style="auto" />
      <PopUpProvider />
    </>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoCard: {
    width: 280,
    height: 100,
    borderRadius: 20,
    backgroundColor: BrandColors.background,
    overflow: 'hidden',
    shadowColor: BrandColors.primaryLight,
    shadowOpacity: 0.28,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  logoImage: {
    width: '100%',
    height: '100%',
  },
  accent: {
    width: 48,
    height: 3,
    borderRadius: 2,
    backgroundColor: BrandColors.secondary,
    marginTop: 24,
  },
});
