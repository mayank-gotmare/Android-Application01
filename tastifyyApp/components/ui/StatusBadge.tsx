import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { BrandColors } from '../../constants/theme';

export type OrderStatus =
  | 'pending'
  | 'confirmed'
  | 'restaurant_confirmed'
  | 'preparing'
  | 'ready'
  | 'picked_up'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled'
  | 'rejected'
  | string;

interface StatusBadgeProps {
  status: OrderStatus;
  size?: 'small' | 'medium';
}

export function StatusBadge({ status, size = 'small' }: StatusBadgeProps) {
  const getStatusConfig = (s: string) => {
    switch (s) {
      case 'delivered':
        return {
          bg: BrandColors.secondaryLight,
          color: BrandColors.secondary,
          label: 'Delivered',
        };
      case 'out_for_delivery':
        return {
          bg: '#EFF6FF',
          color: '#2563EB',
          label: 'Out for Delivery',
        };
      case 'picked_up':
        return {
          bg: '#F3E8FF',
          color: '#9333EA',
          label: 'Picked Up',
        };
      case 'ready':
        return {
          bg: '#ECFDF5',
          color: '#059669',
          label: 'Food Ready',
        };
      case 'preparing':
        return {
          bg: BrandColors.backgroundMuted,
          color: BrandColors.primary,
          label: 'Preparing',
        };
      case 'restaurant_confirmed':
      case 'confirmed':
        return {
          bg: '#FEF3C7',
          color: '#D97706',
          label: 'Store Accepted',
        };
      case 'cancelled':
      case 'rejected':
        return {
          bg: BrandColors.dangerLight,
          color: BrandColors.danger,
          label: s === 'rejected' ? 'Rejected' : 'Cancelled',
        };
      case 'pending':
      default:
        return {
          bg: '#F3F4F6',
          color: '#6B7280',
          label: s ? s.replace(/_/g, ' ') : 'Pending',
        };
    }
  };

  const config = getStatusConfig(status);
  const isMed = size === 'medium';

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: config.bg },
        isMed && styles.badgeMed,
      ]}
    >
      <Text
        style={[
          styles.text,
          { color: config.color },
          isMed && styles.textMed,
        ]}
      >
        {config.label.toUpperCase()}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  badgeMed: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
  },
  text: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  textMed: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
});
