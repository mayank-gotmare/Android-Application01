import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity, Alert, Linking } from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import api from '../../../api/axios';
import socketService from '../../../api/socket';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../../../store/authStore';
import { BrandColors } from '../../../constants/theme';
import { popup, toast } from '../../../store/popupStore';

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuthStore();
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(false);
  const [riderLocation, setRiderLocation] = useState<{ lat: number, lng: number } | null>(null);

  const fetchOrder = async () => {
    try {
      const res = await api.get(`/orders/customer/${id}`);
      setOrder(res.data.data);
    } catch (err) {
      console.error(err);
      Alert.alert('Error', 'Failed to load order details');
      router.back();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrder();

    const socket = socketService.getSocket();
    if (!socket) return;

    const handleStatusUpdate = (data: any) => {
      if (data?.orderId === id) {
        setOrder((prev: any) => ({ ...prev, status: data.status }));
      }
    };

    const handleRiderLoc = (data: any) => {
      if (data?.orderId === id) {
        setRiderLocation({ lat: data.lat, lng: data.lng });
      }
    };

    const statusEvents = [
      'order:restaurant_confirmed', 'order:preparing', 'order:ready',
      'order:rider_assigned', 'order:picked_up', 'order:out_for_delivery',
      'order:delivered', 'order:cancelled', 'order:rejected', 'order_status_update'
    ];

    statusEvents.forEach(ev => socket.on(ev, handleStatusUpdate));
    socket.on('rider_location_update', handleRiderLoc);

    return () => {
      statusEvents.forEach(ev => socket.off(ev, handleStatusUpdate));
      socket.off('rider_location_update', handleRiderLoc);
    };
  }, [id, user]);

  const handleCancelOrder = () => {
    popup.confirm({
      title: 'Cancel Order?',
      message: 'Are you sure you want to cancel this order? Any prepaid amount will be refunded automatically to your payment source.',
      confirmText: 'Yes, Cancel',
      cancelText: 'Keep Order',
      destructive: true,
      onConfirm: async () => {
        setCancelling(true);
        try {
          await api.put(`/orders/${id}/status`, {
            status: 'cancelled',
            cancellation_reason: 'Cancelled by customer',
          });
          setOrder((prev: any) => ({ ...prev, status: 'cancelled' }));
          toast.warning('Order Cancelled', 'Your order was cancelled and refund initiated.');
          fetchOrder();
        } catch (err: any) {
          const msg =
            err?.response?.data?.error?.message ||
            (typeof err?.response?.data?.error === 'string' ? err.response.data.error : null) ||
            err?.response?.data?.message ||
            'Failed to cancel order';
          popup.error('Cancel Failed', msg);
        } finally {
          setCancelling(false);
        }
      },
    });
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={BrandColors.primary} /></View>;
  if (!order) return null;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'pending': return BrandColors.primary;
      case 'restaurant_confirmed':
      case 'preparing': return BrandColors.secondary;
      case 'ready':
      case 'rider_assigned':
      case 'picked_up':
      case 'out_for_delivery': return BrandColors.primaryDark;
      case 'delivered': return BrandColors.secondary;
      case 'cancelled':
      case 'rejected': return '#EF4444';
      default: return BrandColors.textMuted;
    }
  };

  const isTracking = order.status === 'out_for_delivery' && riderLocation;
  const isTerminal = order.status === 'delivered' || order.status === 'cancelled' || order.status === 'rejected';

  // Timeline steps
  const steps = [
    { label: 'Placed', key: 'pending' },
    { label: 'Confirmed', key: 'restaurant_confirmed' },
    { label: 'Preparing', key: 'preparing' },
    { label: 'On Way', key: 'out_for_delivery' },
    { label: 'Delivered', key: 'delivered' },
  ];

  const getStepState = (stepKey: string) => {
    const orderRank: Record<string, number> = {
      pending: 1,
      restaurant_confirmed: 2,
      preparing: 3,
      ready: 3,
      rider_assigned: 4,
      picked_up: 4,
      out_for_delivery: 4,
      delivered: 5,
      cancelled: -1,
      rejected: -1,
    };
    const current = orderRank[order.status] ?? 0;
    const stepVal = orderRank[stepKey] ?? 0;
    if (current === -1) return 'cancelled';
    if (current > stepVal) return 'completed';
    if (current === stepVal) return 'current';
    return 'pending';
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Order #{order.id.slice(-6).toUpperCase()}</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Status Card */}
        <View style={[styles.card, { borderTopWidth: 4, borderTopColor: getStatusColor(order.status) }]}>
          <Text style={styles.statusLabel}>Current Status</Text>
          <Text style={[styles.statusValue, { color: getStatusColor(order.status) }]}>
            {order.status.replace(/_/g, ' ').toUpperCase()}
          </Text>

          {/* Timeline */}
          {order.status !== 'cancelled' && order.status !== 'rejected' && (
            <View style={styles.timelineContainer}>
              {steps.map((st, i) => {
                const state = getStepState(st.key);
                return (
                  <View key={st.key} style={styles.timelineStep}>
                    <View style={[
                      styles.timelineDot,
                      state === 'completed' && styles.timelineDotCompleted,
                      state === 'current' && styles.timelineDotCurrent,
                    ]}>
                      {state === 'completed' ? (
                        <Ionicons name="checkmark" size={12} color="#FFF" />
                      ) : (
                        <View style={state === 'current' ? styles.timelineInnerDot : null} />
                      )}
                    </View>
                    <Text style={[styles.timelineLabel, state === 'current' && styles.timelineLabelCurrent]}>
                      {st.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}

          {isTracking && (
            <View style={styles.trackingBox}>
              <View style={styles.pulse} />
              <Text style={styles.trackingText}>
                Live GPS: {riderLocation.lat.toFixed(4)}, {riderLocation.lng.toFixed(4)}
              </Text>
            </View>
          )}
        </View>

        {/* DELIVERY OTP CARD */}
        {order.delivery_otp && !isTerminal && (
          <View style={styles.otpCard}>
            <View style={styles.otpHeader}>
              <Ionicons name="key" size={20} color={BrandColors.primary} />
              <Text style={styles.otpTitle}>Delivery OTP</Text>
            </View>
            <Text style={styles.otpSub}>Share this 4-digit verification code with your delivery partner upon arrival</Text>
            <View style={styles.otpBoxesRow}>
              {String(order.delivery_otp).split('').map((digit, idx) => (
                <View key={idx} style={styles.otpBox}>
                  <Text style={styles.otpDigit}>{digit}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* DELIVERY PARTNER CARD */}
        {order.delivery_partner && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Delivery Partner</Text>
            <View style={styles.partnerRow}>
              <View style={styles.partnerIconWrap}>
                <Ionicons name="bicycle" size={24} color={BrandColors.primary} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.partnerName}>{order.delivery_partner.name || 'Assigned Rider'}</Text>
                <Text style={styles.partnerPhone}>{order.delivery_partner.phone || 'Tastifyy Fleet'}</Text>
              </View>
              {order.delivery_partner.phone && (
                <TouchableOpacity
                  style={styles.callBtn}
                  onPress={() => Linking.openURL(`tel:${order.delivery_partner.phone}`)}
                >
                  <Ionicons name="call" size={18} color="#FFF" />
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}

        {/* Restaurant Info */}
        <View style={styles.card}>
          <View style={styles.restHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Restaurant</Text>
              <Text style={styles.restName}>{order.restaurant?.name || 'Restaurant'}</Text>
              <Text style={styles.restAddress}>{order.restaurant?.address || 'Local'}</Text>
            </View>
            {order.restaurant?.phone && (
              <TouchableOpacity
                style={styles.callBtn}
                onPress={() => Linking.openURL(`tel:${order.restaurant.phone}`)}
              >
                <Ionicons name="call" size={18} color="#FFF" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Order Items */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Items ({order.order_items?.length || 0})</Text>
          {order.order_items?.map((item: any) => (
            <View key={item.id} style={styles.itemRow}>
              <View style={styles.itemLeft}>
                <Text style={styles.itemQty}>{item.quantity}x</Text>
                <Text style={styles.itemName}>{item.name_snapshot}</Text>
              </View>
              <Text style={styles.itemPrice}>₹{(parseFloat(item.price_snapshot) * item.quantity).toFixed(2)}</Text>
            </View>
          ))}
        </View>

        {/* Bill Details */}
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Bill Summary</Text>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Total</Text>
            <Text style={styles.billValue}>₹{parseFloat(order.item_subtotal || 0).toFixed(2)}</Text>
          </View>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Delivery Fee</Text>
            <Text style={styles.billValue}>₹{parseFloat(order.delivery_fee || 0).toFixed(2)}</Text>
          </View>
          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Platform Fee</Text>
            <Text style={styles.billValue}>₹{parseFloat(order.platform_fee || 0).toFixed(2)}</Text>
          </View>
          <View style={styles.divider} />
          <View style={styles.billRow}>
            <Text style={styles.totalLabel}>Grand Total</Text>
            <Text style={styles.totalValue}>₹{parseFloat(order.total_amount || 0).toFixed(2)}</Text>
          </View>
        </View>

        {/* Delivery Address */}
        {order.delivery_address && (
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Delivery Address</Text>
            <Text style={styles.restName}>{order.delivery_address.label || 'Address'}</Text>
            <Text style={styles.restAddress}>{order.delivery_address.address_line}, {order.delivery_address.city}</Text>
          </View>
        )}

        {/* Cancel Order Action (if pending) */}
        {order.status === 'pending' && (
          <TouchableOpacity
            style={styles.cancelBtn}
            onPress={handleCancelOrder}
            disabled={cancelling}
          >
            {cancelling ? (
              <ActivityIndicator color="#EF4444" />
            ) : (
              <>
                <Ionicons name="close-circle-outline" size={20} color="#EF4444" style={{ marginRight: 8 }} />
                <Text style={styles.cancelBtnText}>Cancel Order</Text>
              </>
            )}
          </TouchableOpacity>
        )}

        {/* Rate Order */}
        {order.status === 'delivered' && (
          <TouchableOpacity style={styles.rateBtn} onPress={() => router.push(`/(customer)/rate/${order.id}` as any)}>
            <Ionicons name="star" size={20} color={BrandColors.surface} style={{ marginRight: 8 }} />
            <Text style={styles.rateBtnText}>Rate this Order</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.supportBtn} onPress={() => router.push(`/(customer)/support?orderId=${order.id}`)}>
          <Ionicons name="help-buoy-outline" size={20} color={BrandColors.text} style={{ marginRight: 8 }} />
          <Text style={styles.supportBtnText}>Get Support for this Order</Text>
        </TouchableOpacity>

      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 16,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border
  },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: BrandColors.text },

  scroll: { padding: 16, paddingBottom: 40 },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 2
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 16 },

  statusLabel: { fontSize: 13, color: BrandColors.textMuted, fontWeight: '600', marginBottom: 4 },
  statusValue: { fontSize: 24, fontWeight: '900' },

  timelineContainer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 20, paddingHorizontal: 4 },
  timelineStep: { alignItems: 'center', flex: 1 },
  timelineDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: BrandColors.backgroundMuted, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  timelineDotCompleted: { backgroundColor: BrandColors.secondary },
  timelineDotCurrent: { backgroundColor: BrandColors.primaryLight, borderWidth: 2, borderColor: BrandColors.primary },
  timelineInnerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.primary },
  timelineLabel: { fontSize: 10, color: BrandColors.textMuted, fontWeight: '600' },
  timelineLabelCurrent: { color: BrandColors.primary, fontWeight: '800' },

  trackingBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: BrandColors.secondaryLight, padding: 12, borderRadius: 8, marginTop: 16, borderWidth: 1, borderColor: BrandColors.secondary },
  pulse: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.secondary, marginRight: 8 },
  trackingText: { color: BrandColors.secondary, fontSize: 13, fontWeight: '800' },

  // OTP Card
  otpCard: {
    backgroundColor: BrandColors.primaryLight,
    borderWidth: 2,
    borderColor: BrandColors.primary,
    borderRadius: 20,
    padding: 20,
    marginBottom: 16,
    alignItems: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 3,
  },
  otpHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  otpTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.primary, marginLeft: 8 },
  otpSub: { fontSize: 13, color: BrandColors.textSecondary, textAlign: 'center', marginBottom: 16, lineHeight: 18 },
  otpBoxesRow: { flexDirection: 'row', justifyContent: 'center' },
  otpBox: { width: 52, height: 56, borderRadius: 12, backgroundColor: BrandColors.surface, borderWidth: 1.5, borderColor: BrandColors.primary, alignItems: 'center', justifyContent: 'center', marginHorizontal: 6, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2 },
  otpDigit: { fontSize: 26, fontWeight: '900', color: BrandColors.primary },

  // Partner Card
  partnerRow: { flexDirection: 'row', alignItems: 'center' },
  partnerIconWrap: { width: 44, height: 44, borderRadius: 22, backgroundColor: BrandColors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  partnerName: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  partnerPhone: { fontSize: 13, color: BrandColors.textMuted, marginTop: 2 },
  callBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: BrandColors.secondary, alignItems: 'center', justifyContent: 'center' },

  restHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  restName: { fontSize: 18, fontWeight: '700', color: BrandColors.text, marginBottom: 4 },
  restAddress: { fontSize: 14, color: BrandColors.textSecondary },

  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  itemLeft: { flexDirection: 'row', flex: 1 },
  itemQty: { fontSize: 14, fontWeight: '700', color: BrandColors.primary, marginRight: 8 },
  itemName: { fontSize: 14, color: BrandColors.text, fontWeight: '500', flex: 1 },
  itemPrice: { fontSize: 14, fontWeight: '600', color: BrandColors.text },

  billRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  billLabel: { fontSize: 14, color: BrandColors.textSecondary, fontWeight: '500' },
  billValue: { fontSize: 14, color: BrandColors.text, fontWeight: '700' },
  divider: { height: 1, backgroundColor: BrandColors.border, marginVertical: 12 },
  totalLabel: { fontSize: 16, color: BrandColors.text, fontWeight: '900' },
  totalValue: { fontSize: 18, color: BrandColors.primary, fontWeight: '900' },

  cancelBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF5F5', borderWidth: 1.5, borderColor: '#EF4444', padding: 16, borderRadius: 12, marginBottom: 16 },
  cancelBtnText: { color: '#EF4444', fontSize: 15, fontWeight: '800' },

  supportBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: BrandColors.surface, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: BrandColors.border, marginBottom: 16 },
  supportBtnText: { color: BrandColors.text, fontSize: 15, fontWeight: '700' },

  rateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: BrandColors.primary, padding: 16, borderRadius: 12, marginBottom: 16, shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 8, elevation: 5 },
  rateBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '800' }
});