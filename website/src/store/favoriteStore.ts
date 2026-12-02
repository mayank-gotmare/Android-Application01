import { create } from 'zustand';
import api from '../api/axios';
import { toast } from './popupStore';

export interface FavoriteRestaurant {
  id: string;
  name: string;
  logo_url?: string | null;
  cover_image_url?: string | null;
  cuisine_tags?: string[];
  avg_preparation_time_mins?: number;
  address_line?: string;
  city?: string;
  is_open?: boolean;
  is_pure_veg?: boolean;
  rating?: number;
}

interface FavoriteState {
  favorites: FavoriteRestaurant[];
  favoriteIds: string[];
  loading: boolean;
  loaded: boolean;
  fetchFavorites: () => Promise<void>;
  toggleFavorite: (restaurantId: string) => Promise<boolean>;
  clearFavorites: () => void;
}

export const useFavoriteStore = create<FavoriteState>((set, get) => ({
  favorites: [],
  favoriteIds: [],
  loading: false,
  loaded: false,

  fetchFavorites: async () => {
    try {
      set({ loading: true });
      const { data } = await api.get('/customer/favorites');
      if (data.success && Array.isArray(data.data)) {
        const list = data.data as FavoriteRestaurant[];
        set({
          favorites: list,
          favoriteIds: list.map((item) => item.id),
          loading: false,
          loaded: true,
        });
      } else {
        set({ favorites: [], favoriteIds: [], loading: false, loaded: true });
      }
    } catch {
      set({ loading: false });
    }
  },

  toggleFavorite: async (restaurantId: string) => {
    const currentlyFavorite = get().favoriteIds.includes(restaurantId);
    const prevFavorites = get().favorites;
    const prevIds = get().favoriteIds;

    if (currentlyFavorite) {
      set({
        favoriteIds: prevIds.filter((id) => id !== restaurantId),
        favorites: prevFavorites.filter((r) => r.id !== restaurantId),
      });
    } else {
      set({
        favoriteIds: [...prevIds, restaurantId],
      });
    }

    try {
      if (currentlyFavorite) {
        await api.delete(`/customer/favorites/${restaurantId}`);
        toast.info('Removed from favorites');
        return false;
      }

      await api.post(`/customer/favorites/${restaurantId}`);
      toast.success('Added to favorites');
      return true;
    } catch {
      set({ favorites: prevFavorites, favoriteIds: prevIds });
      toast.error('Unable to update favorites');
      return currentlyFavorite;
    }
  },

  clearFavorites: () => {
    set({ favorites: [], favoriteIds: [], loading: false, loaded: false });
  },
}));
