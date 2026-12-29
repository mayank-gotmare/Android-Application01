import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  Modal,
  Dimensions,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import { usePopupStore, PopupType } from '../../store/popupStore';

const { width } = Dimensions.get('window');

// Color & icon mapping helper based on existing color scheme
const getVariantConfig = (type: PopupType) => {
  switch (type) {
    case 'success':
      return {
        accent: BrandColors.secondary, // #269B24
        bgLight: BrandColors.secondaryLight, // #EAF7E8
        border: BrandColors.secondaryBorder, // #B2DDA9
        icon: 'checkmark-circle' as const,
      };
    case 'danger':
      return {
        accent: BrandColors.danger, // #DC2626
        bgLight: BrandColors.dangerLight, // #FFF1F2
        border: '#FECDD3',
        icon: 'alert-circle' as const,
      };
    case 'warning':
      return {
        accent: BrandColors.warning, // #D97706
        bgLight: '#FEF3C7',
        border: '#FDE68A',
        icon: 'warning' as const,
      };
    case 'info':
      return {
        accent: BrandColors.info, // #2563EB
        bgLight: '#EFF6FF',
        border: '#BFDBFE',
        icon: 'information-circle' as const,
      };
    case 'brand':
    default:
      return {
        accent: BrandColors.primary, // #FF7900
        bgLight: BrandColors.primaryLight, // #FFE4C2
        border: '#FFD7A8',
        icon: 'sparkles' as const,
      };
  }
};

/**
 * Top-floating animated Toast banner
 */
export function ToastBanner() {
  const insets = useSafeAreaInsets();
  const { toast, hideToast } = usePopupStore();
  const translateY = useRef(new Animated.Value(-120)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (toast) {
      if (timerRef.current) clearTimeout(timerRef.current);

      // Slide down spring
      Animated.parallel([
        Animated.spring(translateY, {
          toValue: 0,
          useNativeDriver: true,
          tension: 80,
          friction: 9,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();

      // Auto dismiss
      timerRef.current = setTimeout(() => {
        dismiss();
      }, toast.duration || 3500);
    } else {
      dismiss();
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [toast]);

  const dismiss = () => {
    Animated.parallel([
      Animated.timing(translateY, {
        toValue: -120,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 0,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start(() => {
      hideToast();
    });
  };

  if (!toast) return null;

  const config = getVariantConfig(toast.type);

  return (
    <Animated.View
      style={[
        styles.toastContainer,
        {
          top: Math.max(insets.top, 14) + 6,
          transform: [{ translateY }],
          opacity,
        },
      ]}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={dismiss}
        style={[styles.toastCard, { borderColor: config.border }]}
      >
        <View style={[styles.toastIconPill, { backgroundColor: config.bgLight }]}>
          <Ionicons name={toast.icon ? (toast.icon as any) : config.icon} size={22} color={config.accent} />
        </View>

        <View style={styles.toastTextContainer}>
          <Text style={styles.toastTitle} numberOfLines={1}>
            {toast.message}
          </Text>
          {toast.description ? (
            <Text style={styles.toastDesc} numberOfLines={2}>
              {toast.description}
            </Text>
          ) : null}
        </View>

        <TouchableOpacity onPress={dismiss} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={styles.toastCloseBtn}>
          <Ionicons name="close" size={16} color={BrandColors.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    </Animated.View>
  );
}

/**
 * Centered modal dialog with spring entrance and rich action buttons
 */
export function PopUpDialog() {
  const { popup, hidePopup } = usePopupStore();
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (popup) {
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          friction: 8,
          tension: 70,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      scaleAnim.setValue(0.85);
      opacityAnim.setValue(0);
    }
  }, [popup]);

  if (!popup) return null;

  const config = getVariantConfig(popup.type);

  const handlePrimary = () => {
    if (popup.onPrimaryPress) {
      popup.onPrimaryPress();
    }
    hidePopup();
  };

  const handleSecondary = () => {
    if (popup.onSecondaryPress) {
      popup.onSecondaryPress();
    }
    hidePopup();
  };

  return (
    <Modal
      transparent
      visible={!!popup}
      animationType="none"
      onRequestClose={() => {
        if (popup.dismissable) hidePopup();
      }}
    >
      <View style={styles.modalOverlay}>
        <TouchableOpacity
          activeOpacity={1}
          style={styles.backdrop}
          onPress={() => {
            if (popup.dismissable) hidePopup();
          }}
        />

        <Animated.View
          style={[
            styles.dialogCard,
            {
              transform: [{ scale: scaleAnim }],
              opacity: opacityAnim,
            },
          ]}
        >
          {/* Top Decorative Arc / Badge */}
          <View style={[styles.badgeContainer, { backgroundColor: config.bgLight, borderColor: config.border }]}>
            <Ionicons
              name={popup.icon ? (popup.icon as any) : config.icon}
              size={36}
              color={popup.destructive ? BrandColors.danger : config.accent}
            />
          </View>

          {/* Title & Message */}
          <Text style={styles.dialogTitle}>{popup.title}</Text>
          <Text style={styles.dialogMessage}>{popup.message}</Text>

          {/* Action Buttons */}
          <View style={styles.buttonRow}>
            {popup.secondaryButtonText ? (
              <TouchableOpacity
                style={styles.secondaryButton}
                activeOpacity={0.7}
                onPress={handleSecondary}
              >
                <Text style={styles.secondaryButtonText}>{popup.secondaryButtonText}</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.primaryButton,
                popup.destructive
                  ? { backgroundColor: BrandColors.danger }
                  : { backgroundColor: BrandColors.primary },
                !popup.secondaryButtonText && { flex: 1 },
              ]}
              activeOpacity={0.85}
              onPress={handlePrimary}
            >
              <Text style={styles.primaryButtonText}>
                {popup.primaryButtonText || 'OK'}
              </Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Root PopUpProvider mounting both Toast and Dialog
 */
export function PopUpProvider() {
  return (
    <>
      <ToastBanner />
      <PopUpDialog />
    </>
  );
}

const styles = StyleSheet.create({
  // Toast Styles
  toastContainer: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 99999,
    alignItems: 'center',
  },
  toastCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.12,
        shadowRadius: 16,
        shadowOffset: { width: 0, height: 6 },
      },
      android: {
        elevation: 8,
      },
    }),
  },
  toastIconPill: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  toastTextContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  toastTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.text,
    letterSpacing: -0.2,
  },
  toastDesc: {
    fontSize: 12,
    color: BrandColors.textSecondary,
    marginTop: 2,
    lineHeight: 16,
  },
  toastCloseBtn: {
    padding: 6,
    marginLeft: 8,
  },

  // Modal Dialog Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(23, 23, 23, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: BrandColors.surface,
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 22,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 28,
        shadowOffset: { width: 0, height: 12 },
      },
      android: {
        elevation: 16,
      },
    }),
  },
  badgeContainer: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  dialogTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: BrandColors.text,
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.3,
  },
  dialogMessage: {
    fontSize: 14,
    lineHeight: 20,
    color: BrandColors.textSecondary,
    textAlign: 'center',
    marginBottom: 24,
    paddingHorizontal: 4,
  },
  buttonRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 12,
  },
  secondaryButton: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    textAlign: 'center',
  },
  primaryButton: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 10,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  primaryButtonText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
    textAlign: 'center',
  },
});
