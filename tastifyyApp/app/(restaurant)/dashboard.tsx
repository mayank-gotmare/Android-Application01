import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl, Modal } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useAuthStore } from '../../store/authStore';
import api from '../../api/axios';
import socketService from '../../api/socket';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

export default function RestaurantDashboard() {
  const { user, token } = useAuthStore();
  const [orders, setOrders] = useState<any[]>([]);
  const [busyMode, setBusyMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [incomingOrder, setIncomingOrder] = useState<any | null>(null);

  const triggerIncomingAlertHaptics = () => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => {
        try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); } catch (_) {}
      }, 300);
      setTimeout(() => {
        try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy); } catch (_) {}
      }, 700);
    } catch (_) {}
  };

  const fetchActiveOrders = async () => {
    try {
      const res = await api.get('/orders/restaurant/active');
      const orderList = res.data.data || [];
      setOrders(orderList);

      // Check if there is an unhandled pending order to surface
      const pending = orderList.find((o: any) => o.status === 'pending');
      if (pending && !incomingOrder) {
        setIncomingOrder(pending);
        triggerIncomingAlertHaptics();
      }
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        console.warn('Failed to fetch active orders', err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchActiveOrders();

    // Ensure restaurant room is joined
    api.get('/menu/info').then(res => {
      const restId = res.data?.data?.restaurant_id;
      if (restId) socketService.joinRestaurant(restId);
    }).catch(() => {});

    const socket = socketService.getSocket();
    if (!socket) return;

    const handleNewOrder = (data: any) => {
      triggerIncomingAlertHaptics();
      fetchActiveOrders();
      if (data) {
        setIncomingOrder(data);
      }
    };

    const handleNotification = (notification: any) => {
      toast.info(notification?.title || 'Notification', notification?.body || '');
    };

    socket.on('order:created', handleNewOrder);
    socket.on('order:restaurant_confirmed', fetchActiveOrders);
    socket.on('notification:new', handleNotification);

    return () => {
      socket.off('order:created', handleNewOrder);
      socket.off('order:restaurant_confirmed', fetchActiveOrders);
      socket.off('notification:new', handleNotification);
    };
  }, [token, user?.id]);

  const updateStatus = async (orderId: string, status: string) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (_) {}

    const executeUpdate = async () => {
      try {
        // Optimistic update
        setOrders(prev => prev.map(o => o.id === orderId ? { ...o, status } : o));
        if (incomingOrder?.id === orderId || incomingOrder?.orderId === orderId) {
          setIncomingOrder(null);
        }
        await api.put(`/orders/${orderId}/status`, { status });
        toast.success(
          status === 'restaurant_confirmed' ? 'Order Accepted! 🍳' :
          status === 'ready' ? 'Marked Ready for Pickup! 📦' :
          status === 'rejected' ? 'Order Rejected' : 'Order Updated',
          `Order is now ${status.replace('_', ' ')}`
        );
        fetchActiveOrders();
      } catch (error) {
        popup.error('Update Failed', 'Failed to update order status');
        fetchActiveOrders(); // Revert
      }
    };

    if (status === 'rejected') {
      popup.confirm({
        title: 'Reject Order?',
        message: 'Are you sure you want to decline this order?',
        confirmText: 'Reject',
        cancelText: 'Keep',
        destructive: true,
        onConfirm: executeUpdate,
      });
      return;
    }

    await executeUpdate();
  };

  const toggleBusyMode = async () => {
    const nextBusy = !busyMode;
    setBusyMode(nextBusy);
    try {
      await api.patch('/profile/busy-mode', {
        busy_mode: nextBusy,
        prep_time_override_mins: nextBusy ? 35 : 20,
      });
      toast.success(nextBusy ? 'Busy Mode ON' : 'Busy Mode OFF', nextBusy ? 'Prep time increased (+15m)' : 'Normal prep time restored');
    } catch {
      setBusyMode(!nextBusy);
      popup.error('Update Failed', 'Unable to update busy mode');
    }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={BrandColors.primary} /></View>;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <Text style={styles.title}>Live Orders</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity
              onPress={toggleBusyMode}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 14,
                backgroundColor: busyMode ? '#FEF3C7' : '#F3F4F6',
                borderWidth: 1,
                borderColor: busyMode ? '#F59E0B' : '#E5E7EB',
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: busyMode ? '#B45309' : '#374151' }}>
                {busyMode ? 'Busy (+15m) ON' : 'Busy (+15m)'}
              </Text>
            </TouchableOpacity>
            <View style={styles.liveIndicator}>
              <View style={styles.pulse} />
              <Text style={styles.liveText}>Online</Text>
            </View>
          </View>
        </View>
      </View>

      <ScrollView 
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchActiveOrders();
            }}
            colors={[BrandColors.primary]}
          />
        }
      >
        {orders.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.iconWrap}><Text style={styles.icon}>🔔</Text></View>
            <Text style={styles.emptyTitle}>No Active Orders</Text>
            <Text style={styles.emptyText}>Waiting for customers to place orders...</Text>
          </View>
        ) : (
          orders.map(order => (
            <View key={order.id} style={[styles.card, order.status === 'pending' && styles.cardUrgent]}>
              <View style={styles.cardHeader}>
                <View>
                  <Text style={styles.orderId}>Order #{order.id.slice(-6).toUpperCase()}</Text>
                  <Text style={styles.customerName}>{order.customer?.name || 'Customer'}</Text>
                </View>
                <View style={styles.statusBadge}>
                  <Text style={styles.statusText}>{order.status.replace('_', ' ').toUpperCase()}</Text>
                </View>
              </View>

              <View style={styles.itemsList}>
                {order.order_items?.map((item: any) => (
                  <View key={item.id} style={styles.itemRow}>
                    <Text style={styles.itemText}>{item.quantity} x {item.name_snapshot}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.totalValue}>₹{parseFloat(order.total_amount || 0).toFixed(2)}</Text>
              </View>

              {/* ACTION BUTTONS */}
              {order.status === 'pending' && (
                <View style={styles.actionRow}>
                  <TouchableOpacity style={styles.rejectBtn} onPress={() => updateStatus(order.id, 'rejected')}>
                    <Text style={styles.rejectText}>Reject</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.acceptBtn} onPress={() => updateStatus(order.id, 'restaurant_confirmed')}>
                    <Text style={styles.acceptText}>Accept Order</Text>
                  </TouchableOpacity>
                </View>
              )}

              {order.status === 'restaurant_confirmed' && (
                <TouchableOpacity style={styles.primaryBtn} onPress={() => updateStatus(order.id, 'preparing')}>
                  <Text style={styles.primaryBtnText}>Start Preparing</Text>
                </TouchableOpacity>
              )}

              {order.status === 'preparing' && (
                <TouchableOpacity style={styles.successBtn} onPress={() => updateStatus(order.id, 'ready')}>
                  <Text style={styles.successBtnText}>Mark Ready for Pickup</Text>
                </TouchableOpacity>
              )}
            </View>
          ))
        )}
      </ScrollView>

      {/* INCOMING ORDER ALERT MODAL */}
      <Modal
        visible={!!incomingOrder}
        transparent
        animationType="slide"
        onRequestClose={() => setIncomingOrder(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.incomingModal}>
            <View style={styles.incomingBadgeRow}>
              <View style={styles.incomingIconWrap}>
                <Ionicons name="notifications" size={24} color="#FFF" />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.incomingAlertTitle}>NEW ORDER RECEIVED!</Text>
                <Text style={styles.incomingOrderSubtitle}>
                  Order #{String(incomingOrder?.id || incomingOrder?.orderId || '').slice(-6).toUpperCase()}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setIncomingOrder(null)} style={styles.closeAlertBtn}>
                <Ionicons name="close" size={20} color={BrandColors.textMuted} />
              </TouchableOpacity>
            </View>

            <View style={styles.incomingDetailsCard}>
              <View style={styles.incomingInfoRow}>
                <Text style={styles.incomingDetailLabel}>Customer:</Text>
                <Text style={styles.incomingDetailVal}>
                  {incomingOrder?.customer?.name || incomingOrder?.customerName || 'Customer'}
                </Text>
              </View>
              {incomingOrder?.total_amount && (
                <View style={styles.incomingInfoRow}>
                  <Text style={styles.incomingDetailLabel}>Amount:</Text>
                  <Text style={[styles.incomingDetailVal, { color: BrandColors.primary, fontWeight: '800' }]}>
                    ₹{parseFloat(incomingOrder.total_amount).toFixed(2)}
                  </Text>
                </View>
              )}
              {incomingOrder?.order_items && incomingOrder.order_items.length > 0 && (
                <View style={{ marginTop: 8 }}>
                  <Text style={styles.incomingItemsHeader}>Items ({incomingOrder.order_items.length}):</Text>
                  {incomingOrder.order_items.map((it: any) => (
                    <Text key={it.id} style={styles.incomingItemLine}>
                      • {it.quantity}x {it.name_snapshot}
                    </Text>
                  ))}
                </View>
              )}
            </View>

            <View style={styles.incomingActionRow}>
              <TouchableOpacity 
                style={styles.incomingRejectBtn} 
                onPress={() => updateStatus(incomingOrder?.id || incomingOrder?.orderId, 'rejected')}
              >
                <Text style={styles.incomingRejectText}>Reject</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.incomingAcceptBtn} 
                onPress={() => updateStatus(incomingOrder?.id || incomingOrder?.orderId, 'restaurant_confirmed')}
              >
                <Text style={styles.incomingAcceptText}>Accept Order</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  
  header: { padding: 24, paddingTop: 60, backgroundColor: BrandColors.surface, borderBottomWidth: 1, borderBottomColor: BrandColors.border },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 28, fontWeight: '900', color: BrandColors.text },
  liveIndicator: { flexDirection: 'row', alignItems: 'center', backgroundColor: BrandColors.secondaryLight, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  pulse: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.secondary, marginRight: 6 },
  liveText: { color: BrandColors.secondary, fontSize: 12, fontWeight: '800' },
  
  scroll: { padding: 16 },
  
  empty: { backgroundColor: BrandColors.surface, borderRadius: 20, padding: 40, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, elevation: 3, marginTop: 12 },
  iconWrap: { width: 64, height: 64, borderRadius: 32, backgroundColor: BrandColors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  icon: { fontSize: 32 },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: BrandColors.text, marginBottom: 8 },
  emptyText: { fontSize: 14, color: BrandColors.textMuted, textAlign: 'center', lineHeight: 22 },

  card: { backgroundColor: BrandColors.surface, borderRadius: 20, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, elevation: 3 },
  cardUrgent: { borderColor: BrandColors.primary, borderWidth: 2 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', borderBottomWidth: 1, borderBottomColor: BrandColors.background, paddingBottom: 16, marginBottom: 16 },
  orderId: { fontSize: 18, fontWeight: '900', color: BrandColors.text, marginBottom: 4 },
  customerName: { fontSize: 14, color: BrandColors.textSecondary, fontWeight: '600' },
  statusBadge: { backgroundColor: BrandColors.backgroundMuted, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  statusText: { fontSize: 11, fontWeight: '800', color: BrandColors.textSecondary },

  itemsList: { marginBottom: 16 },
  itemRow: { marginBottom: 8 },
  itemText: { fontSize: 15, color: BrandColors.text, fontWeight: '500' },

  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, backgroundColor: BrandColors.background, padding: 12, borderRadius: 12 },
  totalLabel: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
  totalValue: { fontSize: 18, fontWeight: '900', color: BrandColors.primary },

  actionRow: { flexDirection: 'row', justifyContent: 'space-between' },
  rejectBtn: { flex: 1, borderWidth: 1, borderColor: '#EF4444', borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginRight: 12 },
  rejectText: { color: '#EF4444', fontSize: 15, fontWeight: '800' },
  acceptBtn: { flex: 2, backgroundColor: BrandColors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  acceptText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },

  primaryBtn: { backgroundColor: BrandColors.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  primaryBtnText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
  
  successBtn: { backgroundColor: BrandColors.secondary, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  successBtnText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },

  // Incoming Order Modal Styles
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  incomingModal: { width: '100%', maxWidth: 400, backgroundColor: BrandColors.surface, borderRadius: 24, padding: 24, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 10 },
  incomingBadgeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  incomingIconWrap: { width: 44, height: 44, borderRadius: 22, backgroundColor: BrandColors.primary, alignItems: 'center', justifyContent: 'center' },
  incomingAlertTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.primary, letterSpacing: 0.5 },
  incomingOrderSubtitle: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary, marginTop: 2 },
  closeAlertBtn: { padding: 4 },
  incomingDetailsCard: { backgroundColor: BrandColors.background, borderRadius: 16, padding: 16, marginBottom: 20 },
  incomingInfoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  incomingDetailLabel: { fontSize: 14, fontWeight: '600', color: BrandColors.textSecondary },
  incomingDetailVal: { fontSize: 15, fontWeight: '700', color: BrandColors.text },
  incomingItemsHeader: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 4 },
  incomingItemLine: { fontSize: 13, color: BrandColors.text, fontWeight: '500', marginLeft: 4, marginBottom: 2 },
  incomingActionRow: { flexDirection: 'row', justifyContent: 'space-between' },
  incomingRejectBtn: { flex: 1, borderWidth: 1.5, borderColor: '#EF4444', borderRadius: 14, paddingVertical: 14, alignItems: 'center', marginRight: 12 },
  incomingRejectText: { color: '#EF4444', fontSize: 15, fontWeight: '800' },
  incomingAcceptBtn: { flex: 2, backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 14, alignItems: 'center', shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  incomingAcceptText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
});
