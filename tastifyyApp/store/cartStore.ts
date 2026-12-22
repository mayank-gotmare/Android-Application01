import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { popup, toast } from './popupStore';
import api from '../api/axios';

export interface CartItem {
  menu_item_id: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string;
  customizations?: any;
}

export interface CartTotals {
  itemSubtotal: number;
  deliveryFee: number;
  platformFee: number;
  taxAmount: number;
  totalAmount: number;
}

interface CartState {
  restaurantId: string | null;
  items: CartItem[];
  addItem: (restaurantId: string, item: CartItem) => void;
  removeItem: (menuItemId: string) => void;
  updateQuantity: (menuItemId: string, delta: number) => void;
  clearCart: () => void;
  syncFromServer: () => Promise<void>;
  syncToServer: () => Promise<void>;
  getTotal: () => number;
  getTotals: () => CartTotals;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      restaurantId: null,
      items: [],

      addItem: (newRestaurantId, item) =>
        set((state) => {
          if (state.restaurantId && state.restaurantId !== newRestaurantId) {
            popup.confirm({
              title: 'Replace Cart Items?',
              message: 'Your cart contains items from another restaurant. Do you want to clear your current cart and add items from here?',
              confirmText: 'Clear & Add',
              cancelText: 'Cancel',
              destructive: true,
              onConfirm: () => {
                useCartStore.getState().clearCart();
                useCartStore.getState().addItem(newRestaurantId, item);
              },
            });
            return state;
          }

          toast.success(`Added ${item.name}`, 'Item added to your order');

          const existingIndex = state.items.findIndex(
            (i) =>
              i.menu_item_id === item.menu_item_id &&
              JSON.stringify(i.customizations || {}) === JSON.stringify(item.customizations || {})
          );

          if (existingIndex >= 0) {
            const updated = [...state.items];
            updated[existingIndex].quantity += item.quantity;
            return {
              restaurantId: newRestaurantId,
              items: updated,
            };
          }

          return {
            restaurantId: newRestaurantId,
            items: [...state.items, item],
          };
        }),

      removeItem: (menuItemId) =>
        set((state) => {
          const updatedItems = state.items.filter((i) => i.menu_item_id !== menuItemId);
          return {
            items: updatedItems,
            restaurantId: updatedItems.length === 0 ? null : state.restaurantId,
          };
        }),

      updateQuantity: (menuItemId, delta) =>
        set((state) => {
          const updatedItems = state.items
            .map((i) => {
              if (i.menu_item_id === menuItemId) {
                return { ...i, quantity: i.quantity + delta };
              }
              return i;
            })
            .filter((i) => i.quantity > 0);

          return {
            items: updatedItems,
            restaurantId: updatedItems.length === 0 ? null : state.restaurantId,
          };
        }),

      clearCart: () => {
        set({ restaurantId: null, items: [] });
        void api.delete('/cart').catch(() => undefined);
      },

      syncToServer: async () => {
        const { restaurantId, items } = get();
        try {
          if (!restaurantId || items.length === 0) {
            await api.delete('/cart');
          } else {
            await api.put('/cart', { restaurant_id: restaurantId, items });
          }
        } catch {
          // Non-fatal
        }
      },

      syncFromServer: async () => {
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

      getTotal: () =>
        get().items.reduce((acc, curr) => acc + Number(curr.price) * curr.quantity, 0),

      getTotals: () => {
        const itemSubtotal = get().items.reduce(
          (acc, curr) => acc + Number(curr.price) * curr.quantity,
          0
        );
        const deliveryFee = itemSubtotal > 0 ? 20 : 0;
        const platformFee = itemSubtotal > 0 ? 5 : 0;
        const taxAmount = Number((itemSubtotal * 0.02).toFixed(2));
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
      name: 'tastifyy-cart-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
