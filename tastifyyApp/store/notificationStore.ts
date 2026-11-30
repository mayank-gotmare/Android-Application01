import { create } from 'zustand';
import api from '../api/axios';
import { toast } from './popupStore';

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  is_read: boolean;
  created_at: string;
  order_id?: string | null;
}

interface NotificationState {
  notifications: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  fetchNotifications: () => Promise<void>;
  markAsRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  addIncoming: (notification: NotificationItem) => void;
  clearNotifications: () => void;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  notifications: [],
  unreadCount: 0,
  loading: false,

  fetchNotifications: async () => {
    set({ loading: true });
    try {
      const res = await api.get('/notifications');
      if (res.data?.success) {
        const items: NotificationItem[] = res.data.data || [];
        const unread = items.filter((n) => !n.is_read).length;
        set({ notifications: items, unreadCount: unread });
      }
    } catch (err: any) {
      if (err?.response?.status !== 401 && err?.response?.status !== 403 && err?.response?.status !== 429) {
        console.warn('Failed to fetch notifications:', err);
      }
    } finally {
      set({ loading: false });
    }
  },

  markAsRead: async (id: string) => {
    const prev = get().notifications;
    const target = prev.find((n) => n.id === id);
    if (!target || target.is_read) return;

    const updated = prev.map((n) => (n.id === id ? { ...n, is_read: true } : n));
    set({
      notifications: updated,
      unreadCount: updated.filter((n) => !n.is_read).length,
    });

    try {
      await api.patch(`/notifications/${id}/read`);
    } catch (_) {
      // Revert if network fails
      set({
        notifications: prev,
        unreadCount: prev.filter((n) => !n.is_read).length,
      });
    }
  },

  markAllRead: async () => {
    const prev = get().notifications;
    if (get().unreadCount === 0) return;

    const updated = prev.map((n) => ({ ...n, is_read: true }));
    set({ notifications: updated, unreadCount: 0 });

    try {
      await api.patch('/notifications/read-all');
      toast.success('All Caught Up', 'All notifications marked as read');
    } catch (_) {
      set({
        notifications: prev,
        unreadCount: prev.filter((n) => !n.is_read).length,
      });
      toast.error('Update Failed', 'Could not mark notifications as read');
    }
  },

  addIncoming: (notification: NotificationItem) => {
    set((state) => {
      const exists = state.notifications.some((n) => n.id === notification.id);
      const nextList = exists ? state.notifications : [notification, ...state.notifications];
      return {
        notifications: nextList,
        unreadCount: nextList.filter((n) => !n.is_read).length,
      };
    });
    toast.brand(notification.title, notification.body, 4000);
  },

  clearNotifications: () => set({ notifications: [], unreadCount: 0 }),
}));
