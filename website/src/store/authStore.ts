import { create } from 'zustand';
import { isAxiosError } from 'axios';
import api, { setUnauthorizedHandler } from '../api/axios';
import socketService from '../api/socket';
import { useActiveOrderStore } from './activeOrderStore';
import { useFavoriteStore } from './favoriteStore';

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
  loading: boolean;
  initialized: boolean;

  // Actions
  setAuth: (user: AuthUser, token: string) => void;
  clearAuth: () => void;
  initAuth: () => Promise<void>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: localStorage.getItem('token'),
  loading: false,
  initialized: false,

  setAuth: (user, token) => {
    localStorage.setItem('token', token);
    set({ user, token, initialized: true });
    socketService.connect(user.role, user.id);
  },

  clearAuth: () => {
    localStorage.removeItem('token');
    set({ user: null, token: null, initialized: true });
    useActiveOrderStore.getState().setActiveOrder(null);
    useFavoriteStore.getState().clearFavorites();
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
      await api.post('/auth/logout');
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
