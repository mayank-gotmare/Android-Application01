import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import api from '../api/axios';

export interface CartItem {
  menu_item_id: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string;
  customizations?: string[] | Record<string, string[]>;
}

interface CartTotals {
  itemSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
}

interface CartState {
  restaurantId: string | null;
  items: CartItem[];
  addItem: (item: CartItem, restaurantId: string) => void;
  removeItem: (menuItemId: string) => void;
  updateQuantity: (menuItemId: string, quantity: number) => void;
  clearCart: () => void;
  syncFromServer: () => Promise<void>;
  syncToServer: () => Promise<void>;
  getTotals: () => CartTotals;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      restaurantId: null,
      items: [],

      addItem: (item, restaurantId) => {
        set((state) => {
          // If adding from a different restaurant, clear the cart first
          if (state.restaurantId && state.restaurantId !== restaurantId) {
            return {
              restaurantId,
              items: [item],
            };
          }

          const existingItemIndex = state.items.findIndex(
            (i) => i.menu_item_id === item.menu_item_id
          );

          if (existingItemIndex >= 0) {
            const newItems = [...state.items];
            newItems[existingItemIndex].quantity += item.quantity;
            return { restaurantId, items: newItems };
          }

          return {
            restaurantId,
            items: [...state.items, item],
          };
        });
      },

      removeItem: (menuItemId) => {
        set((state) => {
          const newItems = state.items.filter((i) => i.menu_item_id !== menuItemId);
          return {
            items: newItems,
            // Clear restaurantId if cart becomes empty
            restaurantId: newItems.length === 0 ? null : state.restaurantId,
          };
        });
      },

      updateQuantity: (menuItemId, quantity) => {
        set((state) => {
          if (quantity <= 0) {
            const newItems = state.items.filter((i) => i.menu_item_id !== menuItemId);
            return {
              items: newItems,
              restaurantId: newItems.length === 0 ? null : state.restaurantId,
            };
          }

          return {
            items: state.items.map((i) =>
              i.menu_item_id === menuItemId ? { ...i, quantity } : i
            ),
          };
        });
      },

      clearCart: () => {
        set({ restaurantId: null, items: [] });
        if (typeof window !== 'undefined' && window.localStorage?.getItem('token')) {
          void api.delete('/cart').catch(() => undefined);
        }
      },

      syncToServer: async () => {
        if (typeof window === 'undefined' || !window.localStorage?.getItem('token')) return;
        const { restaurantId, items } = get();
        try {
          if (!restaurantId || items.length === 0) {
            await api.delete('/cart');
          } else {
            await api.put('/cart', { restaurant_id: restaurantId, items });
          }
        } catch {
          // Non-fatal: local cart remains source of truth offline
        }
      },

      syncFromServer: async () => {
        if (typeof window === 'undefined' || !window.localStorage?.getItem('token')) return;
        try {
          const { data } = await api.get('/cart');
          if (data?.success && data.data?.restaurant_id && Array.isArray(data.data.items) && data.data.items.length > 0) {
            set({
              restaurantId: data.data.restaurant_id,
              items: data.data.items,
            });
          }
        } catch {
          // Non-fatal
        }
      },

      getTotals: () => {
        const state = get();
        const itemSubtotal = state.items.reduce(
          (sum, item) => sum + Number(item.price) * item.quantity,
          0
        );

        // Standard fees as defined in MVP backend
        const deliveryFee = itemSubtotal > 0 ? 20 : 0;
        const platformFee = itemSubtotal > 0 ? 5 : 0;
        const taxAmount = itemSubtotal * 0.02;
        const totalAmount = itemSubtotal + deliveryFee + platformFee + taxAmount;

        return {
          itemSubtotal,
          deliveryFee,
          platformFee,
          taxAmount,
          totalAmount,
        };
      },
    }),
    {
      name: 'tastifyy-cart', // key in local storage
    }
  )
);
