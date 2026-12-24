import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Switch,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  TextInput,
  Linking,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import api from '../../api/axios';
import { socketService } from '../../api/socket';
import { useAuthStore } from '../../store/authStore';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import LocationModal from '../../components/LocationModal';
import {
  detectDeviceAddressViaGps,
  type DetectedAddress,
} from '../../store/locationStore';

const SAKOLI_CENTER = { lat: 21.0827, lng: 79.9839 };
const SERVICE_RADIUS_KM = 5;

function getDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export default function DeliveryHomeScreen() {
  const { user } = useAuthStore();
  const [isOnline, setIsOnline] = useState(false);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [otp, setOtp] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [completingDelivery, setCompletingDelivery] = useState(false);
  const [otpVerifiedInfo, setOtpVerifiedInfo] = useState<{
    orderId: string;
    otp: string;
    codRequired: boolean;
    totalAmount: number;
    paymentMethod: string;
  } | null>(null);
  const [gpsActive, setGpsActive] = useState(false);
  const [riderCoords, setRiderCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [riderLocationLabel, setRiderLocationLabel] = useState<string | null>(null);
  const [riderPincode, setRiderPincode] = useState<string | null>(null);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [isSyncingLocation, setIsSyncingLocation] = useState(false);

  const locationSubscriptionRef = useRef<Location.LocationSubscription | null>(null);
  const fallbackIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const pushRiderCoordinates = async (
    latitude: number,
    longitude: number,
    label?: string | null,
    pin?: string | null
  ) => {
    setRiderCoords({ lat: latitude, lng: longitude });
    setGpsActive(true);
    if (label) setRiderLocationLabel(label);
    if (pin !== undefined) setRiderPincode(pin);

    await api.post('/delivery/location/batch', {
      pings: [{ lat: latitude, lng: longitude, ts: Date.now() }],
    }).catch(() =>
      api.post('/delivery/location', {
        latitude,
        longitude,
      })
    );
  };

  const syncCurrentLocation = async () => {
    setIsSyncingLocation(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        const addr = result.address;
        const label = addr.shortName || addr.city;
        await pushRiderCoordinates(addr.latitude, addr.longitude, label, addr.pincode || null);

        const distKm = getDistanceKm(addr.latitude, addr.longitude, SAKOLI_CENTER.lat, SAKOLI_CENTER.lng);
        if (addr.pincode) {
          toast.success('Location Synced 📍', `${label} • ${addr.pincode}`);
        } else if (distKm <= SERVICE_RADIUS_KM) {
          toast.success('In Service Zone (Sakoli)', `${addr.latitude.toFixed(4)}, ${addr.longitude.toFixed(4)} • Ready`);
        } else {
          toast.success('GPS Synced 📍', `${label} (${addr.latitude.toFixed(4)}, ${addr.longitude.toFixed(4)})`);
        }
        return true;
      }

      toast.warning(
        'GPS Unavailable',
        result.error || 'Could not detect GPS. Tap Area / Pin to select your pincode.'
      );
      return false;
    } catch (err: any) {
      console.warn('GPS sync error:', err);
      toast.warning('GPS Sync Failed', 'Tap Area / Pin to set your service pincode manually.');
      return false;
    } finally {
      setIsSyncingLocation(false);
    }
  };

  const handleSelectModalLocation = async (addr: DetectedAddress) => {
    setIsSyncingLocation(true);
    try {
      const label = addr.shortName || addr.city;
      await pushRiderCoordinates(addr.latitude, addr.longitude, label, addr.pincode || null);
      toast.success(
        'Delivery Area Updated 📍',
        addr.pincode ? `${label} • ${addr.pincode}` : addr.displayName
      );
      await fetchOrders();
    } catch (err: any) {
      popup.error('Location Update Failed', err.response?.data?.error?.message || 'Unable to save selected location.');
    } finally {
      setIsSyncingLocation(false);
    }
  };

  const fetchDashboardStatus = async () => {
    try {
      const res = await api.get('/delivery/dashboard');
      if (res.data?.success) {
        setIsOnline(res.data.data.is_online);
        const savedLat = Number(res.data.data.current_latitude);
        const savedLng = Number(res.data.data.current_longitude);
        if (Number.isFinite(savedLat) && Number.isFinite(savedLng) && (savedLat !== 0 || savedLng !== 0)) {
          setRiderCoords(prev => prev ?? { lat: savedLat, lng: savedLng });
          setGpsActive(true);
        }
      }
    } catch (err) {
      console.error('Failed to fetch delivery dashboard status', err);
    }
  };

  const isOnlineRef = useRef(isOnline);
  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const fetchOrders = useCallback(async (onlineOverride?: boolean) => {
    try {
      // Check if we have an active assigned order first
      const activeRes = await api.get('/delivery/orders/active');
      if (activeRes.data?.data) {
        setActiveOrder(activeRes.data.data);
        setAvailableOrders([]);
      } else {
        setActiveOrder(null);
        // If no active order, fetch available ones
        if (onlineOverride ?? isOnlineRef.current) {
          const availRes = await api.get('/delivery/orders/available');
          setAvailableOrders(availRes.data?.data || []);
        } else {
          setAvailableOrders([]);
        }
      }
    } catch (err) {
      console.error('Failed to fetch delivery orders', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchDashboardStatus().then(() => {
        void fetchOrders();
        void syncCurrentLocation();
      });
    }, 0);
    return () => clearTimeout(timer);
    // Initial mount hydration only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Socket listener setup via socketService singleton
  const userId = user?.id;
  useEffect(() => {
    const socket = socketService.getSocket();
    if (socket && userId) {
      socket.emit('join', { role: 'delivery_partner', id: userId });

      const onDeliveryAssigned = () => {
        void fetchOrders();
      };

      socket.on('delivery:assigned', onDeliveryAssigned);

      return () => {
        socket.off('delivery:assigned', onDeliveryAssigned);
      };
    }
  }, [userId, fetchOrders]);

  // Refetch when online toggle changes
  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchOrders(isOnline);
    }, 0);
    return () => clearTimeout(timer);
  }, [isOnline, fetchOrders]);

  // Live Continuous Location Tracking & Broadcasting during 'out_for_delivery'
  useEffect(() => {
    if (locationSubscriptionRef.current) {
      locationSubscriptionRef.current.remove();
      locationSubscriptionRef.current = null;
    }
    if (fallbackIntervalRef.current) {
      clearInterval(fallbackIntervalRef.current);
      fallbackIntervalRef.current = null;
    }

    if (activeOrder && activeOrder.status === 'out_for_delivery') {
      let isMounted = true;

      const startTracking = async () => {
        let hasPermission = false;
        try {
          const { status } = await Location.requestForegroundPermissionsAsync();
          hasPermission = status === 'granted';
        } catch (e) {
          console.warn('Location permission check failed:', e);
        }

        if (isMounted) setGpsActive(true);

        const broadcastLocation = (lat: number, lng: number) => {
          const socket = socketService.getSocket();
          if (socket) {
            socket.emit('update_location', {
              customerId: activeOrder.customer_id,
              orderId: activeOrder.id,
              lat,
              lng,
            });
          }
        };

        if (hasPermission) {
          try {
            // Subscribe to continuous location updates
            const subscription = await Location.watchPositionAsync(
              {
                accuracy: Location.Accuracy.High,
                distanceInterval: 10, // Minimum 10 meters moved
                timeInterval: 3000,   // Or every 3 seconds
              },
              (loc) => {
                if (isMounted) {
                  broadcastLocation(loc.coords.latitude, loc.coords.longitude);
                }
              }
            );

            if (isMounted) {
              locationSubscriptionRef.current = subscription;
            } else {
              subscription.remove();
            }
          } catch (err) {
            console.warn('Continuous GPS watch failed, falling back to interval:', err);
            hasPermission = false;
          }
        }

        // Fallback simulation timer if permission denied or GPS failed
        if (!hasPermission) {
          let fallbackLat = 21.0827; // Sakoli base lat
          let fallbackLng = 79.9839; // Sakoli base lng
          const runFallback = () => {
            fallbackLat += 0.0001;
            fallbackLng += 0.0001;
            broadcastLocation(fallbackLat, fallbackLng);
          };
          runFallback();
          fallbackIntervalRef.current = setInterval(runFallback, 4000);
        }
      };

      void startTracking();

      return () => {
        isMounted = false;
        if (locationSubscriptionRef.current) {
          locationSubscriptionRef.current.remove();
          locationSubscriptionRef.current = null;
        }
        if (fallbackIntervalRef.current) {
          clearInterval(fallbackIntervalRef.current);
          fallbackIntervalRef.current = null;
        }
      };
    }
  }, [activeOrder]);

  const onRefresh = () => {
    setRefreshing(true);
    void fetchDashboardStatus().then(() => fetchOrders());
  };

  const toggleOnline = async () => {
    const newState = !isOnline;
    setIsOnline(newState);
    try {
      await api.patch('/delivery/status', { is_online: newState });
      if (newState) {
        toast.success('You are Online 🟢', 'Ready to receive nearby delivery dispatches');
        void syncCurrentLocation();
        void fetchOrders(true);
      } else {
        toast.info('You are Offline ⚪', 'No longer receiving order dispatches');
      }
    } catch {
      setIsOnline(!newState); // revert
      toast.error('Status Error', 'Failed to update online status');
    }
  };

  const handleAccept = async (orderId: string) => {
    try {
      await api.post(`/delivery/orders/${orderId}/accept`);
      toast.success('Order Accepted! 🛵', 'Head to the restaurant for food pickup!');
      fetchOrders();
    } catch (err: any) {
      popup.error('Accept Failed', err.response?.data?.error?.message || 'Failed to accept order.');
      fetchOrders();
    }
  };

  const handleVerifyOtp = async () => {
    if (!activeOrder || otp.length !== 4) return;
    setVerifyingOtp(true);
    try {
      const res = await api.post(`/delivery/orders/${activeOrder.id}/verify-otp`, { otp });
      const info = res.data?.data;
      setOtpVerifiedInfo({
        orderId: activeOrder.id,
        otp,
        codRequired: Boolean(info?.cod_payment_required),
        totalAmount: Number(info?.total_amount ?? activeOrder.total_amount ?? 0),
        paymentMethod: info?.payment_method || activeOrder.payment_method || 'cod',
      });
      toast.success(
        'OTP Verified ✓',
        info?.cod_payment_required
          ? `Collect ₹${Number(info?.total_amount || 0).toFixed(2)} and complete delivery`
          : 'Online payment confirmed — tap Complete Delivery'
      );
    } catch (err: any) {
      popup.error('Invalid OTP', err.response?.data?.error?.message || 'OTP does not match customer order');
    } finally {
      setVerifyingOtp(false);
    }
  };

  const updateOrderStatus = async (orderId: string, status: string, deliveryOtp?: string) => {
    if (status === 'delivered') setCompletingDelivery(true);
    try {
      await api.patch(`/delivery/orders/${orderId}/status`, {
        status,
        ...(deliveryOtp ? { otp: deliveryOtp, payment_collected: true } : {}),
      });
      setOtp('');
      setOtpVerifiedInfo(null);
      if (status === 'delivered') {
        popup.success('Delivery Completed! 🎉', 'Payment settled & earnings credited to your wallet.');
      } else if (status === 'picked_up') {
        toast.success('Food Picked Up! 🍔', 'Navigate to customer delivery location.');
      } else {
        toast.info('Status Updated', `Order status is now ${status}`);
      }
      fetchOrders();
    } catch (err: any) {
      popup.error('Status Update Failed', err.response?.data?.error?.message || 'Failed to update order status');
    } finally {
      if (status === 'delivered') setCompletingDelivery(false);
    }
  };

  const handleCall = (phoneNumber?: string) => {
    if (!phoneNumber) {
      toast.warning('Phone Unavailable', 'Phone number not provided');
      return;
    }
    Linking.openURL(`tel:${phoneNumber}`);
  };

  const handleNavigateRoute = (target: {
    google_map_url?: string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
    address_line?: string | null;
    city?: string | null;
    pincode?: string | null;
  }) => {
    const rawUrl = String(target?.google_map_url || '').trim();
    if (/^https?:\/\//i.test(rawUrl)) {
      void Linking.openURL(rawUrl);
      return;
    }
    const lat = Number(target?.latitude);
    const lng = Number(target?.longitude);
    const destination =
      Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)
        ? `${lat},${lng}`
        : [target?.address_line, target?.city, target?.pincode].filter(Boolean).join(', ');
    if (!destination) {
      toast.warning('Location Unavailable', 'No coordinates or address available for navigation.');
      return;
    }
    const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
    void Linking.openURL(navUrl);
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
        <Text style={styles.loadingText}>Connecting to delivery console...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Header with Online Status */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Delivery Console</Text>
          <View style={styles.statusIndicatorRow}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isOnline ? BrandColors.secondary : BrandColors.danger },
              ]}
            />
            <Text style={styles.subtitle}>
              {isOnline ? 'Online • Ready for orders' : 'Offline • Not receiving orders'}
            </Text>
          </View>
        </View>

        <View style={styles.switchContainer}>
          <Switch
            value={isOnline}
            onValueChange={toggleOnline}
            trackColor={{ false: BrandColors.border, true: BrandColors.secondaryLight }}
            thumbColor={isOnline ? BrandColors.secondary : BrandColors.textMuted}
          />
        </View>
      </View>

      {/* Rider Location Bar */}
      {(() => {
        const distKm = riderCoords
          ? getDistanceKm(riderCoords.lat, riderCoords.lng, SAKOLI_CENTER.lat, SAKOLI_CENTER.lng)
          : 0;
        const inSakoliZone = riderCoords ? distKm <= SERVICE_RADIUS_KM : false;
        const locationSummary = riderCoords
          ? riderLocationLabel || riderPincode
            ? `${riderLocationLabel || 'Pinned'}${riderPincode ? ` • ${riderPincode}` : ''} (${riderCoords.lat.toFixed(4)}, ${riderCoords.lng.toFixed(4)})`
            : inSakoliZone
              ? `In Service Zone • ${riderCoords.lat.toFixed(4)}, ${riderCoords.lng.toFixed(4)} (Sakoli)`
              : `GPS Active • ${riderCoords.lat.toFixed(4)}, ${riderCoords.lng.toFixed(4)}`
          : isSyncingLocation
            ? 'Acquiring GPS location...'
            : 'Tap GPS or Area / Pin to set service zone';
        return (
          <View style={styles.locationBar}>
            <View style={styles.locationInfo}>
              <Ionicons
                name={gpsActive ? 'navigate-circle' : 'navigate-circle-outline'}
                size={18}
                color={gpsActive ? BrandColors.secondary : BrandColors.textMuted}
              />
              <Text style={styles.locationText} numberOfLines={1}>
                {locationSummary}
              </Text>
            </View>
            <View style={styles.locationActionsRow}>
              <TouchableOpacity
                style={styles.pickerLocBtn}
                onPress={() => setLocationModalVisible(true)}
                disabled={isSyncingLocation}
              >
                <Ionicons name="location-outline" size={14} color={BrandColors.primaryDark} />
                <Text style={styles.pickerLocBtnText}>Area / Pin</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.refreshLocBtn}
                onPress={syncCurrentLocation}
                disabled={isSyncingLocation}
              >
                {isSyncingLocation ? (
                  <ActivityIndicator size="small" color={BrandColors.primary} />
                ) : (
                  <Ionicons name="refresh" size={16} color={BrandColors.primary} />
                )}
              </TouchableOpacity>
            </View>
          </View>
        );
      })()}

      {/* ACTIVE ORDER VIEW */}
      {activeOrder ? (
        <FlatList
          data={[activeOrder]}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.activeScroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />}
          renderItem={() => (
            <View style={styles.activeCard}>
              {/* Badge & Order Number */}
              <View style={styles.activeTopRow}>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>ACTIVE TRIP</Text>
                </View>
                {gpsActive && activeOrder.status === 'out_for_delivery' && (
                  <View style={styles.gpsLivePill}>
                    <Ionicons name="radio" size={12} color={BrandColors.surface} style={{ marginRight: 4 }} />
                    <Text style={styles.gpsLiveText}>GPS Broadcasting</Text>
                  </View>
                )}
              </View>

              {/* Status Header */}
              <View style={styles.statusBanner}>
                <Text style={styles.statusLabel}>CURRENT STATUS</Text>
                <Text style={styles.statusCurrent}>
                  {activeOrder.status.replace(/_/g, ' ').toUpperCase()}
                </Text>
              </View>

              {/* Step 1: Restaurant Pickup */}
              <View style={styles.destinationCard}>
                <View style={styles.stepHeader}>
                  <View style={[styles.stepIconBox, { backgroundColor: BrandColors.backgroundMuted }]}>
                    <Ionicons name="restaurant" size={18} color={BrandColors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>PICKUP RESTAURANT</Text>
                    <Text style={styles.nameText}>{activeOrder.restaurant?.name || 'Restaurant'}</Text>
                  </View>
                  {activeOrder.restaurant?.phone && (
                    <TouchableOpacity
                      style={styles.callIconBtn}
                      onPress={() => handleCall(activeOrder.restaurant.phone)}
                    >
                      <Ionicons name="call" size={18} color={BrandColors.secondary} />
                    </TouchableOpacity>
                  )}
                </View>
                <Text style={styles.addressDetail}>
                  {activeOrder.restaurant?.address_line || ''}, {activeOrder.restaurant?.city || ''}
                </Text>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}
                  onPress={() => handleNavigateRoute(activeOrder.restaurant)}
                >
                  <Ionicons name="navigate-circle-outline" size={18} color={BrandColors.primary} />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: BrandColors.primary }}>
                    Navigate to Pickup (Google Maps)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Step 2: Customer Dropoff */}
              <View style={styles.destinationCard}>
                <View style={styles.stepHeader}>
                  <View style={[styles.stepIconBox, { backgroundColor: '#EFF6FF' }]}>
                    <Ionicons name="person" size={18} color="#2563EB" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.stepTitle}>DELIVERY DROP-OFF</Text>
                    <Text style={styles.nameText}>{activeOrder.customer?.name || 'Customer'}</Text>
                  </View>
                  {activeOrder.customer?.phone && (
                    <TouchableOpacity
                      style={styles.callIconBtn}
                      onPress={() => handleCall(activeOrder.customer.phone)}
                    >
                      <Ionicons name="call" size={18} color={BrandColors.secondary} />
                    </TouchableOpacity>
                  )}
                </View>
                <Text style={styles.addressDetail}>
                  {activeOrder.delivery_address?.address_line || ''}, {activeOrder.delivery_address?.city || ''}
                </Text>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 }}
                  onPress={() => handleNavigateRoute(activeOrder.delivery_address)}
                >
                  <Ionicons name="navigate-circle-outline" size={18} color="#2563EB" />
                  <Text style={{ fontSize: 13, fontWeight: '700', color: '#2563EB' }}>
                    Navigate to Customer (Google Maps)
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Payment Summary */}
              {(() => {
                const isCod = activeOrder.payment_method === 'cod' && activeOrder.payment_status !== 'success';
                const amt = Number(activeOrder.total_amount || 0).toFixed(2);
                return (
                  <View style={[styles.paymentSummaryBox, isCod ? styles.paymentSummaryCod : styles.paymentSummaryPaid]}>
                    <Ionicons
                      name={isCod ? 'cash-outline' : 'checkmark-circle'}
                      size={20}
                      color={isCod ? '#B45309' : BrandColors.secondaryDark}
                    />
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={[styles.paymentSummaryTitle, isCod ? { color: '#92400E' } : { color: BrandColors.secondaryDark }]}>
                        {isCod ? `Cash on Delivery • Collect ₹${amt}` : `Paid Online • ₹${amt}`}
                      </Text>
                      <Text style={styles.paymentSummarySub}>
                        {isCod
                          ? 'Verify customer OTP first, then collect payment'
                          : 'No cash collection needed after OTP verification'}
                      </Text>
                    </View>
                  </View>
                );
              })()}

              {/* Items summary */}
              {activeOrder.items && activeOrder.items.length > 0 && (
                <View style={styles.orderSummaryBox}>
                  <Text style={styles.summaryLabel}>
                    Order Items ({activeOrder.items.length}):
                  </Text>
                  {activeOrder.items.map((item: any, idx: number) => (
                    <Text key={idx} style={styles.itemSummaryText}>
                      • {item.quantity}x {item.menu_item?.name || item.name || 'Item'}
                    </Text>
                  ))}
                </View>
              )}

              {/* DYNAMIC ACTION BUTTONS */}
              {(activeOrder.status === 'ready' || activeOrder.status === 'rider_assigned' || activeOrder.status === 'ready_for_pickup') && (
                <TouchableOpacity
                  style={styles.actionBtn}
                  onPress={() => updateOrderStatus(activeOrder.id, 'picked_up')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="checkmark-done" size={20} color={BrandColors.surface} style={{ marginRight: 8 }} />
                  <Text style={styles.actionBtnText}>Confirm Pickup from Store</Text>
                </TouchableOpacity>
              )}

              {activeOrder.status === 'picked_up' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: BrandColors.primary }]}
                  onPress={() => updateOrderStatus(activeOrder.id, 'out_for_delivery')}
                  activeOpacity={0.85}
                >
                  <Ionicons name="navigate" size={20} color={BrandColors.surface} style={{ marginRight: 8 }} />
                  <Text style={styles.actionBtnText}>Start Trip to Customer</Text>
                </TouchableOpacity>
              )}

              {activeOrder.status === 'out_for_delivery' && (
                otpVerifiedInfo && otpVerifiedInfo.orderId === activeOrder.id ? (
                  <View style={styles.otpSection}>
                    <View style={styles.otpVerifiedHeader}>
                      <View style={styles.otpVerifiedBadge}>
                        <Ionicons name="shield-checkmark" size={16} color={BrandColors.secondaryDark} />
                        <Text style={styles.otpVerifiedBadgeText}>OTP {otpVerifiedInfo.otp} Verified</Text>
                      </View>
                      <TouchableOpacity onPress={() => setOtpVerifiedInfo(null)}>
                        <Text style={styles.changeOtpLink}>Edit OTP</Text>
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.otpTitle}>
                      {otpVerifiedInfo.codRequired
                        ? `Collect ₹${otpVerifiedInfo.totalAmount.toFixed(2)} Payment`
                        : 'Online Payment Confirmed ✓'}
                    </Text>
                    <Text style={styles.otpSubtitle}>
                      {otpVerifiedInfo.codRequired
                        ? 'Collect cash or UPI from customer, then tap below to finish delivery'
                        : `Order total ₹${otpVerifiedInfo.totalAmount.toFixed(2)} is already paid online`}
                    </Text>

                    <TouchableOpacity
                      style={[styles.actionBtn, completingDelivery && styles.actionBtnDisabled]}
                      disabled={completingDelivery}
                      onPress={() => {
                        const verifiedOtp = otpVerifiedInfo?.otp;
                        if (verifiedOtp) updateOrderStatus(activeOrder.id, 'delivered', verifiedOtp);
                      }}
                      activeOpacity={0.85}
                    >
                      {completingDelivery ? (
                        <ActivityIndicator color={BrandColors.surface} />
                      ) : (
                        <>
                          <Ionicons name="checkmark-circle" size={20} color={BrandColors.surface} style={{ marginRight: 8 }} />
                          <Text style={styles.actionBtnText}>
                            {otpVerifiedInfo.codRequired
                              ? `Confirm ₹${otpVerifiedInfo.totalAmount.toFixed(2)} Paid & Deliver`
                              : 'Complete Delivery'}
                          </Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={styles.otpSection}>
                    <Text style={styles.otpTitle}>Step 1: Verify Customer Delivery OTP</Text>
                    <Text style={styles.otpSubtitle}>
                      Ask customer for their 4-digit OTP to proceed to payment
                    </Text>
                    <TextInput
                      style={styles.otpInput}
                      value={otp}
                      onChangeText={(val) => setOtp(val.replace(/\D/g, '').slice(0, 4))}
                      keyboardType="number-pad"
                      maxLength={4}
                      placeholder="••••"
                      placeholderTextColor={BrandColors.textMuted}
                    />
                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        { backgroundColor: BrandColors.primary },
                        (otp.length !== 4 || verifyingOtp) && styles.actionBtnDisabled,
                      ]}
                      disabled={otp.length !== 4 || verifyingOtp}
                      onPress={handleVerifyOtp}
                      activeOpacity={0.85}
                    >
                      {verifyingOtp ? (
                        <ActivityIndicator color={BrandColors.surface} />
                      ) : (
                        <>
                          <Ionicons name="key" size={20} color={BrandColors.surface} style={{ marginRight: 8 }} />
                          <Text style={styles.actionBtnText}>Verify OTP & Proceed to Payment</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                )
              )}

              {(activeOrder.status === 'restaurant_confirmed' || activeOrder.status === 'preparing') && (
                <View style={styles.waitBlock}>
                  <ActivityIndicator color={BrandColors.primary} size="small" />
                  <Text style={styles.waitText}>
                    Restaurant is preparing food. Please wait...
                  </Text>
                </View>
              )}
            </View>
          )}
        />
      ) : (
        /* AVAILABLE ORDERS (POOL) VIEW */
        <FlatList
          data={availableOrders}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="bicycle-outline" size={48} color={BrandColors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>
                {isOnline ? 'No Orders Available' : 'You Are Offline'}
              </Text>
              <Text style={styles.emptyText}>
                {isOnline
                  ? "We'll notify you automatically when a new delivery request is available near you."
                  : 'Toggle your status to Online in the top bar to start receiving delivery requests.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.orderPoolCard}>
              <View style={styles.poolCardHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.poolRestaurantName}>{item.restaurant?.name || 'Restaurant'}</Text>
                  <Text style={styles.poolAreaText}>{item.restaurant?.city || 'Nearby'}</Text>
                </View>
                <View style={styles.feeBadge}>
                  <Text style={styles.feeText}>₹{Number(item.estimated_earnings || item.delivery_fee || 20).toFixed(0)} Fee</Text>
                </View>
              </View>

              <View style={styles.poolLocations}>
                <View style={styles.locRow}>
                  <Ionicons name="radio-button-on" size={14} color={BrandColors.primary} />
                  <Text style={styles.locText} numberOfLines={1}>
                    Pickup: {item.restaurant?.address_line || item.restaurant?.city || 'Store'}
                  </Text>
                </View>
                <View style={styles.locRow}>
                  <Ionicons name="location" size={14} color={BrandColors.secondary} />
                  <Text style={styles.locText} numberOfLines={1}>
                    Drop: {item.delivery_address?.address_line || [item.delivery_address?.city, item.delivery_address?.pincode].filter(Boolean).join(' - ') || 'Customer area'}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.acceptBtn}
                onPress={() => handleAccept(item.id)}
                activeOpacity={0.85}
              >
                <Ionicons name="flash" size={16} color={BrandColors.surface} style={{ marginRight: 6 }} />
                <Text style={styles.acceptBtnText}>Accept Delivery</Text>
              </TouchableOpacity>
            </View>
          )}
        />
      )}

      <LocationModal
        isOpen={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
        title="Delivery Service Area"
        subtitle="Use GPS or enter your 6-digit pincode"
        currentAddress={
          riderLocationLabel ||
          (riderCoords ? `${riderCoords.lat.toFixed(4)}, ${riderCoords.lng.toFixed(4)}` : null)
        }
        currentPincode={riderPincode}
        onSelectLocation={handleSelectModalLocation}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    color: BrandColors.textSecondary,
    fontWeight: '600',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  statusIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  subtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    fontWeight: '600',
  },
  switchContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeScroll: {
    padding: 16,
    paddingBottom: 40,
  },
  activeCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 24,
    padding: 20,
    borderWidth: 2,
    borderColor: BrandColors.secondary,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  activeTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  badge: {
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 8,
  },
  badgeText: {
    color: BrandColors.secondary,
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  gpsLivePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  gpsLiveText: {
    color: BrandColors.surface,
    fontSize: 11,
    fontWeight: '700',
  },
  statusBanner: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  statusLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textMuted,
    letterSpacing: 0.5,
  },
  statusCurrent: {
    fontSize: 18,
    fontWeight: '900',
    color: BrandColors.primary,
    marginTop: 2,
  },
  destinationCard: {
    backgroundColor: BrandColors.background,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  stepIconBox: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  stepTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: BrandColors.textMuted,
    letterSpacing: 0.5,
  },
  nameText: {
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
  },
  addressDetail: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    marginLeft: 42,
    lineHeight: 18,
  },
  callIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.secondaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderSummaryBox: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginBottom: 4,
  },
  itemSummaryText: {
    fontSize: 13,
    color: BrandColors.text,
    fontWeight: '600',
    marginVertical: 2,
  },
  actionBtn: {
    backgroundColor: BrandColors.secondary,
    borderRadius: 16,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    shadowColor: BrandColors.secondary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 3,
  },
  actionBtnDisabled: {
    opacity: 0.5,
  },
  actionBtnText: {
    color: BrandColors.surface,
    fontSize: 16,
    fontWeight: '800',
  },
  otpSection: {
    marginTop: 8,
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 16,
    padding: 16,
  },
  otpTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
    textAlign: 'center',
  },
  otpSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 12,
  },
  otpInput: {
    backgroundColor: BrandColors.surface,
    borderWidth: 1.5,
    borderColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 12,
    fontSize: 24,
    letterSpacing: 12,
    textAlign: 'center',
    color: BrandColors.text,
    fontWeight: '900',
    marginBottom: 14,
  },
  paymentSummaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
  },
  paymentSummaryCod: {
    backgroundColor: '#FFFBEB',
    borderColor: '#FCD34D',
  },
  paymentSummaryPaid: {
    backgroundColor: BrandColors.secondaryLight,
    borderColor: BrandColors.secondary,
  },
  paymentSummaryTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  paymentSummarySub: {
    fontSize: 11,
    color: BrandColors.textSecondary,
    marginTop: 2,
  },
  otpVerifiedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  otpVerifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    gap: 5,
  },
  otpVerifiedBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.secondaryDark,
  },
  changeOtpLink: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.primary,
  },
  waitBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    padding: 16,
    borderRadius: 14,
    marginTop: 8,
  },
  waitText: {
    color: BrandColors.primary,
    fontWeight: '700',
    marginLeft: 10,
    fontSize: 13,
  },
  list: {
    padding: 16,
    paddingBottom: 40,
  },
  empty: {
    padding: 40,
    alignItems: 'center',
    marginTop: 30,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 280,
  },
  orderPoolCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  poolCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  poolRestaurantName: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  poolAreaText: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  feeBadge: {
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 10,
  },
  feeText: {
    fontSize: 14,
    fontWeight: '900',
    color: BrandColors.secondary,
  },
  poolLocations: {
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  locRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locText: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    marginLeft: 8,
    flex: 1,
  },
  acceptBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acceptBtnText: {
    color: BrandColors.surface,
    fontSize: 15,
    fontWeight: '800',
  },
  locationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  locationInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  locationText: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    fontWeight: '600',
    marginLeft: 8,
  },
  locationActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickerLocBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: BrandColors.primaryLight,
    borderWidth: 1,
    borderColor: BrandColors.primary,
  },
  pickerLocBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },
  refreshLocBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: BrandColors.background,
  },
});
