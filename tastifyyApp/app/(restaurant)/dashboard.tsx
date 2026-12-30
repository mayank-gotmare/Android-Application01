import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Switch,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useAuthStore } from '../../store/authStore';
import api from '../../api/axios';
import socketService from '../../api/socket';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

type OrderTabKey = 'live' | 'pending' | 'preparing' | 'ready' | 'history';

function formatElapsedTime(iso?: string | null): string {
  if (!iso) return 'Just now';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(diffMs) || diffMs < 60000) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default function RestaurantDashboard() {
  const insets = useSafeAreaInsets();
  const { user, token } = useAuthStore();

  const [orders, setOrders] = useState<any[]>([]);
  const [historyOrders, setHistoryOrders] = useState<any[]>([]);
  const [profile, setProfile] = useState<any>(null);
  const [kpis, setKpis] = useState<any>(null);
  const [menuStats, setMenuStats] = useState({ total: 0, outOfStock: 0 });
  const [activeTab, setActiveTab] = useState<OrderTabKey>('live');

  const [isOpen, setIsOpen] = useState(true);
  const [togglingOpen, setTogglingOpen] = useState(false);
  const [busyMode, setBusyMode] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState('Updated just now');
  const [incomingOrder, setIncomingOrder] = useState<any | null>(null);

  const triggerIncomingAlertHaptics = () => {
    try {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setTimeout(() => {
        try {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        } catch {}
      }, 300);
      setTimeout(() => {
        try {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
        } catch {}
      }, 700);
    } catch {}
  };

  const fetchDashboardData = useCallback(async () => {
    try {
      const [ordersRes, profileRes, analyticsRes, menuRes, txRes] = await Promise.allSettled([
        api.get('/orders/restaurant/active'),
        api.get('/profile'),
        api.get('/analytics/restaurant', { params: { period: 'today' } }),
        api.get('/menu/items'),
        api.get('/orders/restaurant/transactions'),
      ]);

      if (ordersRes.status === 'fulfilled') {
        const orderList = ordersRes.value.data?.data || [];
        setOrders(orderList);
        const pending = orderList.find((o: any) => o.status === 'pending');
        if (pending) {
          setIncomingOrder((prev: any) => prev || pending);
        }
      }

      if (profileRes.status === 'fulfilled' && profileRes.value.data?.data) {
        const p = profileRes.value.data.data;
        setProfile(p);
        setIsOpen(Boolean(p.is_open));
        setBusyMode(Boolean(p.busy_mode));
        if (p.id) socketService.joinRestaurant(p.id);
      }

      if (analyticsRes.status === 'fulfilled' && analyticsRes.value.data?.data?.kpis) {
        setKpis(analyticsRes.value.data.data.kpis);
      }

      if (menuRes.status === 'fulfilled' && Array.isArray(menuRes.value.data?.data)) {
        const items = menuRes.value.data.data;
        setMenuStats({
          total: items.length,
          outOfStock: items.filter((i: any) => i.is_available === false).length,
        });
      }

      if (txRes.status === 'fulfilled') {
        const txData = txRes.value.data?.data;
        const pastList = Array.isArray(txData?.orders)
          ? txData.orders
          : Array.isArray(txData)
          ? txData
          : [];
        setHistoryOrders(pastList.slice(0, 15));
      }

      const now = new Date();
      setLastUpdatedLabel(
        `Updated ${now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
      );
    } catch (err: any) {
      if (err?.response?.status !== 401) {
        console.warn('Failed to load restaurant dashboard', err);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboardData();

    api
      .get('/menu/info')
      .then((res) => {
        const restId = res.data?.data?.restaurant_id;
        if (restId) socketService.joinRestaurant(restId);
      })
      .catch(() => {});

    const socket = socketService.getSocket();
    if (!socket) return;

    const handleNewOrder = (data: any) => {
      triggerIncomingAlertHaptics();
      void fetchDashboardData();
      if (data) setIncomingOrder(data);
    };

    const handleOrderConfirmed = () => {
      void fetchDashboardData();
    };

    const handleNotification = (notification: any) => {
      toast.info(notification?.title || 'Notification', notification?.body || '');
    };

    socket.on('order:created', handleNewOrder);
    socket.on('order:restaurant_confirmed', handleOrderConfirmed);
    socket.on('notification:new', handleNotification);

    return () => {
      socket.off('order:created', handleNewOrder);
      socket.off('order:restaurant_confirmed', handleOrderConfirmed);
      socket.off('notification:new', handleNotification);
    };
  }, [token, user?.id, fetchDashboardData]);

  const updateStatus = async (orderId: string, status: string) => {
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch {}

    const executeUpdate = async () => {
      try {
        setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
        if (incomingOrder?.id === orderId || incomingOrder?.orderId === orderId) {
          setIncomingOrder(null);
        }
        await api.put(`/orders/${orderId}/status`, { status });
        toast.success(
          status === 'restaurant_confirmed'
            ? 'Order Accepted'
            : status === 'ready'
            ? 'Marked Ready for Pickup'
            : status === 'rejected'
            ? 'Order Rejected'
            : 'Order Updated',
          `Order is now ${status.replace('_', ' ')}`
        );
        void fetchDashboardData();
      } catch {
        popup.error('Update Failed', 'Failed to update order status');
        void fetchDashboardData();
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

  const handleToggleAcceptingOrders = async (nextVal: boolean) => {
    if (togglingOpen) return;
    setTogglingOpen(true);
    setIsOpen(nextVal);
    try {
      await api.patch('/profile/accepting-orders', { is_open: nextVal });
      toast.success(
        nextVal ? 'Store Online' : 'Store Offline',
        nextVal ? 'Kitchen is now accepting live orders' : 'Incoming orders paused'
      );
    } catch {
      setIsOpen(!nextVal);
      popup.error('Update Failed', 'Unable to update store open/closed status');
    } finally {
      setTogglingOpen(false);
    }
  };

  const toggleBusyMode = async () => {
    const nextBusy = !busyMode;
    setBusyMode(nextBusy);
    try {
      await api.patch('/profile/busy-mode', {
        busy_mode: nextBusy,
        prep_time_override_mins: nextBusy ? 35 : 20,
      });
      toast.success(
        nextBusy ? 'Busy Mode ON' : 'Busy Mode OFF',
        nextBusy ? 'Prep time increased (+15m)' : 'Normal prep time restored'
      );
    } catch {
      setBusyMode(!nextBusy);
      popup.error('Update Failed', 'Unable to update busy mode');
    }
  };

  const pendingOrders = useMemo(
    () => orders.filter((o) => o.status === 'pending'),
    [orders]
  );
  const preparingOrders = useMemo(
    () => orders.filter((o) => o.status === 'restaurant_confirmed' || o.status === 'preparing'),
    [orders]
  );
  const readyOrders = useMemo(
    () => orders.filter((o) => o.status === 'ready'),
    [orders]
  );

  const displayedOrders = useMemo(() => {
    switch (activeTab) {
      case 'pending':
        return pendingOrders;
      case 'preparing':
        return preparingOrders;
      case 'ready':
        return readyOrders;
      case 'history':
        return historyOrders;
      case 'live':
      default:
        return orders;
    }
  }, [activeTab, orders, pendingOrders, preparingOrders, readyOrders, historyOrders]);

  const restaurantName = profile?.name || user?.name || 'My Restaurant';
  const restaurantLocationLine = [profile?.city || profile?.address_line, profile?.id ? `ID: #${String(profile.id).slice(-5).toUpperCase()}` : null]
    .filter(Boolean)
    .join(' • ');
  const avatarInitial = restaurantName.trim().charAt(0).toUpperCase() || 'R';

  const todayRevenue = Number(kpis?.today_revenue ?? 0);
  const todayOrdersCount = Number(kpis?.today_orders ?? orders.length);
  const completedCount = Number(kpis?.completed_orders ?? 0);
  const basePrepMins = Number(profile?.avg_preparation_time_mins || 20);
  const effectivePrepMins = busyMode ? basePrepMins + 15 : basePrepMins;
  const ratingVal = Number(profile?.rating || 0);
  const reviewsCount = Number(profile?.reviews_count || 0);
  const lastOrderTimestamp = orders[0]?.created_at || historyOrders[0]?.created_at;

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Top Restaurant Header */}
      <View style={[styles.topHeader, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <TouchableOpacity
          style={styles.headerTitleCol}
          activeOpacity={0.75}
          onPress={() => router.push('/(restaurant)/profile')}
        >
          <Text style={styles.restaurantTitle} numberOfLines={1}>
            {restaurantName}
          </Text>
          <View style={styles.locationSubRow}>
            <Ionicons name="location-outline" size={13} color={BrandColors.textMuted} />
            <Text style={styles.locationSubText} numberOfLines={1}>
              {restaurantLocationLine || 'Tap to manage store profile'}
            </Text>
            <Ionicons name="chevron-down" size={12} color={BrandColors.textMuted} />
          </View>
        </TouchableOpacity>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => {
              if (pendingOrders.length > 0) {
                setIncomingOrder(pendingOrders[0]);
              } else {
                setActiveTab('pending');
              }
            }}
            accessibilityLabel="Pending Orders"
          >
            <Ionicons name="notifications-outline" size={20} color={BrandColors.text} />
            {pendingOrders.length > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {pendingOrders.length > 9 ? '9+' : pendingOrders.length}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => router.push('/(restaurant)/reviews')}
            accessibilityLabel="Customer Reviews"
          >
            <Ionicons name="chatbox-ellipses-outline" size={19} color={BrandColors.text} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.avatarCircle}
            onPress={() => router.push('/(restaurant)/profile')}
            accessibilityLabel="Store Profile"
          >
            <Text style={styles.avatarInitialText}>{avatarInitial}</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(insets.bottom, 16) + 92 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void fetchDashboardData();
            }}
            colors={[BrandColors.primary]}
          />
        }
      >
        {/* Accent Strip + Floating Online Status Card */}
        <View style={styles.accentStripContainer}>
          <View style={styles.accentStripBg} />
          <View style={styles.statusCard}>
            <View style={styles.statusLeftCol}>
              <View style={[styles.statusPill, !isOpen && styles.statusPillOffline]}>
                <View style={[styles.statusDot, !isOpen && styles.statusDotOffline]} />
                <Text style={[styles.statusPillText, !isOpen && styles.statusPillTextOffline]}>
                  {isOpen ? 'ONLINE • Accepting Orders' : 'OFFLINE • Orders Paused'}
                </Text>
              </View>
              <View style={styles.statusMetaRow}>
                <Text style={styles.statusMetaText} numberOfLines={1}>
                  {lastOrderTimestamp
                    ? `Last order ${formatElapsedTime(lastOrderTimestamp)}`
                    : 'Ready for incoming orders'}
                </Text>
                <TouchableOpacity
                  onPress={toggleBusyMode}
                  style={[styles.busyChip, busyMode && styles.busyChipActive]}
                  activeOpacity={0.8}
                >
                  <Text style={[styles.busyChipText, busyMode && styles.busyChipTextActive]}>
                    {busyMode ? 'Busy +15m ON' : 'Busy +15m'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <Switch
              value={isOpen}
              onValueChange={handleToggleAcceptingOrders}
              disabled={togglingOpen}
              trackColor={{ false: '#CBD5E1', true: BrandColors.secondary }}
              thumbColor="#FFFFFF"
            />
          </View>
        </View>

        {/* Today's Summary 2x2 Grid */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Today&apos;s Summary</Text>
          <Text style={styles.updatedLabel}>{lastUpdatedLabel}</Text>
        </View>

        <View style={styles.gridWrap}>
          <View style={styles.gridRow}>
            <View style={styles.kpiCard}>
              <View style={styles.kpiIconRow}>
                <Ionicons name="trending-up-outline" size={18} color={BrandColors.primary} />
              </View>
              <Text style={styles.kpiLabel}>Today&apos;s Sales</Text>
              <Text style={styles.kpiValue}>₹{todayRevenue.toLocaleString('en-IN')}</Text>
              <View style={styles.kpiBadgeGreen}>
                <Text style={styles.kpiBadgeGreenText}>{todayOrdersCount} orders today</Text>
              </View>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiIconRow}>
                <Ionicons name="cart-outline" size={18} color={BrandColors.primary} />
              </View>
              <Text style={styles.kpiLabel}>Orders</Text>
              <Text style={styles.kpiValue}>{todayOrdersCount}</Text>
              <Text style={styles.kpiSubtleText} numberOfLines={1}>
                {completedCount} Done • {orders.length} Live
              </Text>
            </View>
          </View>

          <View style={styles.gridRow}>
            <View style={styles.kpiCard}>
              <View style={styles.kpiIconRow}>
                <Ionicons name="timer-outline" size={18} color={BrandColors.primary} />
              </View>
              <Text style={styles.kpiLabel}>Avg. Prep Time</Text>
              <Text style={styles.kpiValue}>{effectivePrepMins} min</Text>
              <View style={[styles.kpiBadgeGreen, busyMode && styles.kpiBadgeWarn]}>
                <Text style={[styles.kpiBadgeGreenText, busyMode && styles.kpiBadgeWarnText]}>
                  {busyMode ? 'Busy (+15m)' : 'On Time'}
                </Text>
              </View>
            </View>

            <View style={styles.kpiCard}>
              <View style={styles.kpiIconRow}>
                <Ionicons name="star-outline" size={18} color={BrandColors.primary} />
              </View>
              <Text style={styles.kpiLabel}>Customer Rating</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={styles.kpiValue}>{ratingVal > 0 ? ratingVal.toFixed(1) : 'New'}</Text>
                <Ionicons name="star" size={16} color="#F59E0B" />
              </View>
              <Text style={styles.kpiSubtleText} numberOfLines={1}>
                {reviewsCount} {reviewsCount === 1 ? 'review' : 'reviews'}
              </Text>
            </View>
          </View>
        </View>

        {/* Segmented Order Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabsBar}
        >
          {(
            [
              { key: 'live', label: `Live Orders (${orders.length})` },
              { key: 'pending', label: `Pending (${pendingOrders.length})` },
              { key: 'preparing', label: `Preparing (${preparingOrders.length})` },
              { key: 'ready', label: `Ready (${readyOrders.length})` },
              { key: 'history', label: 'History' },
            ] as { key: OrderTabKey; label: string }[]
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabItem, active && styles.tabItemActive]}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.75}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Orders List */}
        <View style={styles.ordersWrap}>
          {displayedOrders.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="receipt-outline" size={28} color={BrandColors.primary} />
              </View>
              <Text style={styles.emptyTitle}>
                {activeTab === 'history' ? 'No Past Orders Yet' : 'No Orders in This Tab'}
              </Text>
              <Text style={styles.emptySub}>
                {activeTab === 'history'
                  ? 'Completed orders will appear here once delivered.'
                  : 'New customer orders will appear here automatically in real time.'}
              </Text>
            </View>
          ) : (
            displayedOrders.map((order) => {
              const status = String(order.status || '').toLowerCase();
              const isPending = status === 'pending';
              const isConfirmed = status === 'restaurant_confirmed';
              const isPreparing = status === 'preparing';
              const isReady = status === 'ready';
              const shortId = String(order.id || '').slice(-6).toUpperCase();
              const itemList = Array.isArray(order.order_items) ? order.order_items : [];
              const itemCount = itemList.reduce((sum: number, i: any) => sum + Number(i.quantity || 1), 0);
              const totalAmt = Number(order.total_amount || 0).toFixed(0);
              const payMethod = order.payment_method === 'cod' ? 'COD' : 'Prepaid';

              const statusColor = isPending
                ? BrandColors.primaryDark
                : isPreparing || isConfirmed
                ? '#D97706'
                : isReady
                ? BrandColors.secondaryDark
                : BrandColors.textSecondary;

              const statusHeading = isPending
                ? 'NEW ORDER'
                : isConfirmed
                ? 'CONFIRMED'
                : isPreparing
                ? 'PREPARING'
                : isReady
                ? 'READY'
                : status.replace(/_/g, ' ').toUpperCase();

              return (
                <View
                  key={order.id}
                  style={[styles.orderCard, isPending && styles.orderCardPending]}
                >
                  <View style={styles.orderCardTop}>
                    <Text style={[styles.orderStatusTag, { color: statusColor }]} numberOfLines={1}>
                      {statusHeading} • #{shortId}
                    </Text>
                    <Text style={styles.orderTimeText}>
                      {formatElapsedTime(order.created_at)}
                    </Text>
                  </View>

                  <Text style={styles.orderMetaLine}>
                    {itemCount > 0 ? `${itemCount} ${itemCount === 1 ? 'Item' : 'Items'} • ` : ''}
                    ₹{totalAmt} • {payMethod}
                    {order.customer?.name ? ` • ${order.customer.name}` : ''}
                  </Text>

                  {itemList.length > 0 && (
                    <View style={styles.orderItemsBox}>
                      {itemList.map((item: any, idx: number) => (
                        <Text key={item.id || idx} style={styles.orderItemLine}>
                          • {item.quantity}x {item.name_snapshot}
                        </Text>
                      ))}
                    </View>
                  )}

                  {order.special_instructions ? (
                    <Text style={styles.instructionLine} numberOfLines={2}>
                      Instruction: {order.special_instructions}
                    </Text>
                  ) : null}

                  {order.delivery_partner?.name ? (
                    <Text style={styles.riderLine}>
                      Rider: {order.delivery_partner.name}
                      {order.delivery_partner.phone ? ` (${order.delivery_partner.phone})` : ''}
                    </Text>
                  ) : null}

                  {/* Action Buttons */}
                  {isPending && (
                    <View style={styles.pendingActionsRow}>
                      <TouchableOpacity
                        style={styles.rejectOutlineBtn}
                        onPress={() => updateStatus(order.id, 'rejected')}
                        activeOpacity={0.8}
                      >
                        <Text style={styles.rejectOutlineText}>REJECT</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.acceptSolidBtn}
                        onPress={() => updateStatus(order.id, 'restaurant_confirmed')}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.acceptSolidText}>ACCEPT ORDER</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {isConfirmed && (
                    <TouchableOpacity
                      style={styles.primaryActionBtn}
                      onPress={() => updateStatus(order.id, 'preparing')}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.primaryActionText}>START PREPARING</Text>
                    </TouchableOpacity>
                  )}

                  {isPreparing && (
                    <TouchableOpacity
                      style={styles.outlineActionBtn}
                      onPress={() => updateStatus(order.id, 'ready')}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.outlineActionText}>MARK AS READY</Text>
                    </TouchableOpacity>
                  )}

                  {isReady && (
                    <TouchableOpacity
                      style={styles.outlineGreenBtn}
                      onPress={() => void fetchDashboardData()}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.outlineGreenText}>READY FOR RIDER PICKUP</Text>
                    </TouchableOpacity>
                  )}
                </View>
              );
            })
          )}
        </View>

        {/* Quick Actions 2x2 Grid */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
        </View>

        <View style={styles.gridWrap}>
          <View style={styles.gridRow}>
            <TouchableOpacity
              style={styles.quickTile}
              onPress={() => router.push('/(restaurant)/menu')}
              activeOpacity={0.8}
            >
              <Ionicons name="clipboard-outline" size={20} color={BrandColors.textSecondary} />
              <Text style={styles.quickTileTitle}>Menu Management</Text>
              <View style={[styles.quickBadge, menuStats.outOfStock > 0 && styles.quickBadgeWarn]}>
                <Text
                  style={[styles.quickBadgeText, menuStats.outOfStock > 0 && styles.quickBadgeWarnText]}
                  numberOfLines={1}
                >
                  {menuStats.outOfStock > 0
                    ? `${menuStats.outOfStock} Out of Stock`
                    : `${menuStats.total} Active Items`}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickTile}
              onPress={() => router.push('/(restaurant)/coupons')}
              activeOpacity={0.8}
            >
              <Ionicons name="pricetag-outline" size={20} color={BrandColors.textSecondary} />
              <Text style={styles.quickTileTitle}>Create Offer / Discount</Text>
              <View style={styles.quickBadgeGreen}>
                <Text style={styles.quickBadgeGreenText} numberOfLines={1}>
                  Manage Coupons
                </Text>
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.gridRow}>
            <TouchableOpacity
              style={styles.quickTile}
              onPress={() => router.push('/(restaurant)/reviews')}
              activeOpacity={0.8}
            >
              <Ionicons name="star-outline" size={20} color={BrandColors.textSecondary} />
              <Text style={styles.quickTileTitle}>Customer Reviews</Text>
              <Text style={styles.quickTileSub} numberOfLines={1}>
                {reviewsCount} total reviews
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickTile}
              onPress={() => router.push('/(restaurant)/transactions')}
              activeOpacity={0.8}
            >
              <Ionicons name="card-outline" size={20} color={BrandColors.textSecondary} />
              <Text style={styles.quickTileTitle}>Payouts & Finances</Text>
              <Text style={styles.quickTileSub} numberOfLines={1}>
                View settlements
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Incoming Order Alert Modal */}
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
                onPress={() =>
                  updateStatus(incomingOrder?.id || incomingOrder?.orderId, 'restaurant_confirmed')
                }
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
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: BrandColors.background },

  // Header
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  headerTitleCol: { flex: 1, marginRight: 10 },
  restaurantTitle: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  locationSubRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  locationSubText: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '500', flexShrink: 1 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: BrandColors.primary,
    minWidth: 17,
    height: 17,
    borderRadius: 8.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 9.5, fontWeight: '800' },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BrandColors.primary,
  },
  avatarInitialText: { fontSize: 15, fontWeight: '800', color: BrandColors.primaryDark },

  scroll: { flexGrow: 1 },

  // Accent Banner + Floating Status Card
  accentStripContainer: { position: 'relative', paddingHorizontal: 16, paddingTop: 12, marginBottom: 16 },
  accentStripBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 44,
    backgroundColor: BrandColors.primary,
  },
  statusCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  statusLeftCol: { flex: 1, gap: 8 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    gap: 6,
  },
  statusPillOffline: { backgroundColor: BrandColors.dangerLight },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.secondary },
  statusDotOffline: { backgroundColor: BrandColors.danger },
  statusPillText: { fontSize: 12.5, fontWeight: '800', color: BrandColors.secondaryDark },
  statusPillTextOffline: { color: BrandColors.danger },
  statusMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  statusMetaText: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '500' },
  busyChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  busyChipActive: { backgroundColor: '#FEF3C7', borderColor: '#F59E0B' },
  busyChipText: { fontSize: 11, fontWeight: '700', color: BrandColors.textSecondary },
  busyChipTextActive: { color: '#B45309' },

  // Today's Summary
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  updatedLabel: { fontSize: 12, fontWeight: '500', color: BrandColors.textMuted },

  gridWrap: {
    paddingHorizontal: 16,
    gap: 10,
    marginBottom: 16,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 4,
  },
  kpiIconRow: { marginBottom: 2 },
  kpiLabel: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  kpiValue: { fontSize: 20, fontWeight: '900', color: BrandColors.text },
  kpiSubtleText: { fontSize: 11.5, fontWeight: '600', color: BrandColors.textMuted, marginTop: 2 },
  kpiBadgeGreen: {
    alignSelf: 'flex-start',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 2,
  },
  kpiBadgeGreenText: { fontSize: 11, fontWeight: '700', color: BrandColors.secondaryDark },
  kpiBadgeWarn: { backgroundColor: '#FEF3C7' },
  kpiBadgeWarnText: { color: '#B45309' },

  // Segmented Tabs
  tabsBar: {
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
    gap: 18,
    marginBottom: 14,
  },
  tabItem: { paddingVertical: 10, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabItemActive: { borderBottomColor: BrandColors.primary },
  tabText: { fontSize: 13.5, fontWeight: '600', color: BrandColors.textMuted },
  tabTextActive: { color: BrandColors.primary, fontWeight: '800' },

  // Orders List
  ordersWrap: { paddingHorizontal: 16, marginBottom: 18 },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 4 },
  emptySub: { fontSize: 13, color: BrandColors.textMuted, textAlign: 'center', lineHeight: 19 },

  orderCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  orderCardPending: {
    backgroundColor: '#FFFBF5',
    borderColor: BrandColors.primary,
    borderWidth: 1.5,
  },
  orderCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  orderStatusTag: { fontSize: 13.5, fontWeight: '900', flex: 1 },
  orderTimeText: { fontSize: 12, fontWeight: '500', color: BrandColors.textMuted },
  orderMetaLine: { fontSize: 12.5, fontWeight: '600', color: BrandColors.textSecondary, marginBottom: 8 },
  orderItemsBox: { marginBottom: 8, gap: 3 },
  orderItemLine: { fontSize: 13.5, fontWeight: '600', color: BrandColors.text },
  instructionLine: { fontSize: 12, fontWeight: '600', color: BrandColors.textSecondary, marginBottom: 8 },
  riderLine: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted, marginBottom: 10 },

  pendingActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  rejectOutlineBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: '#EF4444',
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
  },
  rejectOutlineText: { fontSize: 13, fontWeight: '800', color: '#EF4444' },
  acceptSolidBtn: {
    flex: 1.4,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: BrandColors.secondary,
    alignItems: 'center',
  },
  acceptSolidText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },

  primaryActionBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
  },
  primaryActionText: { fontSize: 13, fontWeight: '800', color: '#FFFFFF' },

  outlineActionBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
  },
  outlineActionText: { fontSize: 13, fontWeight: '800', color: BrandColors.primary },

  outlineGreenBtn: {
    marginTop: 4,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: BrandColors.secondary,
    backgroundColor: BrandColors.secondaryLight,
    alignItems: 'center',
  },
  outlineGreenText: { fontSize: 12.5, fontWeight: '800', color: BrandColors.secondaryDark },

  // Quick Actions
  quickTile: {
    flex: 1,
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 6,
  },
  quickTileTitle: { fontSize: 13.5, fontWeight: '800', color: BrandColors.text },
  quickTileSub: { fontSize: 12, fontWeight: '500', color: BrandColors.textMuted },
  quickBadge: {
    alignSelf: 'flex-start',
    backgroundColor: BrandColors.background,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  quickBadgeText: { fontSize: 11, fontWeight: '700', color: BrandColors.textSecondary },
  quickBadgeWarn: { backgroundColor: '#FEF3C7' },
  quickBadgeWarnText: { color: '#B45309' },
  quickBadgeGreen: {
    alignSelf: 'flex-start',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  quickBadgeGreenText: { fontSize: 11, fontWeight: '700', color: BrandColors.secondaryDark },

  // Incoming Order Modal Styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  incomingModal: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: BrandColors.surface,
    borderRadius: 24,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 10,
  },
  incomingBadgeRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  incomingIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  incomingRejectBtn: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: '#EF4444',
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginRight: 12,
  },
  incomingRejectText: { color: '#EF4444', fontSize: 15, fontWeight: '800' },
  incomingAcceptBtn: {
    flex: 2,
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  incomingAcceptText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
});
