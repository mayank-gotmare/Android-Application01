import React, { useEffect } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router, usePathname } from 'expo-router';
import { useActiveOrderStore } from '../store/activeOrderStore';
import { useAuthStore } from '../store/authStore';
import { BrandColors } from '../constants/theme';

export default function ActiveOrderBar() {
  const { user } = useAuthStore();
  const pathname = usePathname();
  const userId = user?.id;
  const userRole = user?.role;
  const {
    activeOrder,
    isOrderDismissed,
    dismissActiveOrderBar,
    fetchActiveOrder,
    setupSocketListeners,
  } = useActiveOrderStore();

  useEffect(() => {
    if (userRole === 'customer' && userId) {
      fetchActiveOrder();
      let cleanup = setupSocketListeners();
      // Retry binding socket listeners shortly if socket connects asynchronously after mount
      const retryTimer = setTimeout(() => {
        cleanup();
        cleanup = setupSocketListeners();
      }, 1500);
      return () => {
        clearTimeout(retryTimer);
        cleanup();
      };
    }
  }, [userId, userRole]);

  // Display floating live tracking bar ONLY on Home and Orders pages
  const normalizedPath = (pathname || '').replace(/\/+$/, '');
  const isAllowedPage =
    normalizedPath === '/home' ||
    normalizedPath === '/(customer)/home' ||
    normalizedPath === '/orders' ||
    normalizedPath === '/(customer)/orders';

  if (!activeOrder || isOrderDismissed || !isAllowedPage) {
    return null;
  }

  const getStatusConfig = (status: string = '') => {
    const s = status.toLowerCase();
    if (s.includes('delivery') || s.includes('picked')) {
      return {
        label: 'Out for Delivery',
        icon: <MaterialCommunityIcons name="moped" size={18} color={BrandColors.secondaryDark} />,
        bgColor: BrandColors.secondaryLight,
        textColor: BrandColors.secondaryDark,
      };
    }
    if (s.includes('ready')) {
      return {
        label: 'Order Ready',
        icon: <Ionicons name="checkmark-circle" size={18} color={BrandColors.info} />,
        bgColor: '#EFF6FF',
        textColor: BrandColors.info,
      };
    }
    if (s.includes('prep') || s.includes('accepted')) {
      return {
        label: 'Preparing Food',
        icon: <Ionicons name="flame" size={18} color={BrandColors.warning} />,
        bgColor: '#FEF3C7',
        textColor: BrandColors.warning,
      };
    }
    if (s === 'pending') {
      return {
        label: 'Awaiting Confirmation',
        icon: <Ionicons name="time" size={18} color={BrandColors.primary} />,
        bgColor: BrandColors.primaryLight,
        textColor: BrandColors.primaryDark,
      };
    }
    return {
      label: 'Order Confirmed',
      icon: <Ionicons name="checkmark-circle-outline" size={18} color={BrandColors.primary} />,
      bgColor: BrandColors.primaryLight,
      textColor: BrandColors.primaryDark,
    };
  };

  const statusConfig = getStatusConfig(activeOrder.status);

  return (
    <View style={styles.floatingContainer} pointerEvents="box-none">
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.9}
        onPress={() => router.push(`/(customer)/order/${activeOrder.id}` as any)}
      >
        <View style={[styles.iconWrap, { backgroundColor: statusConfig.bgColor }]}>
          {statusConfig.icon}
        </View>

        <View style={styles.infoCol}>
          <View style={styles.badgeRow}>
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveText}>LIVE</Text>
            </View>
            <Text style={[styles.statusText, { color: statusConfig.textColor }]} numberOfLines={1}>
              {statusConfig.label}
            </Text>
          </View>
          <Text style={styles.restaurantName} numberOfLines={1}>
            {activeOrder.restaurant?.name || 'Tastifyy Order'} • ₹{Number(activeOrder.total_amount).toFixed(0)}
          </Text>
        </View>

        <View style={styles.actionRow}>
          <Text style={styles.trackText}>Track</Text>
          <Ionicons name="chevron-forward" size={16} color={BrandColors.primary} />
        </View>

        <TouchableOpacity
          style={styles.dismissBtn}
          onPress={(e) => {
            e.stopPropagation();
            dismissActiveOrderBar(activeOrder.id);
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close" size={16} color={BrandColors.textMuted} />
        </TouchableOpacity>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingContainer: {
    position: 'absolute',
    bottom: 78,
    left: 16,
    right: 16,
    zIndex: 999,
    elevation: 14,
  },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 6,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  infoCol: {
    flex: 1,
    marginRight: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondary,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    gap: 3,
  },
  liveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: BrandColors.surface,
  },
  liveText: {
    color: BrandColors.surface,
    fontSize: 8,
    fontWeight: '900',
  },
  statusText: {
    fontSize: 12,
    fontWeight: '800',
  },
  restaurantName: {
    fontSize: 11,
    color: BrandColors.textSecondary,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 8,
  },
  trackText: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.primary,
  },
  dismissBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
