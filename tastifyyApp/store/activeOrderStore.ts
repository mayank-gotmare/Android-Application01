import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import api from '../api/axios';
import socketService from '../api/socket';

const DISMISSED_ORDER_KEY = 'dismissed_active_order_id';

export interface ActiveOrder {
  id: string;
  status: string;
  payment_method?: string;
  payment_status?: string;
  created_at: string;
  total_amount: number;
  restaurant?: {
    name: string;
    logo_url?: string;
  };
}

export function isTrackableCustomerOrder(order: {
  status?: string;
  payment_method?: string;
  payment_status?: string;
} | null | undefined): boolean {
  if (!order) return false;
  const status = String(order.status || '').toLowerCase();
  if (!ACTIVE_STATUSES.includes(status)) return false;
  if (order.payment_method && order.payment_method !== 'cod' && order.payment_status !== 'success') {
    return false;
  }
  return true;
}

export const ACTIVE_STATUSES = [
  'pending',
  'placed',
  'confirmed',
  'restaurant_confirmed',
  'accepted',
  'preparing',
  'ready',
  'ready_for_pickup',
  'rider_assigned',
  'picked_up',
  'out_for_delivery',
];

interface ActiveOrderState {
  activeOrder: ActiveOrder | null;
  isOrderDismissed: boolean;
  dismissedOrderId: string | null;
  isLoading: boolean;
  setActiveOrder: (order: ActiveOrder | null, forceShow?: boolean) => void;
  setIsOrderDismissed: (dismissed: boolean) => void;
  dismissActiveOrderBar: (orderId?: string) => Promise<void>;
  restoreActiveOrderBar: (order?: ActiveOrder) => Promise<void>;
  fetchActiveOrder: () => Promise<void>;
  setupSocketListeners: () => () => void;
}

export const useActiveOrderStore = create<ActiveOrderState>((set, get) => ({
  activeOrder: null,
  isOrderDismissed: false,
  dismissedOrderId: null,
  isLoading: false,

  setActiveOrder: (order, forceShow = false) => {
    if (!order) {
      set({ activeOrder: null });
      return;
    }

    const currentDismissedId = get().dismissedOrderId;
    if (forceShow) {
      AsyncStorage.removeItem(DISMISSED_ORDER_KEY).catch(() => undefined);
      set({ activeOrder: order, isOrderDismissed: false, dismissedOrderId: null });
      return;
    }

    const isSameDismissed = Boolean(currentDismissedId && currentDismissedId === order.id);
    if (!isSameDismissed && currentDismissedId && currentDismissedId !== order.id) {
      // Brand new active order placed -> reset prior order dismissal cleanly
      AsyncStorage.removeItem(DISMISSED_ORDER_KEY).catch(() => undefined);
      set({ activeOrder: order, isOrderDismissed: false, dismissedOrderId: null });
    } else {
      set({ activeOrder: order, isOrderDismissed: isSameDismissed });
    }
  },

  setIsOrderDismissed: (isOrderDismissed) => set({ isOrderDismissed }),

  dismissActiveOrderBar: async (orderId) => {
    const targetId = orderId || get().activeOrder?.id || null;
    if (targetId) {
      await AsyncStorage.setItem(DISMISSED_ORDER_KEY, targetId).catch(() => undefined);
    }
    set({ isOrderDismissed: true, dismissedOrderId: targetId });
  },

  restoreActiveOrderBar: async (order) => {
    await AsyncStorage.removeItem(DISMISSED_ORDER_KEY).catch(() => undefined);
    set((state) => ({
      activeOrder: order || state.activeOrder,
      isOrderDismissed: false,
      dismissedOrderId: null,
    }));
  },

  fetchActiveOrder: async () => {
    try {
      set({ isLoading: true });
      const storedDismissedId =
        get().dismissedOrderId || (await AsyncStorage.getItem(DISMISSED_ORDER_KEY).catch(() => null));
      const { data } = await api.get('/orders/my-orders');
      if (data.success && Array.isArray(data.data)) {
        const current = data.data.find((o: any) => isTrackableCustomerOrder(o));
        if (current) {
          const dismissedForCurrent = Boolean(storedDismissedId && storedDismissedId === current.id);
          set({
            activeOrder: current,
            dismissedOrderId: storedDismissedId,
            isOrderDismissed: dismissedForCurrent,
            isLoading: false,
          });
        } else {
          set({ activeOrder: null, isLoading: false });
        }
      } else {
        set({ activeOrder: null, isLoading: false });
      }
    } catch {
      set({ isLoading: false });
    }
  },

  setupSocketListeners: () => {
    const socket = socketService.getSocket();
    if (!socket) return () => {};

    const handleUpdate = (payload: any) => {
      if (!payload?.orderId) return;
      const current = get().activeOrder;
      if (!current || current.id !== payload.orderId) return;

      if (['delivered', 'cancelled', 'rejected'].includes(payload.status?.toLowerCase())) {
        set({ activeOrder: null, isOrderDismissed: false });
      } else {
        set({ activeOrder: { ...current, status: payload.status } });
      }
    };

    const events = [
      'order:restaurant_confirmed',
      'order:accepted',
      'order:preparing',
      'order:ready',
      'order:ready_for_pickup',
      'order:rider_assigned',
      'order:picked_up',
      'order:out_for_delivery',
      'order:delivered',
      'order:cancelled',
      'order:rejected',
      'order_status_update',
    ];
    events.forEach((ev) => socket.on(ev, handleUpdate));

    return () => {
      events.forEach((ev) => socket.off(ev, handleUpdate));
    };
  },
}));
