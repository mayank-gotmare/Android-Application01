import { create } from 'zustand';
import api from '../api/axios';
import { toast } from './popupStore';

interface FavoriteState {
  favoriteIds: string[];
  loading: boolean;
  loaded: boolean;
  fetchFavorites: () => Promise<void>;
  toggleFavorite: (restaurantId: string, restaurantName?: string) => Promise<void>;
  isFavorite: (restaurantId: string) => boolean;
  clearFavorites: () => void;
}

export const useFavoriteStore = create<FavoriteState>((set, get) => ({
  favoriteIds: [],
  loading: false,
  loaded: false,

  fetchFavorites: async () => {
    set({ loading: true });
    try {
      const res = await api.get('/customer/favorites');
      if (res.data?.success && Array.isArray(res.data.data)) {
        const ids = res.data.data
          .map((item: any) => item?.id || item?.restaurant_id)
          .filter((id: unknown): id is string => typeof id === 'string' && id.length > 0);
        set({ favoriteIds: Array.from(new Set(ids)), loaded: true });
      }
    } catch {
      // Fail quietly for unauthenticated or cold-start glitches
    } finally {
      set({ loading: false });
    }
  },

  toggleFavorite: async (restaurantId, restaurantName) => {
    const previousIds = get().favoriteIds;
    const currentlyFav = previousIds.includes(restaurantId);
    const optimisticIds = currentlyFav
      ? previousIds.filter((id) => id !== restaurantId)
      : [...previousIds, restaurantId];

    set({ favoriteIds: optimisticIds });

    try {
      if (currentlyFav) {
        await api.delete(`/customer/favorites/${restaurantId}`);
        toast.info(
          'Removed from Favorites',
          restaurantName ? `${restaurantName} removed` : undefined
        );
      } else {
        await api.post(`/customer/favorites/${restaurantId}`);
        toast.success(
          'Saved to Favorites',
          restaurantName ? `${restaurantName} added to favorites` : undefined
        );
      }
    } catch (err: any) {
      // Revert optimistic state on failure
      set({ favoriteIds: previousIds });
      toast.error(
        'Favorites Update Failed',
        err?.response?.data?.error?.message || 'Sign in as a customer to save favorites.'
      );
    }
  },

  isFavorite: (restaurantId) => get().favoriteIds.includes(restaurantId),

  clearFavorites: () => set({ favoriteIds: [], loaded: false, loading: false }),
}));
