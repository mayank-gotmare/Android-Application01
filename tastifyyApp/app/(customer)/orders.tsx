import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  Modal,
  TextInput,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { ACTIVE_STATUSES } from '../../store/activeOrderStore';
import socketService from '../../api/socket';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import LiveOrderTrackingCard from '../../components/LiveOrderTrackingCard';

type HistoryCategory = 'all' | 'delivered' | 'cancelled';

function getTimelineBucket(isoDate: string): string {
  const d = new Date(isoDate);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfOrder = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfOrder) / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 7) return 'Earlier This Week';
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

export default function CustomerOrders() {
  const { user } = useAuthStore();
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [historyCategory, setHistoryCategory] = useState<HistoryCategory>('all');
  const [riderLocations, setRiderLocations] = useState<
    Record<string, { lat: number; lng: number }>
  >({});

  // Rating Modal State
  const [ratingModalVisible, setRatingModalVisible] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [foodRating, setFoodRating] = useState(5);
  const [restRating, setRestRating] = useState(5);
  const [delRating, setDelRating] = useState(5);
  const [review, setReview] = useState('');

  const fetchOrders = async () => {
    const authState = useAuthStore.getState();
    if (!authState.user?.id || !authState.token) {
      setOrders([]);
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      const res = await api.get('/orders/my-orders');
      setOrders(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        console.warn('Failed to fetch customer orders:', err?.message || err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      fetchOrders();
    }, [user?.id])
  );

  useEffect(() => {
    if (!user?.id) {
      setOrders([]);
      return;
    }

    const statusEvents = [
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

    const handleStatusUpdate = (data: any) => {
      if (!data?.orderId) return;
      setOrders((prev) =>
        prev.map((o) => (o.id === data.orderId ? { ...o, status: data.status } : o))
      );
    };

    const handleRiderLocation = (data: any) => {
      if (!data?.orderId) return;
      setRiderLocations((prev) => ({
        ...prev,
        [data.orderId]: { lat: Number(data.lat), lng: Number(data.lng) },
      }));
    };

    const bindListeners = () => {
      const sock = socketService.getSocket();
      if (!sock) return null;
      statusEvents.forEach((event) => sock.on(event, handleStatusUpdate));
      sock.on('rider_location_update', handleRiderLocation);
      return sock;
    };

    let boundSocket = bindListeners();
    const retryTimer = !boundSocket
      ? setTimeout(() => {
          boundSocket = bindListeners();
        }, 1200)
      : null;

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      const sock = boundSocket || socketService.getSocket();
      if (sock) {
        statusEvents.forEach((event) => sock.off(event, handleStatusUpdate));
        sock.off('rider_location_update', handleRiderLocation);
      }
    };
  }, [user?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchOrders();
  };

  const activeOrders = useMemo(
    () =>
      orders.filter((o) =>
        ACTIVE_STATUSES.includes(String(o.status || '').toLowerCase())
      ),
    [orders]
  );

  const pastOrders = useMemo(
    () =>
      orders.filter(
        (o) => !ACTIVE_STATUSES.includes(String(o.status || '').toLowerCase())
      ),
    [orders]
  );

  const deliveredCount = useMemo(
    () => pastOrders.filter((o) => String(o.status).toLowerCase() === 'delivered').length,
    [pastOrders]
  );
  const cancelledCount = useMemo(
    () =>
      pastOrders.filter((o) =>
        ['cancelled', 'rejected'].includes(String(o.status).toLowerCase())
      ).length,
    [pastOrders]
  );

  const filteredPastOrders = useMemo(() => {
    if (historyCategory === 'delivered') {
      return pastOrders.filter((o) => String(o.status).toLowerCase() === 'delivered');
    }
    if (historyCategory === 'cancelled') {
      return pastOrders.filter((o) =>
        ['cancelled', 'rejected'].includes(String(o.status).toLowerCase())
      );
    }
    return pastOrders;
  }, [pastOrders, historyCategory]);

  // Group filtered history into chronological timeline buckets
  const timelineGroups = useMemo(() => {
    const groups: { title: string; items: any[] }[] = [];
    const map = new Map<string, any[]>();
    for (const ord of filteredPastOrders) {
      const bucket = getTimelineBucket(ord.created_at);
      if (!map.has(bucket)) {
        const list: any[] = [];
        map.set(bucket, list);
        groups.push({ title: bucket, items: list });
      }
      map.get(bucket)!.push(ord);
    }
    return groups;
  }, [filteredPastOrders]);

  const getStatusMeta = (status: string) => {
    const lower = String(status || '').toLowerCase();
    if (lower === 'delivered') {
      return {
        label: 'DELIVERED',
        color: BrandColors.secondaryDark,
        bg: BrandColors.secondaryLight,
        dotColor: BrandColors.secondary,
        icon: 'checkmark' as const,
      };
    }
    return {
      label: lower.replace(/_/g, ' ').toUpperCase(),
      color: BrandColors.danger,
      bg: BrandColors.dangerLight,
      dotColor: BrandColors.danger,
      icon: 'close' as const,
    };
  };

  const submitReview = async () => {
    try {
      await api.post(`/orders/${selectedOrderId}/rate`, {
        food_rating: foodRating,
        restaurant_rating: restRating,
        delivery_rating: delRating,
        review_text: review,
      });
      toast.success('Review Submitted! ⭐', 'Thank you for rating your order.');
      setRatingModalVisible(false);
      setReview('');
      fetchOrders();
    } catch (err: any) {
      popup.error('Review Failed', err.response?.data?.error?.message || 'Failed to submit review');
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Your Orders</Text>
          <Text style={styles.subtitle}>
            {activeOrders.length} Active • {pastOrders.length} Past Orders
          </Text>
        </View>
        <TouchableOpacity style={styles.refreshBtn} onPress={onRefresh} activeOpacity={0.8}>
          <Ionicons name="refresh" size={19} color={BrandColors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[BrandColors.primary]}
          />
        }
      >
        {/* Live Tracking Section */}
        {activeOrders.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons name="radio" size={18} color={BrandColors.primary} />
                <Text style={styles.sectionHeading}>Live Order Tracking</Text>
              </View>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{activeOrders.length} Active</Text>
              </View>
            </View>

            {activeOrders.map((order) => (
              <LiveOrderTrackingCard
                key={order.id}
                order={order}
                riderLocation={riderLocations[order.id]}
              />
            ))}
          </View>
        )}

        {/* Past Order History Section with Category Tabs & Timeline */}
        <View style={styles.sectionBlock}>
          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <Ionicons name="time-outline" size={18} color={BrandColors.text} />
              <Text style={styles.sectionHeading}>Order History Timeline</Text>
            </View>
          </View>

          {/* Category Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.categoryRow}
          >
            {[
              { key: 'all' as const, label: `All (${pastOrders.length})` },
              { key: 'delivered' as const, label: `Delivered (${deliveredCount})` },
              { key: 'cancelled' as const, label: `Cancelled (${cancelledCount})` },
            ].map((cat) => {
              const active = historyCategory === cat.key;
              return (
                <TouchableOpacity
                  key={cat.key}
                  style={[styles.categoryChip, active && styles.categoryChipActive]}
                  onPress={() => setHistoryCategory(cat.key)}
                  activeOpacity={0.85}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      active && styles.categoryChipTextActive,
                    ]}
                  >
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {timelineGroups.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="receipt-outline" size={38} color={BrandColors.primary} />
              </View>
              <Text style={styles.emptyTitle}>
                {orders.length === 0 ? 'No Orders Yet' : 'No Orders in This Category'}
              </Text>
              <Text style={styles.emptyText}>
                {orders.length === 0
                  ? 'Explore local kitchens on Home and place your first order!'
                  : 'Try switching the history category filter above.'}
              </Text>
            </View>
          ) : (
            timelineGroups.map((group) => (
              <View key={group.title} style={styles.timelineGroup}>
                <View style={styles.timelineGroupHeader}>
                  <Ionicons name="calendar-outline" size={14} color={BrandColors.primaryDark} />
                  <Text style={styles.timelineGroupTitle}>{group.title}</Text>
                  <Text style={styles.timelineGroupCount}>({group.items.length})</Text>
                </View>

                {group.items.map((item, idx) => {
                  const statusMeta = getStatusMeta(item.status);
                  const isLast = idx === group.items.length - 1;
                  const orderDate = new Date(item.created_at);

                  return (
                    <View key={item.id} style={styles.timelineRow}>
                      {/* Left Vertical Timeline Rail */}
                      <View style={styles.timelineRailCol}>
                        <View
                          style={[
                            styles.timelineNode,
                            { backgroundColor: statusMeta.dotColor },
                          ]}
                        >
                          <Ionicons name={statusMeta.icon} size={11} color="#FFF" />
                        </View>
                        {!isLast && <View style={styles.timelineConnector} />}
                      </View>

                      {/* Right History Card */}
                      <TouchableOpacity
                        style={styles.historyCard}
                        activeOpacity={0.9}
                        onPress={() => router.push(`/(customer)/order/${item.id}` as any)}
                      >
                        <View style={styles.cardHeader}>
                          <View style={styles.restInfo}>
                            <Text style={styles.restName} numberOfLines={1}>
                              {item.restaurant?.name || 'Restaurant'}
                            </Text>
                            <Text style={styles.date}>
                              {orderDate.toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                              })}{' '}
                              •{' '}
                              {orderDate.toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </Text>
                          </View>

                          <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                            <Text style={[styles.statusText, { color: statusMeta.color }]}>
                              {statusMeta.label}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.itemsList}>
                          {(item.order_items || []).slice(0, 3).map((oi: any) => (
                            <Text key={oi.id} style={styles.itemText} numberOfLines={1}>
                              {oi.quantity} × {oi.name_snapshot}
                            </Text>
                          ))}
                          {(item.order_items?.length || 0) > 3 && (
                            <Text style={styles.moreItemsText}>
                              +{item.order_items.length - 3} more items
                            </Text>
                          )}
                        </View>

                        <View style={styles.cardFooter}>
                          <Text style={styles.totalText}>Total Paid</Text>
                          <Text style={styles.totalValue}>
                            ₹{parseFloat(item.total_amount || 0).toFixed(2)}
                          </Text>
                        </View>

                        <View style={styles.actionRow}>
                          <TouchableOpacity
                            style={styles.helpBtn}
                            onPress={() => router.push(`/(customer)/order/${item.id}` as any)}
                          >
                            <Text style={styles.helpBtnText}>Receipt</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.helpBtn}
                            onPress={() =>
                              router.push(`/(customer)/support?orderId=${item.id}`)
                            }
                          >
                            <Text style={styles.helpBtnText}>Get Help</Text>
                          </TouchableOpacity>
                          {String(item.status).toLowerCase() === 'delivered' && !item.ratings && (
                            <TouchableOpacity
                              style={styles.rateBtn}
                              onPress={() => {
                                setSelectedOrderId(item.id);
                                setRatingModalVisible(true);
                              }}
                            >
                              <Ionicons name="star" size={13} color={BrandColors.surface} />
                              <Text style={styles.rateBtnText}>Rate</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Rate Order Modal */}
      <Modal visible={ratingModalVisible} animationType="slide" transparent>
        <View style={styles.modalBg}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Rate Your Experience</Text>

            <View style={styles.ratingRow}>
              <Text style={styles.ratingLabel}>Food Quality</Text>
              <TextInput
                style={styles.ratingInput}
                keyboardType="numeric"
                maxLength={1}
                value={String(foodRating)}
                onChangeText={(t) => setFoodRating(Math.min(5, Math.max(1, Number(t) || 1)))}
              />
              <Text style={styles.ratingMax}>/ 5</Text>
            </View>

            <View style={styles.ratingRow}>
              <Text style={styles.ratingLabel}>Restaurant</Text>
              <TextInput
                style={styles.ratingInput}
                keyboardType="numeric"
                maxLength={1}
                value={String(restRating)}
                onChangeText={(t) => setRestRating(Math.min(5, Math.max(1, Number(t) || 1)))}
              />
              <Text style={styles.ratingMax}>/ 5</Text>
            </View>

            <View style={styles.ratingRow}>
              <Text style={styles.ratingLabel}>Delivery Partner</Text>
              <TextInput
                style={styles.ratingInput}
                keyboardType="numeric"
                maxLength={1}
                value={String(delRating)}
                onChangeText={(t) => setDelRating(Math.min(5, Math.max(1, Number(t) || 1)))}
              />
              <Text style={styles.ratingMax}>/ 5</Text>
            </View>

            <TextInput
              style={styles.reviewInput}
              placeholder="Tell us what you liked or how we can improve..."
              placeholderTextColor={BrandColors.textMuted}
              multiline
              value={review}
              onChangeText={setReview}
            />

            <View style={styles.modalActionRow}>
              <TouchableOpacity
                style={styles.modalCancel}
                onPress={() => setRatingModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSubmit} onPress={submitReview}>
                <Text style={styles.modalSubmitText}>Submit Rating</Text>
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

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  title: { fontSize: 24, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600', marginTop: 2 },
  refreshBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollContent: {
    padding: 16,
    paddingBottom: 125,
  },
  sectionBlock: {
    marginBottom: 18,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionHeading: {
    fontSize: 17,
    fontWeight: '900',
    color: BrandColors.text,
  },
  countPill: {
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },

  categoryRow: {
    gap: 8,
    paddingBottom: 14,
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  categoryChipActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  categoryChipText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  categoryChipTextActive: {
    color: BrandColors.surface,
    fontWeight: '800',
  },

  timelineGroup: {
    marginBottom: 18,
  },
  timelineGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  timelineGroupTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  timelineGroupCount: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textMuted,
  },

  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  timelineRailCol: {
    width: 26,
    alignItems: 'center',
    paddingTop: 18,
  },
  timelineNode: {
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  timelineConnector: {
    flex: 1,
    width: 2,
    backgroundColor: BrandColors.border,
    marginTop: 4,
  },

  historyCard: {
    flex: 1,
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 15,
    marginLeft: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
    paddingBottom: 10,
    marginBottom: 10,
  },
  restInfo: { flex: 1, paddingRight: 8 },
  restName: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 2 },
  date: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600' },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '800' },

  itemsList: { marginBottom: 10 },
  itemText: { fontSize: 13, color: BrandColors.textSecondary, marginBottom: 3, fontWeight: '500' },
  moreItemsText: { fontSize: 12, color: BrandColors.primaryDark, fontWeight: '700', marginTop: 2 },

  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
  },
  totalText: { fontSize: 13, fontWeight: '600', color: BrandColors.textSecondary },
  totalValue: { fontSize: 15, fontWeight: '900', color: BrandColors.text },

  actionRow: {
    flexDirection: 'row',
    marginTop: 10,
    gap: 8,
  },
  helpBtn: {
    flex: 1,
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
  },
  helpBtnText: { color: BrandColors.textSecondary, fontWeight: '700', fontSize: 12 },
  rateBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: BrandColors.primary,
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: 'center',
    gap: 4,
  },
  rateBtnText: { color: BrandColors.surface, fontWeight: '800', fontSize: 12 },

  empty: { padding: 36, alignItems: 'center', marginTop: 12 },
  emptyIconWrap: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', color: BrandColors.text, marginBottom: 6 },
  emptyText: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    lineHeight: 20,
  },

  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: 40,
  },
  modalTitle: { fontSize: 20, fontWeight: '900', color: BrandColors.text, marginBottom: 20 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  ratingLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: BrandColors.text },
  ratingInput: {
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 8,
    padding: 8,
    width: 44,
    textAlign: 'center',
    fontSize: 16,
    fontWeight: 'bold',
    color: BrandColors.text,
  },
  ratingMax: { marginLeft: 8, fontSize: 15, color: BrandColors.textMuted },
  reviewInput: {
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    padding: 14,
    height: 100,
    marginTop: 12,
    textAlignVertical: 'top',
    backgroundColor: BrandColors.background,
    color: BrandColors.text,
  },
  modalActionRow: { flexDirection: 'row', marginTop: 22, gap: 10 },
  modalCancel: {
    flex: 1,
    paddingVertical: 14,
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 12,
  },
  modalCancelText: { color: BrandColors.textSecondary, fontWeight: '700', fontSize: 15 },
  modalSubmit: {
    flex: 1.6,
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modalSubmitText: { color: BrandColors.surface, fontWeight: '800', fontSize: 15 },
});
