import React, { useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  Linking,
  Animated,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { useLocalSearchParams, router } from 'expo-router';
import api from '../../../api/axios';
import socketService from '../../../api/socket';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useAuthStore } from '../../../store/authStore';
import { useActiveOrderStore, ACTIVE_STATUSES } from '../../../store/activeOrderStore';
import { BrandColors } from '../../../constants/theme';
import { popup, toast } from '../../../store/popupStore';

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export default function OrderDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuthStore();
  const [order, setOrder] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [riderLocation, setRiderLocation] = useState<{ lat: number; lng: number } | null>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  const syncActiveBar = (ord: any) => {
    if (!ord) return;
    const store = useActiveOrderStore.getState();
    if (ACTIVE_STATUSES.includes(String(ord.status || '').toLowerCase())) {
      store.setActiveOrder({
        id: ord.id,
        status: ord.status,
        created_at: ord.created_at,
        total_amount: Number(ord.total_amount || 0),
        restaurant: ord.restaurant,
      });
    } else {
      store.setActiveOrder(null);
    }
  };

  const fetchOrder = async (quiet = false) => {
    const authState = useAuthStore.getState();
    if (!id || !authState.token || !authState.user?.id) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const res = await api.get(`/orders/customer/${id}`);
      const ord = res.data.data;
      setOrder(ord);
      syncActiveBar(ord);
      if (ord?.delivery_partner?.current_latitude && ord?.delivery_partner?.current_longitude) {
        setRiderLocation((prev) =>
          prev || {
            lat: Number(ord.delivery_partner.current_latitude),
            lng: Number(ord.delivery_partner.current_longitude),
          }
        );
      }
    } catch (err: any) {
      const latestAuth = useAuthStore.getState();
      if (err?.response?.status === 401 || !latestAuth.token || !latestAuth.user?.id) {
        // Ignore auth-related fetch cancellations silently when logged out
        return;
      }
      if (!quiet) {
        popup.error('Error', 'Failed to load order details');
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/(customer)/orders');
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 0.35, duration: 750, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);

  useEffect(() => {
    if (!user?.id || !id) {
      setLoading(false);
      return;
    }

    fetchOrder();

    const handleStatusUpdate = (data: any) => {
      if (data?.orderId === id) {
        setOrder((prev: any) => {
          const updated = prev ? { ...prev, status: data.status } : prev;
          syncActiveBar(updated);
          return updated;
        });
        fetchOrder(true);
      }
    };

    const handleRiderLoc = (data: any) => {
      if (data?.orderId === id && data?.lat && data?.lng) {
        setRiderLocation({ lat: Number(data.lat), lng: Number(data.lng) });
      }
    };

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

    const bindListeners = () => {
      const sock = socketService.getSocket();
      if (!sock) return null;
      statusEvents.forEach((ev) => sock.on(ev, handleStatusUpdate));
      sock.on('rider_location_update', handleRiderLoc);
      return sock;
    };

    let boundSocket = bindListeners();
    const retryTimer = !boundSocket
      ? setTimeout(() => {
          boundSocket = bindListeners();
        }, 1200)
      : null;

    // Fallback polling every 10s while order is active and customer is authenticated
    const pollId = setInterval(() => {
      fetchOrder(true);
    }, 10000);

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(pollId);
      const sock = boundSocket || socketService.getSocket();
      if (sock) {
        statusEvents.forEach((ev) => sock.off(ev, handleStatusUpdate));
        sock.off('rider_location_update', handleRiderLoc);
      }
    };
  }, [id, user?.id]);

  const handleCloseTracker = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(customer)/home');
    }
  };

  const handleCancelOrder = () => {
    popup.confirm({
      title: 'Cancel Order?',
      message:
        'Are you sure you want to cancel this order? Any prepaid amount will be refunded automatically to your payment source.',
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
          useActiveOrderStore.getState().setActiveOrder(null);
          toast.warning('Order Cancelled', 'Your order was cancelled and refund initiated.');
          fetchOrder(true);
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

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }
  if (!order) return null;

  const getStageMeta = (status: string) => {
    switch (status) {
      case 'pending':
        if (order.payment_method && order.payment_method !== 'cod' && order.payment_status !== 'success') {
          return {
            title: order.payment_status === 'failed' ? 'Payment Failed / Cancelled' : 'Awaiting Online Payment',
            subtitle: 'Complete online payment before kitchen confirmation, or cancel this unpaid order.',
            color: BrandColors.danger,
            bg: BrandColors.dangerLight,
            pct: 12,
            eta: 'Payment Pending',
            riderProgress: 0.04,
          };
        }
        return {
          title: 'Order Placed • Waiting Confirmation',
          subtitle: 'Sent to kitchen. Waiting for restaurant to accept your order.',
          color: BrandColors.primary,
          bg: BrandColors.primaryLight,
          pct: 18,
          eta: `${order.restaurant?.avg_preparation_time_mins || 30} - ${(order.restaurant?.avg_preparation_time_mins || 30) + 10} mins`,
          riderProgress: 0.08,
        };
      case 'restaurant_confirmed':
      case 'accepted':
        return {
          title: 'Order Confirmed by Kitchen',
          subtitle: 'The restaurant accepted your order and is warming up the stove!',
          color: BrandColors.primaryDark,
          bg: BrandColors.primaryLight,
          pct: 38,
          eta: `${Math.max(15, (order.restaurant?.avg_preparation_time_mins || 30) - 5)} mins`,
          riderProgress: 0.22,
        };
      case 'preparing':
        return {
          title: 'Chef is Preparing Your Food',
          subtitle: 'Freshly cooking your dishes right now.',
          color: BrandColors.warning,
          bg: '#FEF3C7',
          pct: 58,
          eta: `${Math.max(12, Math.round((order.restaurant?.avg_preparation_time_mins || 25) * 0.65))} mins`,
          riderProgress: 0.36,
        };
      case 'ready':
      case 'ready_for_pickup':
      case 'rider_assigned':
        return {
          title: 'Food Ready • Rider Heading to Kitchen',
          subtitle: 'Your food is packed hot and a delivery partner is picking it up.',
          color: BrandColors.info,
          bg: '#EFF6FF',
          pct: 74,
          eta: '12 - 18 mins',
          riderProgress: 0.52,
        };
      case 'picked_up':
      case 'out_for_delivery':
        return {
          title: 'Out for Delivery! 🛵',
          subtitle: 'Your rider is on the way to your doorstep with your order.',
          color: BrandColors.secondaryDark,
          bg: BrandColors.secondaryLight,
          pct: 88,
          eta: '5 - 12 mins',
          riderProgress: 0.78,
        };
      case 'delivered':
        return {
          title: 'Order Delivered! 🎉',
          subtitle: 'Enjoy your delicious meal from Tastifyy!',
          color: BrandColors.secondary,
          bg: BrandColors.secondaryLight,
          pct: 100,
          eta: 'Delivered',
          riderProgress: 1,
        };
      case 'cancelled':
      case 'rejected':
        return {
          title: status === 'rejected' ? 'Order Rejected by Restaurant' : 'Order Cancelled',
          subtitle: order.cancellation_reason || 'Order was cancelled. Any prepaid amount will be refunded.',
          color: BrandColors.danger,
          bg: BrandColors.dangerLight,
          pct: 100,
          eta: 'Cancelled',
          riderProgress: 0,
        };
      default:
        return {
          title: status.replace(/_/g, ' ').toUpperCase(),
          subtitle: 'Tracking live order updates.',
          color: BrandColors.primary,
          bg: BrandColors.primaryLight,
          pct: 25,
          eta: 'Updating...',
          riderProgress: 0.15,
        };
    }
  };

  const stageMeta = getStageMeta(order.status || 'pending');
  const isTerminal =
    order.status === 'delivered' || order.status === 'cancelled' || order.status === 'rejected';

  const destLat = order.delivery_address?.latitude ? Number(order.delivery_address.latitude) : null;
  const destLng = order.delivery_address?.longitude ? Number(order.delivery_address.longitude) : null;
  const distToCustomer =
    riderLocation && destLat && destLng
      ? haversineKm(riderLocation.lat, riderLocation.lng, destLat, destLng)
      : null;

  const openLiveMap = () => {
    if (riderLocation) {
      const url =
        destLat && destLng
          ? `https://www.google.com/maps/dir/?api=1&origin=${riderLocation.lat},${riderLocation.lng}&destination=${destLat},${destLng}`
          : `https://www.google.com/maps?q=${riderLocation.lat},${riderLocation.lng}`;
      Linking.openURL(url);
      return;
    }
    if (order.restaurant?.latitude && order.restaurant?.longitude && destLat && destLng) {
      Linking.openURL(
        `https://www.google.com/maps/dir/?api=1&origin=${order.restaurant.latitude},${order.restaurant.longitude}&destination=${destLat},${destLng}`
      );
      return;
    }
    toast.info('Map Unavailable', 'Coordinates are updating as the rider moves.');
  };

  // Timeline steps
  const steps = [
    { label: 'Placed', key: 'pending', icon: 'receipt-outline' as const },
    { label: 'Confirmed', key: 'restaurant_confirmed', icon: 'checkmark-done-outline' as const },
    { label: 'Preparing', key: 'preparing', icon: 'flame-outline' as const },
    { label: 'On Way', key: 'out_for_delivery', icon: 'bicycle-outline' as const },
    { label: 'Delivered', key: 'delivered', icon: 'home-outline' as const },
  ];

  const getStepState = (stepKey: string) => {
    const orderRank: Record<string, number> = {
      pending: 1,
      restaurant_confirmed: 2,
      accepted: 2,
      preparing: 3,
      ready: 3,
      ready_for_pickup: 4,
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
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={handleCloseTracker} activeOpacity={0.75}>
          <Ionicons name="arrow-back" size={22} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>Live Order Tracking</Text>
          <Text style={styles.headerSub}>Order #{order.id.slice(-6).toUpperCase()}</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshHeaderBtn}
          onPress={() => {
            setRefreshing(true);
            fetchOrder(true);
          }}
        >
          <Ionicons name="refresh" size={18} color={BrandColors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              fetchOrder(true);
            }}
            colors={[BrandColors.primary]}
          />
        }
      >
        {/* Hero Live Status Banner */}
        <View style={[styles.heroCard, { borderTopColor: stageMeta.color }]}>
          <View style={styles.heroTopRow}>
            {!isTerminal ? (
              <View style={styles.liveChip}>
                <Animated.View style={[styles.livePulseDot, { opacity: pulseAnim }]} />
                <Text style={styles.liveChipText}>LIVE UPDATES</Text>
              </View>
            ) : (
              <View style={[styles.liveChip, { backgroundColor: stageMeta.bg }]}>
                <Text style={[styles.liveChipText, { color: stageMeta.color }]}>
                  {order.status === 'delivered' ? 'COMPLETED' : 'CLOSED'}
                </Text>
              </View>
            )}
            <View style={[styles.etaChip, { backgroundColor: stageMeta.bg }]}>
              <Ionicons name="time-outline" size={13} color={stageMeta.color} />
              <Text style={[styles.etaText, { color: stageMeta.color }]}>{stageMeta.eta}</Text>
            </View>
          </View>

          <Text style={styles.heroTitle}>{stageMeta.title}</Text>
          <Text style={styles.heroSubtitle}>{stageMeta.subtitle}</Text>

          {!isTerminal || order.status === 'delivered' ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${stageMeta.pct}%`, backgroundColor: stageMeta.color },
                ]}
              />
            </View>
          ) : null}

          {/* Stepped Timeline */}
          {order.status !== 'cancelled' && order.status !== 'rejected' && (
            <View style={styles.timelineContainer}>
              {steps.map((st) => {
                const state = getStepState(st.key);
                return (
                  <View key={st.key} style={styles.timelineStep}>
                    <View
                      style={[
                        styles.timelineDot,
                        state === 'completed' && styles.timelineDotCompleted,
                        state === 'current' && styles.timelineDotCurrent,
                      ]}
                    >
                      {state === 'completed' ? (
                        <Ionicons name="checkmark" size={13} color="#FFF" />
                      ) : (
                        <Ionicons
                          name={st.icon}
                          size={13}
                          color={state === 'current' ? BrandColors.primary : BrandColors.textMuted}
                        />
                      )}
                    </View>
                    <Text
                      style={[
                        styles.timelineLabel,
                        state === 'current' && styles.timelineLabelCurrent,
                        state === 'completed' && styles.timelineLabelCompleted,
                      ]}
                    >
                      {st.label}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Live Route & GPS Tracker Card */}
        {order.status !== 'cancelled' && order.status !== 'rejected' && (
          <View style={styles.routeCard}>
            <View style={styles.routeHeader}>
              <View style={styles.routeTitleRow}>
                <MaterialCommunityIcons name="map-marker-path" size={18} color={BrandColors.primary} />
                <Text style={styles.routeTitle}>Live Delivery Route</Text>
              </View>
              <TouchableOpacity style={styles.mapLinkBtn} onPress={openLiveMap} activeOpacity={0.8}>
                <Ionicons name="navigate" size={13} color={BrandColors.surface} />
                <Text style={styles.mapLinkText}>Open Map</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.routeVisualBox}>
              {/* Route Progress Track */}
              <View style={styles.routeTrackRow}>
                <View style={styles.routeNodeKitchen}>
                  <Ionicons name="storefront" size={16} color={BrandColors.surface} />
                </View>

                <View style={styles.routeLineTrack}>
                  <View
                    style={[
                      styles.routeLineFill,
                      { width: `${Math.round(stageMeta.riderProgress * 100)}%` },
                    ]}
                  />
                  <View
                    style={[
                      styles.routeRiderDot,
                      { left: `${Math.min(92, Math.max(4, Math.round(stageMeta.riderProgress * 100) - 6))}%` },
                    ]}
                  >
                    <MaterialCommunityIcons name="moped" size={15} color={BrandColors.surface} />
                  </View>
                </View>

                <View style={styles.routeNodeHome}>
                  <Ionicons name="home" size={16} color={BrandColors.surface} />
                </View>
              </View>

              <View style={styles.routeLabelsRow}>
                <Text style={styles.routeEndpoint} numberOfLines={1}>
                  {order.restaurant?.name || 'Restaurant'}
                </Text>
                <Text style={[styles.routeEndpoint, { textAlign: 'right' }]} numberOfLines={1}>
                  {order.delivery_address?.pincode || order.delivery_address?.city || 'You'}
                </Text>
              </View>

              {riderLocation ? (
                <View style={styles.trackingBox}>
                  <Animated.View style={[styles.pulse, { opacity: pulseAnim }]} />
                  <Text style={styles.trackingText}>
                    {distToCustomer !== null
                      ? `Rider is ${distToCustomer < 1 ? `${Math.round(distToCustomer * 1000)}m` : `${distToCustomer.toFixed(1)} km`} away`
                      : `Live GPS: ${riderLocation.lat.toFixed(4)}, ${riderLocation.lng.toFixed(4)}`}
                  </Text>
                </View>
              ) : (
                <Text style={styles.routeWaitHint}>
                  {order.delivery_partner
                    ? 'Waiting for next GPS ping from rider...'
                    : 'Rider GPS will stream live once assigned and picked up'}
                </Text>
              )}
            </View>
          </View>
        )}

        {/* DELIVERY OTP CARD */}
        {order.delivery_otp && !isTerminal && (
          <View style={styles.otpCard}>
            <View style={styles.otpHeader}>
              <Ionicons name="key" size={20} color={BrandColors.primary} />
              <Text style={styles.otpTitle}>Delivery OTP</Text>
            </View>
            <Text style={styles.otpSub}>
              Share this 4-digit verification code with your delivery partner upon arrival
              {order.payment_method === 'cod' && order.payment_status !== 'success'
                ? ` • Pay ₹${Number(order.total_amount || 0).toFixed(2)} on delivery`
                : order.payment_status === 'success'
                  ? ' • Paid online'
                  : ' • Payment pending / incomplete'}
            </Text>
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
                <Text style={styles.partnerName}>
                  {order.delivery_partner.name || 'Assigned Rider'}
                </Text>
                <Text style={styles.partnerPhone}>
                  {order.delivery_partner.phone || 'Tastifyy Fleet'}
                </Text>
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
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.sectionTitle}>Restaurant</Text>
              <Text style={styles.restName}>{order.restaurant?.name || 'Restaurant'}</Text>
              <Text style={styles.restAddress}>
                {[order.restaurant?.address_line, order.restaurant?.city, order.restaurant?.pincode]
                  .filter(Boolean)
                  .join(', ') || 'Local Kitchen'}
              </Text>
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
            <Text style={styles.restName}>{(order.delivery_address.label || 'Delivery').toUpperCase()}</Text>
            <Text style={styles.restAddress}>
              {[
                order.delivery_address.address_line,
                order.delivery_address.city,
                order.delivery_address.pincode,
              ]
                .filter(Boolean)
                .join(', ')}
            </Text>
          </View>
        )}

        {/* Cancel Order Action */}
        {['pending', 'restaurant_confirmed'].includes(order.status) && (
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
    paddingHorizontal: 18,
    paddingTop: 56,
    paddingBottom: 14,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: { alignItems: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '900', color: BrandColors.text },
  headerSub: { fontSize: 11, fontWeight: '700', color: BrandColors.textMuted, marginTop: 1 },
  refreshHeaderBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scroll: { padding: 16, paddingBottom: 48 },

  heroCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderTopWidth: 4,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondary,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 5,
  },
  livePulseDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: BrandColors.surface,
  },
  liveChipText: { color: BrandColors.surface, fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
  etaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    gap: 5,
  },
  etaText: { fontSize: 12, fontWeight: '800' },
  heroTitle: { fontSize: 20, fontWeight: '900', color: BrandColors.text, lineHeight: 26 },
  heroSubtitle: { fontSize: 13, color: BrandColors.textSecondary, marginTop: 4, lineHeight: 18 },
  progressTrack: {
    height: 7,
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 4,
    marginTop: 14,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 4 },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 14 },

  timelineContainer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 18, paddingHorizontal: 2 },
  timelineStep: { alignItems: 'center', flex: 1 },
  timelineDot: { width: 26, height: 26, borderRadius: 13, backgroundColor: BrandColors.backgroundMuted, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  timelineDotCompleted: { backgroundColor: BrandColors.secondary },
  timelineDotCurrent: { backgroundColor: BrandColors.primaryLight, borderWidth: 2, borderColor: BrandColors.primary },
  timelineLabel: { fontSize: 10, color: BrandColors.textMuted, fontWeight: '600' },
  timelineLabelCurrent: { color: BrandColors.primary, fontWeight: '800' },
  timelineLabelCompleted: { color: BrandColors.secondaryDark, fontWeight: '700' },

  routeCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  routeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  routeTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  routeTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  mapLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 12,
    gap: 5,
  },
  mapLinkText: { color: BrandColors.surface, fontSize: 11, fontWeight: '800' },
  routeVisualBox: {
    backgroundColor: BrandColors.background,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  routeTrackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  routeNodeKitchen: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeNodeHome: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: BrandColors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  routeLineTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.backgroundMuted,
    position: 'relative',
    justifyContent: 'center',
  },
  routeLineFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: BrandColors.primary,
  },
  routeRiderDot: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: BrandColors.text,
    borderWidth: 2,
    borderColor: BrandColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    top: -11,
  },
  routeLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    gap: 16,
  },
  routeEndpoint: { flex: 1, fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  routeWaitHint: { fontSize: 11, color: BrandColors.textMuted, marginTop: 10, textAlign: 'center', fontWeight: '600' },

  trackingBox: { flexDirection: 'row', alignItems: 'center', backgroundColor: BrandColors.secondaryLight, padding: 10, borderRadius: 10, marginTop: 12, borderWidth: 1, borderColor: BrandColors.secondary },
  pulse: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.secondary, marginRight: 8 },
  trackingText: { color: BrandColors.secondaryDark, fontSize: 12, fontWeight: '800' },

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
  restName: { fontSize: 17, fontWeight: '700', color: BrandColors.text, marginBottom: 4 },
  restAddress: { fontSize: 13, color: BrandColors.textSecondary, lineHeight: 18 },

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
  rateBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '800' },
});