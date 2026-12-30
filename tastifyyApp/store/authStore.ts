import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api/axios';
import { socketService } from '../api/socket';
import { useActiveOrderStore } from './activeOrderStore';
import { useNotificationStore } from './notificationStore';
import { useFavoriteStore } from './favoriteStore';
import { useCartStore } from './cartStore';
import { resetSessionLocationState, useLocationStore } from './locationStore';
import { registerAndSyncPushToken, unregisterPushToken } from '../utils/pushNotifications';
import { signOutGoogleSafely } from '../utils/googleAuth';

export type UserRole = 'customer' | 'restaurant_partner' | 'delivery_partner' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  phone: string;
  role: UserRole;
  profile_photo_url?: string;
  is_active: boolean;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  refreshToken: string | null;
  loading: boolean;
  initialized: boolean;

  setAuth: (user: AuthUser, token: string, refreshToken?: string | null) => Promise<void>;
  updateUser: (partial: Partial<AuthUser>) => void;
  clearAuth: () => Promise<void>;
  initAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  refreshToken: null,
  loading: false,
  initialized: false,

  setAuth: async (user, token, refreshToken) => {
    await AsyncStorage.setItem('token', token);
    if (refreshToken) {
      await AsyncStorage.setItem('refresh_token', refreshToken);
    }
    socketService.disconnect();
    set({
      user,
      token,
      refreshToken: refreshToken ?? get().refreshToken,
      initialized: true,
    });
    socketService.connect(user.role, user.id, token);
    void registerAndSyncPushToken();
    resetSessionLocationState();
    void useLocationStore.getState().detectLiveLocation(true);
  },

  updateUser: (partial) => {
    set((state) => ({
      user: state.user ? { ...state.user, ...partial } : null,
    }));
  },

  clearAuth: async () => {
    await AsyncStorage.multiRemove(['token', 'refresh_token']);
    set({ user: null, token: null, refreshToken: null, initialized: true });
    socketService.disconnect();
    // Clear UI session caches & prior Google picker selection so account switching starts fresh
    useActiveOrderStore.setState({ activeOrder: null, isOrderDismissed: false, dismissedOrderId: null });
    useNotificationStore.getState().clearNotifications();
    useFavoriteStore.getState().clearFavorites();
    useCartStore.getState().clearCart();
    resetSessionLocationState();
    void signOutGoogleSafely();
  },

  initAuth: async () => {
    set({ loading: true });
    try {
      const [token, refreshToken] = await Promise.all([
        AsyncStorage.getItem('token'),
        AsyncStorage.getItem('refresh_token'),
      ]);
      if (!token) {
        set({ initialized: true, loading: false });
        return;
      }
      set({ token, refreshToken });
      const response = await api.get('/auth/me');
      if (response.data.success) {
        const latestToken = (await AsyncStorage.getItem('token')) || token;
        const latestRefresh = await AsyncStorage.getItem('refresh_token');
        set({
          user: response.data.user,
          token: latestToken,
          refreshToken: latestRefresh,
          loading: false,
          initialized: true,
        });
        socketService.connect(response.data.user.role, response.data.user.id, latestToken);
        void registerAndSyncPushToken();
        resetSessionLocationState();
      } else {
        await get().clearAuth();
        set({ loading: false });
      }
    } catch {
      // Expired or invalid token
      await get().clearAuth();
      set({ loading: false, initialized: true });
    }
  },

  logout: async () => {
    try {
      await unregisterPushToken();
      const refresh_token = await AsyncStorage.getItem('refresh_token');
      await api.post('/auth/logout', refresh_token ? { refresh_token } : undefined);
    } catch {
      // Ignore logout API errors before clearing local session
    }
    await get().clearAuth();
  },
}));
