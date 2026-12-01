import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Animated } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { BrandColors } from '../constants/theme';
import { useActiveOrderStore } from '../store/activeOrderStore';

interface LiveOrderTrackingCardProps {
  order: any;
  riderLocation?: { lat: number; lng: number } | null;
}

function getLiveStageMeta(status: string = '') {
  const s = status.toLowerCase();
  if (s === 'out_for_delivery' || s === 'picked_up') {
    return {
      label: 'Out for Delivery',
      hint: 'Your rider is on the way to you',
      pct: 85,
      color: BrandColors.secondaryDark,
      bg: BrandColors.secondaryLight,
      icon: 'moped' as const,
      useMci: true,
    };
  }
  if (s === 'ready' || s === 'ready_for_pickup' || s === 'rider_assigned') {
    return {
      label: 'Ready for Pickup',
      hint: 'Packed hot & assigning delivery partner',
      pct: 66,
      color: BrandColors.info,
      bg: '#EFF6FF',
      icon: 'bag-check-outline' as const,
      useMci: false,
    };
  }
  if (s === 'preparing' || s === 'restaurant_confirmed' || s === 'accepted') {
    return {
      label: s === 'preparing' ? 'Preparing Your Food' : 'Confirmed by Kitchen',
      hint: 'Chef is preparing your fresh order',
      pct: s === 'preparing' ? 48 : 32,
      color: BrandColors.warning,
      bg: '#FEF3C7',
      icon: 'flame' as const,
      useMci: false,
    };
  }
  return {
    label: 'Order Placed',
    hint: 'Waiting for restaurant confirmation',
    pct: 18,
    color: BrandColors.primary,
    bg: BrandColors.primaryLight,
    icon: 'time-outline' as const,
    useMci: false,
  };
}

export default function LiveOrderTrackingCard({
  order,
  riderLocation,
}: LiveOrderTrackingCardProps) {
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.3, duration: 750, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  const meta = getLiveStageMeta(order?.status);
  const itemCount = Array.isArray(order?.order_items)
    ? order.order_items.reduce((acc: number, item: any) => acc + Number(item.quantity || 1), 0)
    : 0;
  const itemSummary = Array.isArray(order?.order_items)
    ? order.order_items
        .slice(0, 2)
        .map((oi: any) => `${oi.quantity}x ${oi.name_snapshot}`)
        .join(', ') + (order.order_items.length > 2 ? ` +${order.order_items.length - 2} more` : '')
    : 'Freshly prepared items';

  const handleOpenTracking = async () => {
    // Re-enable floating live tracking bar only when customer explicitly clicks Live Tracking Card
    await useActiveOrderStore.getState().restoreActiveOrderBar({
      id: order.id,
      status: order.status,
      created_at: order.created_at,
      total_amount: Number(order.total_amount || 0),
      restaurant: order.restaurant,
    });
    router.push(`/(customer)/order/${order.id}` as any);
  };

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.92}
      onPress={handleOpenTracking}
    >
      <View style={styles.topBar}>
        <View style={styles.liveBadge}>
          <Animated.View style={[styles.liveDot, { opacity: pulseAnim }]} />
          <Text style={styles.liveBadgeText}>LIVE TRACKING</Text>
        </View>
        <Text style={styles.orderCode}>#{String(order.id).slice(-6).toUpperCase()}</Text>
      </View>

      <View style={styles.mainRow}>
        <View style={[styles.stageIconWrap, { backgroundColor: meta.bg }]}>
          {meta.useMci ? (
            <MaterialCommunityIcons name="moped" size={24} color={meta.color} />
          ) : (
            <Ionicons name={meta.icon as any} size={22} color={meta.color} />
          )}
        </View>

        <View style={styles.infoCol}>
          <Text style={[styles.stageLabel, { color: meta.color }]}>{meta.label}</Text>
          <Text style={styles.restName} numberOfLines={1}>
            {order.restaurant?.name || 'Tastifyy Kitchen'}
          </Text>
          <Text style={styles.itemSummary} numberOfLines={1}>
            {itemSummary}
          </Text>
        </View>
      </View>

      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${meta.pct}%`, backgroundColor: meta.color }]} />
      </View>

      <View style={styles.metaStrip}>
        <Text style={styles.hintText} numberOfLines={1}>
          {riderLocation
            ? `GPS Live • ${riderLocation.lat.toFixed(3)}, ${riderLocation.lng.toFixed(3)}`
            : meta.hint}
        </Text>
        {order.delivery_otp ? (
          <View style={styles.otpPill}>
            <Ionicons name="key-outline" size={12} color={BrandColors.primaryDark} />
            <Text style={styles.otpText}>OTP {order.delivery_otp}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.amountText}>
          {itemCount > 0 ? `${itemCount} items • ` : ''}₹{Number(order.total_amount || 0).toFixed(0)}
        </Text>
        <View style={styles.trackCtaBtn}>
          <Text style={styles.trackCtaText}>Track Live</Text>
          <Ionicons name="arrow-forward" size={14} color={BrandColors.surface} />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#FFD7A8',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.14,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondary,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.surface,
  },
  liveBadgeText: {
    color: BrandColors.surface,
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  orderCode: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.textMuted,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  stageIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoCol: {
    flex: 1,
  },
  stageLabel: {
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 2,
  },
  restName: {
    fontSize: 17,
    fontWeight: '900',
    color: BrandColors.text,
  },
  itemSummary: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.backgroundMuted,
    marginTop: 14,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  metaStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    gap: 8,
  },
  hintText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: BrandColors.textSecondary,
  },
  otpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  otpText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  amountText: {
    fontSize: 15,
    fontWeight: '900',
    color: BrandColors.text,
  },
  trackCtaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    gap: 5,
  },
  trackCtaText: {
    color: BrandColors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
});
