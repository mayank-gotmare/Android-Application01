import { create } from 'zustand';
import { isAxiosError } from 'axios';
import { googleLogout } from '@react-oauth/google';
import api, { setUnauthorizedHandler } from '../api/axios';
import socketService from '../api/socket';
import { useActiveOrderStore } from './activeOrderStore';
import { useCartStore } from './cartStore';
import { useFavoriteStore } from './favoriteStore';

export function getDefaultHomeForRole(role?: string): string {
  switch (role) {
    case 'restaurant_partner':
      return '/restaurant/dashboard';
    case 'delivery_partner':
      return '/delivery/dashboard';
    case 'admin':
      return '/admin/dashboard';
    case 'customer':
    default:
      return '/customer/home';
  }
}

export function logoutGoogleWebSafely(): void {
  try {
    if (typeof window !== 'undefined' && typeof googleLogout === 'function') {
      googleLogout();
    }
  } catch {
    // Ignore outside browser DOM contexts (e.g. SSR tests)
  }
}

export type UserRole = 'customer' | 'restaurant_partner' | 'delivery_partner' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email?: string;
  phone: string;
  role: UserRole;
  profile_photo_url?: string;
  is_active: boolean;
  created_at: string;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  refreshToken: string | null;
  loading: boolean;
  initialized: boolean;

  // Actions
  setAuth: (user: AuthUser, token: string, refreshToken?: string | null) => void;
  clearAuth: () => void;
  initAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: localStorage.getItem('token'),
  refreshToken: localStorage.getItem('refresh_token'),
  loading: false,
  initialized: false,

  setAuth: (user, token, refreshToken) => {
    localStorage.setItem('token', token);
    if (refreshToken) {
      localStorage.setItem('refresh_token', refreshToken);
    }
    set({
      user,
      token,
      refreshToken: refreshToken ?? get().refreshToken,
      initialized: true,
    });
    socketService.disconnect();
    socketService.connect(user.role, user.id);
  },

  clearAuth: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('refresh_token');
    set({ user: null, token: null, refreshToken: null, initialized: true });
    useActiveOrderStore.getState().setActiveOrder(null);
    useFavoriteStore.getState().clearFavorites();
    useCartStore.getState().clearCart();
    logoutGoogleWebSafely();
    socketService.disconnect();
  },

  // Called on every app mount — validates session with backend
  initAuth: async () => {
    const token = get().token;
    if (!token) {
      set({ initialized: true, loading: false });
      return;
    }

    set({ loading: true });
    try {
      const response = await api.get('/auth/me');
      if (response.data.success) {
        set({ user: response.data.user, loading: false, initialized: true });
        socketService.connect(response.data.user.role, response.data.user.id);
      } else {
        get().clearAuth();
        set({ loading: false });
      }
    } catch (err: unknown) {
      // 401/403 = expired/invalid token
      const status = isAxiosError(err) ? err.response?.status : undefined;
      if (status === 401 || status === 403) {
        get().clearAuth();
      }
      set({ loading: false, initialized: true });
    }
  },

  logout: async () => {
    try {
      const refresh_token = localStorage.getItem('refresh_token');
      await api.post('/auth/logout', refresh_token ? { refresh_token } : undefined);
    } catch {
      // Best-effort — clear locally regardless
    }
    get().clearAuth();
  },
}));

setUnauthorizedHandler(() => {
  const state = useAuthStore.getState();
  if (state.token || state.user) {
    state.clearAuth();
  }
});
