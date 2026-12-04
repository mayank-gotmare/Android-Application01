import { create } from 'zustand';
import api from '../api/axios';
import socketService from '../api/socket';

export const DISMISSED_ACTIVE_ORDER_KEY = 'dismissed_active_order_id';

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

const TERMINAL_STATUSES = new Set(['delivered', 'cancelled', 'rejected']);

function readDismissedOrderId(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(DISMISSED_ACTIVE_ORDER_KEY) : null;
  } catch {
    return null;
  }
}

function writeDismissedOrderId(orderId: string | null): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (orderId) {
      localStorage.setItem(DISMISSED_ACTIVE_ORDER_KEY, orderId);
    } else {
      localStorage.removeItem(DISMISSED_ACTIVE_ORDER_KEY);
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

interface OrderSocketPayload {
  orderId?: string;
  status?: string;
}

interface ActiveOrderState {
  activeOrder: ActiveOrder | null;
  isOrderDismissed: boolean;
  dismissedOrderId: string | null;
  isLoading: boolean;
  setActiveOrder: (order: ActiveOrder | null, forceShow?: boolean) => void;
  setIsOrderDismissed: (dismissed: boolean) => void;
  dismissActiveOrderBar: (orderId?: string) => void;
  restoreActiveOrderBar: (order?: ActiveOrder) => void;
  fetchActiveOrder: () => Promise<void>;
  setupSocketListeners: () => () => void;
}

export const useActiveOrderStore = create<ActiveOrderState>((set, get) => ({
  activeOrder: null,
  isOrderDismissed: false,
  dismissedOrderId: readDismissedOrderId(),
  isLoading: false,

  setActiveOrder: (order, forceShow = false) => {
    if (!order) {
      set({ activeOrder: null, isOrderDismissed: false });
      return;
    }

    if (forceShow) {
      writeDismissedOrderId(null);
      set({ activeOrder: order, isOrderDismissed: false, dismissedOrderId: null });
      return;
    }

    const storedDismissedId = get().dismissedOrderId ?? readDismissedOrderId();
    if (storedDismissedId && storedDismissedId === order.id) {
      set({ activeOrder: order, dismissedOrderId: storedDismissedId, isOrderDismissed: true });
      return;
    }

    if (storedDismissedId && storedDismissedId !== order.id) {
      writeDismissedOrderId(null);
    }

    set({ activeOrder: order, isOrderDismissed: false, dismissedOrderId: null });
  },

  setIsOrderDismissed: (isOrderDismissed) => {
    if (isOrderDismissed) {
      get().dismissActiveOrderBar();
    } else {
      get().restoreActiveOrderBar();
    }
  },

  dismissActiveOrderBar: (orderId) => {
    const targetId = orderId || get().activeOrder?.id || null;
    writeDismissedOrderId(targetId);
    set({ isOrderDismissed: true, dismissedOrderId: targetId });
  },

  restoreActiveOrderBar: (order) => {
    writeDismissedOrderId(null);
    set((state) => ({
      activeOrder: order || state.activeOrder,
      isOrderDismissed: false,
      dismissedOrderId: null,
    }));
  },

  fetchActiveOrder: async () => {
    try {
      set({ isLoading: true });
      const storedDismissedId = get().dismissedOrderId ?? readDismissedOrderId();
      const { data } = await api.get('/orders/my-orders');
      if (data.success && Array.isArray(data.data)) {
        const list = data.data as ActiveOrder[];
        const current = list.find((order) => isTrackableCustomerOrder(order));

        if (current) {
          const isSameDismissed = Boolean(storedDismissedId && storedDismissedId === current.id);
          if (storedDismissedId && !isSameDismissed) {
            writeDismissedOrderId(null);
          }
          set({
            activeOrder: current,
            dismissedOrderId: isSameDismissed ? storedDismissedId : null,
            isOrderDismissed: isSameDismissed,
            isLoading: false,
          });
        } else {
          if (storedDismissedId) {
            writeDismissedOrderId(null);
          }
          set({ activeOrder: null, dismissedOrderId: null, isOrderDismissed: false, isLoading: false });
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

    const handleUpdate = (payload: OrderSocketPayload) => {
      if (!payload?.orderId || !payload?.status) return;
      const current = get().activeOrder;
      if (!current || current.id !== payload.orderId) return;

      const normalizedStatus = payload.status.toLowerCase();
      if (TERMINAL_STATUSES.has(normalizedStatus)) {
        writeDismissedOrderId(null);
        set({ activeOrder: null, dismissedOrderId: null, isOrderDismissed: false });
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
