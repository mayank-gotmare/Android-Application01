import { create } from 'zustand';
import * as Haptics from 'expo-haptics';

export type PopupType = 'success' | 'danger' | 'warning' | 'info' | 'brand';

export interface ToastConfig {
  id: string;
  type: PopupType;
  message: string;
  description?: string;
  duration?: number;
  icon?: string;
}

export interface PopupConfig {
  id: string;
  type: PopupType;
  title: string;
  message: string;
  icon?: string;
  primaryButtonText?: string;
  onPrimaryPress?: () => void;
  secondaryButtonText?: string;
  onSecondaryPress?: () => void;
  destructive?: boolean;
  dismissable?: boolean;
}

interface PopupState {
  toast: ToastConfig | null;
  popup: PopupConfig | null;

  showToast: (config: Omit<ToastConfig, 'id'>) => void;
  hideToast: () => void;

  showPopup: (config: Omit<PopupConfig, 'id'>) => void;
  hidePopup: () => void;
}

export const usePopupStore = create<PopupState>((set) => ({
  toast: null,
  popup: null,

  showToast: (config) => {
    // Provide haptic feedback
    try {
      if (config.type === 'danger') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      } else if (config.type === 'warning') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else if (config.type === 'success') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    } catch (_) {}

    set({
      toast: {
        ...config,
        id: Math.random().toString(36).substring(7),
        duration: config.duration ?? 3500,
      },
    });
  },

  hideToast: () => set({ toast: null }),

  showPopup: (config) => {
    try {
      if (config.type === 'danger' || config.destructive) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      } else if (config.type === 'success') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
    } catch (_) {}

    set({
      popup: {
        ...config,
        id: Math.random().toString(36).substring(7),
        dismissable: config.dismissable ?? true,
      },
    });
  },

  hidePopup: () => set({ popup: null }),
}));

// Convenience helper wrappers
export const toast = {
  success: (message: string, description?: string, duration?: number) => {
    usePopupStore.getState().showToast({
      type: 'success',
      message,
      description,
      duration,
    });
  },
  error: (message: string, description?: string, duration?: number) => {
    usePopupStore.getState().showToast({
      type: 'danger',
      message,
      description,
      duration,
    });
  },
  warning: (message: string, description?: string, duration?: number) => {
    usePopupStore.getState().showToast({
      type: 'warning',
      message,
      description,
      duration,
    });
  },
  info: (message: string, description?: string, duration?: number) => {
    usePopupStore.getState().showToast({
      type: 'info',
      message,
      description,
      duration,
    });
  },
  brand: (message: string, description?: string, duration?: number) => {
    usePopupStore.getState().showToast({
      type: 'brand',
      message,
      description,
      duration,
    });
  },
};

export const popup = {
  alert: (title: string, message: string, type: PopupType = 'info', onOk?: () => void) => {
    usePopupStore.getState().showPopup({
      type,
      title,
      message,
      primaryButtonText: 'OK',
      onPrimaryPress: onOk,
    });
  },
  success: (title: string, message: string, onOk?: () => void) => {
    usePopupStore.getState().showPopup({
      type: 'success',
      title,
      message,
      primaryButtonText: 'Great!',
      onPrimaryPress: onOk,
    });
  },
  error: (title: string, message: string, onOk?: () => void) => {
    usePopupStore.getState().showPopup({
      type: 'danger',
      title,
      message,
      primaryButtonText: 'Got It',
      onPrimaryPress: onOk,
      destructive: true,
    });
  },
  confirm: ({
    title,
    message,
    confirmText = 'Confirm',
    cancelText = 'Cancel',
    onConfirm,
    onCancel,
    destructive = false,
    type = destructive ? 'danger' : 'brand',
  }: {
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    onConfirm: () => void;
    onCancel?: () => void;
    destructive?: boolean;
    type?: PopupType;
  }) => {
    usePopupStore.getState().showPopup({
      type,
      title,
      message,
      primaryButtonText: confirmText,
      secondaryButtonText: cancelText,
      destructive,
      onPrimaryPress: onConfirm,
      onSecondaryPress: onCancel,
    });
  },
};
