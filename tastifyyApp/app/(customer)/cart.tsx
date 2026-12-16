import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, TextInput, StatusBar, Image, NativeModules } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import api from '../../api/axios';
import { useCartStore } from '../../store/cartStore';
import { useAuthStore } from '../../store/authStore';
import { useLocationStore, SAKOLI_COORDS, findMatchingAddress } from '../../store/locationStore';
import LocationModal from '../../components/LocationModal';
import { useActiveOrderStore } from '../../store/activeOrderStore';
import { useNotificationStore } from '../../store/notificationStore';
import { RAZORPAY_KEY_ID } from '../../constants/config';
import { BrandColors } from '../../constants/theme';
import { toast, popup } from '../../store/popupStore';

function getRazorpayCheckout() {
  try {
    // Check native binary registration first to avoid crashes/false opens in Expo Go
    if (!NativeModules || !NativeModules.RNRazorpayCheckout) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const rz = require('react-native-razorpay');
    const mod = rz?.default || rz;
    return typeof mod?.open === 'function' ? mod : null;
  } catch (e) {
    return null;
  }
}

export default function CartScreen() {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'card'>('cod');
  const [launchSettings, setLaunchSettings] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);

  const cartItems = useCartStore(state => state.items);
  const restaurantId = useCartStore(state => state.restaurantId);
  const updateQuantity = useCartStore(state => state.updateQuantity);
  const clearCart = useCartStore(state => state.clearCart);

  const itemTotal = useCartStore(state => state.getTotal());
  const deliveryFee = launchSettings?.freeDeliveryEnabled === false ? 20 : 0;
  const platformFee = 5;
  const taxAmount = itemTotal * 0.02;
  const [couponCode, setCouponCode] = useState('');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [appliedCouponCode, setAppliedCouponCode] = useState<string | null>(null);

  const finalTotal = itemTotal + deliveryFee + platformFee + taxAmount - discountAmount;

  const handleApplyCoupon = async () => {
    if (!couponCode || !restaurantId) return;
    setApplyingCoupon(true);
    setCouponError('');
    try {
      const res = await api.post('/orders/validate-coupon', {
        code: couponCode,
        restaurant_id: restaurantId,
        item_subtotal: itemTotal,
      });
      if (res.data.success) {
        setDiscountAmount(res.data.data.discount_amount);
        setAppliedCouponCode(res.data.data.code);
        toast.success(
          'Coupon Applied! 🎉',
          `You saved ₹${res.data.data.discount_amount.toFixed(2)} with ${res.data.data.code}`
        );
      }
    } catch (err: any) {
      const msg = err.response?.data?.error?.message || 'Invalid coupon code';
      setCouponError(msg);
      setDiscountAmount(0);
      setAppliedCouponCode(null);
      toast.error('Coupon Error', msg);
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleRemoveCoupon = () => {
    setCouponCode('');
    setAppliedCouponCode(null);
    setDiscountAmount(0);
    setCouponError('');
    toast.info('Coupon Removed', 'Standard pricing restored');
  };

  const lastSyncedSigRef = useRef<string | null>(null);
  const suppressNextAutoSyncRef = useRef(false);
  const isSyncingAddressRef = useRef(false);
  const userId = user?.id;
  const userRole = user?.role;

  const {
    coords,
    fullAddress,
    shortName,
    city,
    pincode,
    selectedZone,
    isLocating,
    detectLiveLocation,
    setDetectedAddress,
  } = useLocationStore();

  const locationSignature = [
    pincode || '',
    city || '',
    shortName || '',
    fullAddress || '',
    selectedZone?.id || '',
    coords ? `${coords.latitude.toFixed(4)},${coords.longitude.toFixed(4)}` : '',
  ].join('|');

  const createAddressFromLocation = useCallback(async (locOverride?: ReturnType<typeof useLocationStore.getState>): Promise<string | null> => {
    const loc = locOverride || useLocationStore.getState();
    if (!loc.coords && !loc.pincode && !loc.fullAddress && !loc.selectedZone) return null;
    try {
      const payload = {
        label: 'home',
        address_line: loc.fullAddress || loc.shortName || loc.selectedZone?.name || 'Current GPS Location',
        city: loc.city || 'Sakoli',
        state: loc.stateName || 'Maharashtra',
        pincode: loc.pincode || '441802',
        latitude: loc.coords?.latitude || 0,
        longitude: loc.coords?.longitude || 0,
        is_default: true,
      };
      const res = await api.post('/customer/addresses', payload);
      const created = res.data?.data;
      if (created?.id) {
        setAddresses((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
        setSelectedAddressId(created.id);
        return created.id;
      }
    } catch {
      // Fall back to existing default selection on error
    }
    return null;
  }, []);

  const syncCartDeliveryAddress = useCallback(async (forceCreate = false) => {
    if (!userId || userRole !== 'customer' || isSyncingAddressRef.current) return;
    isSyncingAddressRef.current = true;
    try {
      const res = await api.get('/customer/addresses');
      const data: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
      setAddresses(data);

      const loc = useLocationStore.getState();
      const sig = [
        loc.pincode || '',
        loc.city || '',
        loc.shortName || '',
        loc.fullAddress || '',
        loc.selectedZone?.id || '',
        loc.coords ? `${loc.coords.latitude.toFixed(4)},${loc.coords.longitude.toFixed(4)}` : '',
      ].join('|');
      const hasLocationSelection = Boolean(loc.coords || loc.pincode || loc.fullAddress || loc.selectedZone);

      if (suppressNextAutoSyncRef.current) {
        suppressNextAutoSyncRef.current = false;
        lastSyncedSigRef.current = sig;
        if (!selectedAddressId && data.length > 0) {
          const def = data.find((a) => a.is_default) || data[0];
          setSelectedAddressId(def.id);
        }
        return;
      }

      const matched = hasLocationSelection
        ? findMatchingAddress(data, {
            pincode: loc.pincode,
            addressLine: loc.fullAddress,
            shortName: loc.shortName,
            coords: loc.coords,
          })
        : null;

      if (matched) {
        setSelectedAddressId(matched.id);
        lastSyncedSigRef.current = sig;
        if (!matched.is_default) {
          api.patch(`/customer/addresses/${matched.id}/default`).catch(() => {});
        }
        return;
      }

      if (hasLocationSelection && (forceCreate || data.length === 0 || lastSyncedSigRef.current !== sig)) {
        const createdId = await createAddressFromLocation(loc);
        if (createdId) {
          lastSyncedSigRef.current = sig;
          return;
        }
      }

      const defaultAddr = data.find((a) => a.is_default) || data[0];
      if (defaultAddr) {
        setSelectedAddressId(defaultAddr.id);
        lastSyncedSigRef.current = sig;
      }
    } catch (err: any) {
      if (err?.response?.status !== 401 && err?.response?.status !== 403 && err?.response?.status !== 429) {
        console.warn('Failed to sync delivery addresses', err);
      }
    } finally {
      isSyncingAddressRef.current = false;
    }
  }, [userId, userRole, createAddressFromLocation, selectedAddressId]);

  useFocusEffect(
    useCallback(() => {
      // Always clear stale payment loading state and re-sync active delivery location on focus
      setLoading(false);
      if (userId && userRole === 'customer') {
        void syncCartDeliveryAddress();
      }
    }, [userId, userRole, syncCartDeliveryAddress])
  );

  const finalizeOrderAndOpenTracker = (orderData: any, title: string, message: string) => {
    setLoading(false);
    clearCart();
    setCouponCode('');
    setAppliedCouponCode(null);
    setDiscountAmount(0);
    setCouponError('');

    if (orderData?.id) {
      useActiveOrderStore.getState().setActiveOrder(
        {
          id: orderData.id,
          status: orderData.status || 'pending',
          created_at: orderData.created_at || new Date().toISOString(),
          total_amount: Number(orderData.total_amount ?? finalTotal),
          restaurant: orderData.restaurant,
        },
        true
      );
    } else {
      useActiveOrderStore.getState().fetchActiveOrder();
    }
    useNotificationStore.getState().fetchNotifications();

    toast.success(title, message);
    if (orderData?.id) {
      router.replace(`/(customer)/order/${orderData.id}` as any);
    } else {
      router.replace('/(customer)/orders');
    }
  };

  useEffect(() => {
    api.get('/orders/checkout-config')
      .then(res => setLaunchSettings(res.data.data))
      .catch(() => undefined);

    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      if (userId && userRole === 'customer') {
        void syncCartDeliveryAddress();
      } else {
        lastSyncedSigRef.current = null;
        setAddresses([]);
        setSelectedAddressId(null);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userId, userRole, locationSignature, syncCartDeliveryAddress]);

  const handleCheckout = async () => {
    if (cartItems.length === 0) return;

    if (!user) {
      popup.confirm({
        title: 'Sign In Required',
        message: 'Please sign in or create an account to proceed with checkout.',
        confirmText: 'Sign In',
        cancelText: 'Cancel',
        type: 'brand',
        onConfirm: () => router.push('/(auth)/login'),
      });
      return;
    }

    if (paymentMethod !== 'cod') {
      const razorpayAvailable = getRazorpayCheckout();
      if (!razorpayAvailable) {
        popup.confirm({
          title: 'Online Payment Requires APK Build',
          message: 'Native Razorpay checkout is not supported inside Expo Go. Switch to Cash on Delivery to place your order immediately?',
          confirmText: 'Use Cash on Delivery',
          cancelText: 'Cancel',
          type: 'warning',
          onConfirm: () => {
            setPaymentMethod('cod');
            toast.info('Payment Method Updated', 'Selected Cash on Delivery');
          },
        });
        return;
      }
    }

    setLoading(true);
    let activeAddressId = selectedAddressId;

    if (!activeAddressId && (coords || pincode || fullAddress || selectedZone)) {
      activeAddressId = await createAddressFromLocation();
    }

    if (!activeAddressId) {
      setLoading(false);
      popup.confirm({
        title: 'Address Required',
        message: 'Unable to detect your live GPS address. Please enable GPS or add a delivery address.',
        confirmText: 'Add Address',
        cancelText: 'Cancel',
        type: 'brand',
        onConfirm: () => router.push('/(customer)/profile'),
      });
      return;
    }

    try {
      const idempotencyKey = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const flattenCustomizations = (customizations: unknown): string[] | undefined => {
        if (!customizations) return undefined;
        const rawIds = Array.isArray(customizations)
          ? customizations
          : typeof customizations === 'object'
          ? Object.values(customizations as Record<string, unknown>).flat()
          : [];
        const normalized = Array.from(
          new Set(
            rawIds
              .map((entry: any) => (typeof entry === 'string' ? entry : entry?.option_id))
              .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0)
          )
        );
        return normalized.length > 0 ? normalized : undefined;
      };

      const normalizedItems = cartItems.map((i) => ({
        menu_item_id: i.menu_item_id,
        quantity: i.quantity,
        name: i.name,
        price: i.price,
        customizations: flattenCustomizations(i.customizations),
      }));

      let quoteId: string | undefined;
      let quoteSignature: string | undefined;
      try {
        const quoteRes = await api.post('/cart/price', {
          restaurant_id: restaurantId,
          items: normalizedItems,
          address_id: activeAddressId,
          coupon_code: appliedCouponCode || undefined,
        });
        if (quoteRes.data?.success && quoteRes.data.data?.quote_id) {
          quoteId = quoteRes.data.data.quote_id;
          quoteSignature = quoteRes.data.data.quote_signature;
        }
      } catch {
        // Fallback to server-side order pricing if quote endpoint is unreachable
      }

      const res = await api.post(
        '/orders',
        {
          restaurant_id: restaurantId,
          items: normalizedItems,
          payment_method: paymentMethod,
          idempotency_key: idempotencyKey,
          quote_id: quoteId,
          quote_signature: quoteSignature,
          delivery_address_id: activeAddressId,
          confirm_address: true,
          coupon_code: appliedCouponCode,
        },
        {
          headers: { 'Idempotency-Key': idempotencyKey },
        }
      );

      if (res.data.success) {
        const orderData = res.data.data;
        if (paymentMethod === 'cod') {
          finalizeOrderAndOpenTracker(
            orderData,
            'Order Placed! 🎉',
            'Your Cash on Delivery order is placed. Opening live tracker...'
          );
          return;
        } else if (orderData.razorpay_order_id) {
          const markUnpaidOrderFailed = async (reason: string) => {
            try {
              if (orderData?.id) {
                await api.post(`/orders/${orderData.id}/payment-failed`, { reason });
              }
            } catch {
              // Order stays pending-unpaid and times out server-side if network drops
            }
            void useActiveOrderStore.getState().fetchActiveOrder();
          };

          const razorpayKey = orderData.razorpay_key_id || launchSettings?.razorpayKeyId || RAZORPAY_KEY_ID;
          if (!razorpayKey || razorpayKey.includes('rzp_test_mock')) {
            await markUnpaidOrderFailed('Razorpay gateway key missing on client');
            popup.alert(
              'Online Payment Unavailable',
              'Razorpay checkout is not configured for live payments yet. Please select Cash on Delivery.',
              'warning'
            );
            setLoading(false);
            return;
          }
          const options = {
            description: 'Tastifyy Food Order',
            currency: 'INR',
            key: razorpayKey,
            amount: Math.round(Number(orderData.total_amount) * 100),
            name: 'Tastifyy',
            order_id: orderData.razorpay_order_id,
            prefill: {
              email: user.email || '',
              contact: user.phone || '',
              name: user.name || '',
            },
            theme: { color: BrandColors.primary }
          };

          const razorpay = getRazorpayCheckout();
          if (!razorpay) {
            await markUnpaidOrderFailed('Native Razorpay module unavailable');
            popup.alert(
              'Online Payment Requires APK Build',
              'Native Razorpay checkout is not available inside Expo Go. Please select Cash on Delivery.',
              'warning'
            );
            setLoading(false);
            return;
          }

          razorpay.open(options).then(async (data: any) => {
            if (
              !data?.razorpay_payment_id ||
              !data?.razorpay_order_id ||
              !data?.razorpay_signature ||
              data.razorpay_order_id !== orderData.razorpay_order_id
            ) {
              await markUnpaidOrderFailed('Incomplete payment details returned by Razorpay');
              setLoading(false);
              popup.error(
                'Transaction Unsuccessful',
                'Payment was not completed. Please try again or use Cash on Delivery.'
              );
              return;
            }

            try {
              setLoading(true);
              const verifyRes = await api.post('/orders/verify-payment', {
                razorpay_order_id: data.razorpay_order_id,
                razorpay_payment_id: data.razorpay_payment_id,
                razorpay_signature: data.razorpay_signature
              });
              const verifiedData = verifyRes.data?.data;
              const isConfirmed =
                verifyRes.data?.success === true &&
                verifiedData?.payment_status !== 'failed' &&
                verifiedData?.status !== 'cancelled';

              if (isConfirmed) {
                const verifiedOrder = verifiedData || {
                  ...orderData,
                  status: 'restaurant_confirmed',
                  payment_status: 'success',
                };
                finalizeOrderAndOpenTracker(
                  verifiedOrder,
                  'Order Confirmed! 🎉',
                  'Payment verified! Opening live order tracking...'
                );
              } else {
                await markUnpaidOrderFailed('Payment verification declined on server');
                setLoading(false);
                popup.error(
                  'Transaction Unsuccessful',
                  'Payment was not confirmed. Please try again or use Cash on Delivery.'
                );
              }
            } catch (verifyErr: any) {
              await markUnpaidOrderFailed(
                verifyErr?.response?.data?.error?.message || 'Payment verification failed'
              );
              setLoading(false);
              popup.error(
                'Transaction Unsuccessful',
                verifyErr?.response?.data?.error?.message || 'Payment verification failed on server.'
              );
            }
          }).catch(async (rzpErr: any) => {
            const desc = rzpErr?.description && rzpErr.description !== 'undefined'
              ? String(rzpErr.description)
              : 'Payment was cancelled or declined.';
            await markUnpaidOrderFailed(desc);
            setLoading(false);
            popup.error(
              'Transaction Unsuccessful',
              'Transaction unsuccessful. Payment was cancelled or not completed. Please try again or use Cash on Delivery.'
            );
          });
        } else {
          try {
            if (orderData?.id) {
              await api.post(`/orders/${orderData.id}/payment-failed`, {
                reason: 'Online payment order was not initialized cleanly',
              });
            }
          } catch {
            // Ignore cleanup failure
          }
          setLoading(false);
          popup.error(
            'Payment Unavailable',
            'Could not initiate online payment gateway. Please try again or select Cash on Delivery.'
          );
        }
      } else {
        setLoading(false);
      }
    } catch (error: any) {
      const serverCode = error.response?.data?.error?.code;
      const serverMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        (typeof error.response?.data === 'string' ? error.response.data : undefined) ||
        (error.response?.status === 429
          ? 'Server rate limit exceeded. Please wait a few moments and try again.'
          : 'Something went wrong. Please try again.');

      if (serverCode === 'NO_ADDRESS' || serverCode === 'ADDRESS_NOT_CONFIRMED') {
        popup.confirm({
          title: 'Address Required',
          message: 'Please set and confirm your delivery address in your profile.',
          confirmText: 'Add Address',
          onConfirm: () => router.push('/(customer)/profile'),
        });
      } else if (serverCode === 'ONLINE_PAYMENT_DISABLED' || serverCode === 'RAZORPAY_NOT_CONFIGURED') {
        popup.alert('Online Payment Unavailable', serverMsg, 'warning');
        setPaymentMethod('cod');
      } else if (serverCode === 'OUT_OF_RANGE') {
        popup.alert('Out of Delivery Range', serverMsg, 'warning');
      } else if (serverCode === 'RESTAURANT_CLOSED') {
        popup.alert('Restaurant Closed', serverMsg, 'warning');
      } else {
        popup.error('Order Failed', serverMsg);
      }
      setLoading(false);
    }
  };

  if (cartItems.length === 0) {
    return (
      <View style={[styles.container, styles.center]}>
        <StatusBar barStyle="dark-content" backgroundColor={BrandColors.background} />
        <View style={styles.emptyIconWrap}>
          <Image source={{ uri: 'https://cdn-icons-png.flaticon.com/512/3081/3081840.png' }} style={styles.emptyIconImage} />
        </View>
        <Text style={styles.emptyTitle}>Your cart is empty</Text>
        <Text style={styles.emptyText}>Looks like you haven't added anything yet.</Text>
        <TouchableOpacity style={styles.browseBtn} onPress={() => router.replace('/(customer)/home')}>
          <Text style={styles.browseText}>Browse Restaurants</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={24} color={BrandColors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Review Order</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.addressCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="location" size={20} color={BrandColors.primary} />
            <Text style={styles.billTitle}>Delivery Address</Text>
          </View>
          {selectedAddressId ? (
            <View style={styles.addressBox}>
              <View style={styles.addressTextWrap}>
                <Text style={styles.addressText} numberOfLines={2}>
                  {addresses.find(a => a.id === selectedAddressId)?.address_line},{' '}
                  {addresses.find(a => a.id === selectedAddressId)?.city}
                  {addresses.find(a => a.id === selectedAddressId)?.pincode ? ` - ${addresses.find(a => a.id === selectedAddressId)?.pincode}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={styles.changeAddressBtnWrap} onPress={() => setAddressModalVisible(true)}>
                <Text style={styles.changeAddressBtn}>CHANGE</Text>
              </TouchableOpacity>
            </View>
          ) : coords ? (
            <View style={styles.addressBox}>
              <View style={styles.addressTextWrap}>
                <Text style={[styles.addressText, { color: BrandColors.secondaryDark }]} numberOfLines={2}>
                  📍 GPS: {fullAddress || shortName || 'Current Location'}
                  {pincode ? ` - ${pincode}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={styles.changeAddressBtnWrap} onPress={() => setAddressModalVisible(true)}>
                <Text style={styles.changeAddressBtn}>CHANGE</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                style={styles.addAddressBtn}
                onPress={async () => {
                  const ok = await detectLiveLocation(true);
                  if (ok) {
                    await syncCartDeliveryAddress(true);
                    toast.success('GPS Detected 📍', 'Delivery address set automatically');
                  } else {
                    setLocationModalVisible(true);
                  }
                }}
                disabled={isLocating}
              >
                {isLocating ? (
                  <ActivityIndicator size="small" color={BrandColors.primary} style={{ marginRight: 8 }} />
                ) : (
                  <Ionicons name="navigate-circle-outline" size={20} color={BrandColors.primary} style={{ marginRight: 8 }} />
                )}
                <Text style={styles.addAddressBtnText}>
                  {isLocating ? 'Detecting GPS Address...' : 'Use Current GPS Location'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.addAddressBtn, { borderStyle: 'solid' }]} onPress={() => setLocationModalVisible(true)}>
                <Ionicons name="location-outline" size={20} color={BrandColors.textSecondary} style={{ marginRight: 8 }} />
                <Text style={[styles.addAddressBtnText, { color: BrandColors.textSecondary }]}>Pick Area or Enter Pincode</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <View style={styles.itemsCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="restaurant" size={20} color={BrandColors.text} />
            <Text style={styles.billTitle}>Order Summary</Text>
          </View>
          {cartItems.map((item, index) => (
            <View key={item.menu_item_id} style={[styles.itemRow, index > 0 && styles.itemBorder]}>
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={2}>{item.name}</Text>
                <Text style={styles.itemPrice}>₹{item.price.toFixed(2)}</Text>
              </View>
              <View style={styles.qtyControl}>
                <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.menu_item_id, -1)}>
                  <Text style={styles.qtyBtnText}>-</Text>
                </TouchableOpacity>
                <Text style={styles.qtyText}>{item.quantity}</Text>
                <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.menu_item_id, 1)}>
                  <Text style={styles.qtyBtnText}>+</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
          <TouchableOpacity style={styles.addMoreBtn} onPress={() => router.back()}>
            <Ionicons name="add" size={16} color={BrandColors.primary} />
            <Text style={styles.addMoreText}>Add more items</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.couponCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="pricetag" size={20} color={BrandColors.text} />
            <Text style={styles.billTitle}>Offers & Benefits</Text>
          </View>
          {appliedCouponCode ? (
            <View style={styles.appliedCouponBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.appliedCouponCode}>{appliedCouponCode}</Text>
                <Text style={styles.appliedCouponText}>You saved ₹{discountAmount.toFixed(2)}!</Text>
              </View>
              <TouchableOpacity onPress={handleRemoveCoupon} style={styles.removeCouponBtnWrap}>
                <Text style={styles.removeCouponBtn}>REMOVE</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View>
              <View style={styles.couponInputRow}>
                <TextInput
                  style={styles.couponInput}
                  placeholder="Enter coupon code"
                  value={couponCode}
                  onChangeText={setCouponCode}
                  autoCapitalize="characters"
                  placeholderTextColor={BrandColors.textMuted}
                />
                <TouchableOpacity
                  style={[styles.applyCouponBtn, applyingCoupon && styles.disabledBtn]}
                  onPress={handleApplyCoupon}
                  disabled={applyingCoupon || !couponCode}
                >
                  {applyingCoupon ? <ActivityIndicator color={BrandColors.surface} size="small" /> : <Text style={styles.applyCouponBtnText}>APPLY</Text>}
                </TouchableOpacity>
              </View>
              {couponError ? <Text style={styles.couponErrorText}>{couponError}</Text> : null}
            </View>
          )}
        </View>

        <View style={styles.billCard}>
          <Text style={styles.billTitle}>Bill Details</Text>

          {launchSettings?.launchDayActive && (
            <View style={styles.launchOffer}>
              <Text style={styles.launchOfferTitle}>🎉 LAUNCH DAY OFFER</Text>
              <Text style={styles.launchOfferText}>FREE DELIVERY TODAY</Text>
              <Text style={styles.launchOfferText}>Online Payment: Currently Unavailable</Text>
              <Text style={styles.launchOfferText}>Available Payment: Cash on Delivery</Text>
            </View>
          )}

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Item Total</Text>
            <Text style={styles.billValue}>₹{itemTotal.toFixed(2)}</Text>
          </View>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Delivery Fee</Text>
            <Text style={styles.billValue}>₹{deliveryFee.toFixed(2)}</Text>
          </View>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Platform Fee</Text>
            <Text style={styles.billValue}>₹{platformFee.toFixed(2)}</Text>
          </View>

          <View style={styles.billRow}>
            <Text style={styles.billLabel}>Taxes (2%)</Text>
            <Text style={styles.billValue}>₹{taxAmount.toFixed(2)}</Text>
          </View>

          {discountAmount > 0 && (
            <View style={styles.billRow}>
              <Text style={styles.billLabelDiscount}>Discount applied</Text>
              <Text style={styles.billValueDiscount}>- ₹{discountAmount.toFixed(2)}</Text>
            </View>
          )}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>To Pay</Text>
            <Text style={styles.totalValue}>₹{finalTotal.toFixed(2)}</Text>
          </View>
        </View>

        <View style={styles.paymentCard}>
          <Text style={styles.billTitle}>Payment Method</Text>
          {launchSettings?.onlinePaymentEnabled !== false && launchSettings?.razorpayConfigured !== false && <TouchableOpacity
            style={[styles.codRow, paymentMethod === 'card' && styles.radioSelected]}
            onPress={() => setPaymentMethod('card')}
            activeOpacity={0.9}
          >
            <View style={styles.paymentIconWrap}>
              <Ionicons name="card" size={24} color={paymentMethod === 'card' ? BrandColors.primary : BrandColors.textMuted} />
            </View>
            <View style={styles.paymentTextWrap}>
              <Text style={styles.codText}>Pay Online</Text>
              <Text style={styles.paymentSub}>Credit, Debit, UPI via Razorpay</Text>
            </View>
            <View style={[styles.radioActive, paymentMethod !== 'card' && styles.radioInactive]}>
              {paymentMethod === 'card' && <View style={styles.radioInner} />}
            </View>
          </TouchableOpacity>}
          <View style={{ height: 16 }} />
          <TouchableOpacity
            style={[styles.codRow, paymentMethod === 'cod' && styles.radioSelected]}
            onPress={() => setPaymentMethod('cod')}
            activeOpacity={0.9}
          >
            <View style={styles.paymentIconWrap}>
              <Ionicons name="cash" size={24} color={paymentMethod === 'cod' ? BrandColors.primary : BrandColors.textMuted} />
            </View>
            <View style={styles.paymentTextWrap}>
              <Text style={styles.codText}>Cash on Delivery</Text>
              <Text style={styles.paymentSub}>Pay at your doorstep</Text>
            </View>
            <View style={[styles.radioActive, paymentMethod !== 'cod' && styles.radioInactive]}>
              {paymentMethod === 'cod' && <View style={styles.radioInner} />}
            </View>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity
          style={[styles.checkoutBtn, loading && styles.disabledBtn]}
          onPress={handleCheckout}
          disabled={loading}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator color={BrandColors.surface} />
          ) : (
            <>
              <View>
                <Text style={styles.checkoutTotal}>₹{finalTotal.toFixed(2)}</Text>
                <Text style={styles.checkoutSub}>TOTAL</Text>
              </View>
              <Text style={styles.checkoutText}>Place Order <Ionicons name="arrow-forward" size={18} color={BrandColors.surface} /></Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* In-Cart Delivery Address Picker Modal */}
      <Modal
        visible={addressModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setAddressModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalSheetHeader}>
              <Text style={styles.modalSheetTitle}>Choose Delivery Address</Text>
              <TouchableOpacity onPress={() => setAddressModalVisible(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={20} color={BrandColors.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalActionRow}>
              <TouchableOpacity
                style={styles.modalGpsBtn}
                disabled={isLocating}
                onPress={async () => {
                  const ok = await detectLiveLocation(true);
                  if (ok) {
                    await syncCartDeliveryAddress(true);
                    setAddressModalVisible(false);
                    toast.success('GPS Address Active 📍', 'Cart delivery address updated');
                  } else {
                    toast.warning('GPS Unavailable', 'Try selecting area or entering your 6-digit pincode.');
                  }
                }}
              >
                {isLocating ? (
                  <ActivityIndicator size="small" color={BrandColors.primary} />
                ) : (
                  <Ionicons name="locate" size={17} color={BrandColors.primary} />
                )}
                <Text style={styles.modalGpsBtnText}>Use Live GPS</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalPinBtn}
                onPress={() => {
                  setAddressModalVisible(false);
                  setLocationModalVisible(true);
                }}
              >
                <Ionicons name="pin-outline" size={17} color={BrandColors.text} />
                <Text style={styles.modalPinBtnText}>Area / Pincode</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalAddressList} showsVerticalScrollIndicator={false}>
              {addresses.length === 0 ? (
                <Text style={styles.emptySavedText}>No saved addresses yet. Use Live GPS or Area / Pincode above.</Text>
              ) : (
                addresses.map((addr) => {
                  const isSelected = selectedAddressId === addr.id;
                  return (
                    <TouchableOpacity
                      key={addr.id}
                      style={[styles.savedAddrRow, isSelected && styles.savedAddrRowActive]}
                      onPress={() => {
                        setSelectedAddressId(addr.id);
                        suppressNextAutoSyncRef.current = true;
                        const lat = Number(addr.latitude);
                        const lng = Number(addr.longitude);
                        const valid = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
                        setDetectedAddress({
                          displayName: [addr.address_line, addr.city, addr.state, addr.pincode].filter(Boolean).join(', '),
                          shortName: String(addr.address_line || addr.city || 'Saved Address').split(',')[0].trim(),
                          city: addr.city || 'Sakoli',
                          state: addr.state || 'Maharashtra',
                          pincode: addr.pincode || '',
                          latitude: valid ? lat : SAKOLI_COORDS.latitude,
                          longitude: valid ? lng : SAKOLI_COORDS.longitude,
                        });
                        api.patch(`/customer/addresses/${addr.id}/default`).catch(() => {});
                        setAddressModalVisible(false);
                        toast.success('Delivery Address Selected 📍', `${addr.city}${addr.pincode ? ` • ${addr.pincode}` : ''}`);
                      }}
                    >
                      <Ionicons
                        name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                        size={20}
                        color={isSelected ? BrandColors.primary : BrandColors.textMuted}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.savedAddrLabel}>{String(addr.label || 'Home').toUpperCase()}</Text>
                        <Text style={styles.savedAddrLine} numberOfLines={2}>
                          {addr.address_line}, {addr.city}{addr.pincode ? ` - ${addr.pincode}` : ''}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>

            <TouchableOpacity
              style={styles.manageProfileBtn}
              onPress={() => {
                setAddressModalVisible(false);
                router.push('/(customer)/profile');
              }}
            >
              <Ionicons name="add-circle-outline" size={18} color={BrandColors.primary} />
              <Text style={styles.manageProfileBtnText}>Manage or Add Custom Address in Profile</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <LocationModal
        isOpen={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { justifyContent: 'center', alignItems: 'center' },

  emptyIconWrap: { width: 140, height: 140, borderRadius: 70, backgroundColor: BrandColors.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: 32 },
  emptyIconImage: { width: 70, height: 70, opacity: 0.8 },
  emptyTitle: { fontSize: 24, fontWeight: '900', color: BrandColors.text, marginBottom: 8 },
  emptyText: { fontSize: 16, color: BrandColors.textMuted, marginBottom: 32 },
  browseBtn: { backgroundColor: BrandColors.primary, paddingHorizontal: 32, paddingVertical: 16, borderRadius: 16, shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  browseText: { color: BrandColors.surface, fontSize: 16, fontWeight: '900' },

  header: { backgroundColor: BrandColors.surface, padding: 20, paddingTop: 60, borderBottomWidth: 1, borderBottomColor: BrandColors.border, flexDirection: 'row', alignItems: 'center' },
  backBtn: { marginRight: 16 },
  title: { fontSize: 20, fontWeight: '900', color: BrandColors.text },

  scroll: { padding: 16, paddingBottom: 120 },

  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  billTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.text, marginLeft: 8 },

  addressCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 10, elevation: 3 },
  addressBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', backgroundColor: BrandColors.background, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: BrandColors.border },
  addressTextWrap: { flex: 1, marginRight: 16 },
  addressText: { fontSize: 14, color: BrandColors.textSecondary, lineHeight: 22, fontWeight: '500' },
  changeAddressBtnWrap: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: BrandColors.primaryLight, borderRadius: 8 },
  changeAddressBtn: { color: BrandColors.primary, fontWeight: '800', fontSize: 12 },
  addAddressBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 16, borderWidth: 1, borderColor: BrandColors.primary, borderRadius: 16, borderStyle: 'dashed', backgroundColor: BrandColors.background },
  addAddressBtnText: { color: BrandColors.primary, fontWeight: '800', fontSize: 15 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: BrandColors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '78%' },
  modalSheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalSheetTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
  modalCloseBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: BrandColors.background, alignItems: 'center', justifyContent: 'center' },
  modalActionRow: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  modalGpsBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: BrandColors.primaryLight, paddingVertical: 12, borderRadius: 12 },
  modalGpsBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.primaryDark },
  modalPinBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border, paddingVertical: 12, borderRadius: 12 },
  modalPinBtnText: { fontSize: 13, fontWeight: '700', color: BrandColors.text },
  modalAddressList: { maxHeight: 260, marginBottom: 12 },
  emptySavedText: { textAlign: 'center', color: BrandColors.textMuted, fontSize: 13, paddingVertical: 20 },
  savedAddrRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: BrandColors.border, marginBottom: 10, backgroundColor: BrandColors.background },
  savedAddrRowActive: { borderColor: BrandColors.primary, backgroundColor: BrandColors.primaryLight },
  savedAddrLabel: { fontSize: 11, fontWeight: '900', color: BrandColors.primaryDark, marginBottom: 2 },
  savedAddrLine: { fontSize: 13.5, fontWeight: '600', color: BrandColors.text, lineHeight: 19 },
  manageProfileBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderTopWidth: 1, borderTopColor: BrandColors.border },
  manageProfileBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.primary },

  itemsCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 10, elevation: 3 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 16 },
  itemBorder: { borderTopWidth: 1, borderTopColor: BrandColors.background },
  itemInfo: { flex: 1, paddingRight: 16 },
  itemName: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 6 },
  itemPrice: { fontSize: 16, fontWeight: '800', color: BrandColors.text },

  qtyControl: { flexDirection: 'row', alignItems: 'center', backgroundColor: BrandColors.surface, borderRadius: 12, borderWidth: 1, borderColor: BrandColors.border },
  qtyBtn: { paddingHorizontal: 14, paddingVertical: 8 },
  qtyBtnText: { color: BrandColors.primary, fontSize: 18, fontWeight: '900' },
  qtyText: { color: BrandColors.text, fontSize: 15, fontWeight: '900', paddingHorizontal: 4 },

  addMoreBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: BrandColors.border },
  addMoreText: { color: BrandColors.primary, fontWeight: '800', fontSize: 14, marginLeft: 4 },

  couponCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 10, elevation: 3 },
  couponInputRow: { flexDirection: 'row', alignItems: 'center' },
  couponInput: { flex: 1, height: 50, backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border, borderRadius: 16, paddingHorizontal: 16, fontSize: 15, marginRight: 12, textTransform: 'uppercase', color: BrandColors.text, fontWeight: '700' },
  applyCouponBtn: { backgroundColor: BrandColors.text, height: 50, paddingHorizontal: 24, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  applyCouponBtnText: { color: BrandColors.surface, fontWeight: '800', fontSize: 14 },
  couponErrorText: { color: '#EF4444', fontSize: 13, marginTop: 12, fontWeight: '600' },
  appliedCouponBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: BrandColors.secondaryLight, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: BrandColors.secondaryBorder },
  appliedCouponCode: { fontSize: 16, fontWeight: '900', color: BrandColors.secondaryDark, marginBottom: 4 },
  appliedCouponText: { fontSize: 13, color: BrandColors.secondaryDark, fontWeight: '600' },
  removeCouponBtnWrap: { paddingHorizontal: 12, paddingVertical: 6, backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: 8 },
  removeCouponBtn: { color: '#EF4444', fontWeight: '800', fontSize: 12 },

  billCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 20, marginBottom: 16, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 10, elevation: 3 },
  launchOffer: { backgroundColor: BrandColors.background, borderRadius: 14, padding: 14, marginBottom: 16, borderWidth: 1, borderColor: BrandColors.primaryLight },
  launchOfferTitle: { color: BrandColors.primaryDark, fontSize: 14, fontWeight: '900', marginBottom: 4 },
  launchOfferText: { color: BrandColors.textSecondary, fontSize: 12, fontWeight: '700', marginTop: 2 },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14 },
  billLabel: { fontSize: 14, color: BrandColors.textSecondary, fontWeight: '600' },
  billValue: { fontSize: 14, color: BrandColors.text, fontWeight: '800' },
  billLabelDiscount: { fontSize: 14, color: BrandColors.secondaryDark, fontWeight: '700' },
  billValueDiscount: { fontSize: 14, color: BrandColors.secondaryDark, fontWeight: '800' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: BrandColors.border, marginTop: 8, paddingTop: 16, marginBottom: 0 },
  totalLabel: { fontSize: 18, color: BrandColors.text, fontWeight: '900' },
  totalValue: { fontSize: 20, color: BrandColors.primary, fontWeight: '900' },

  paymentCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 20, shadowColor: '#000', shadowOpacity: 0.04, shadowRadius: 10, elevation: 3 },
  codRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: BrandColors.background, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: BrandColors.border },
  radioSelected: { borderColor: BrandColors.primary, backgroundColor: BrandColors.background },
  paymentIconWrap: { width: 44, height: 44, borderRadius: 12, backgroundColor: BrandColors.surface, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2, marginRight: 16 },
  paymentTextWrap: { flex: 1 },
  codText: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 4 },
  paymentSub: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '500' },
  radioActive: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: BrandColors.primary, alignItems: 'center', justifyContent: 'center' },
  radioInactive: { borderColor: BrandColors.border },
  radioInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: BrandColors.primary },

  footer: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: BrandColors.surface, padding: 20, paddingBottom: 36, borderTopWidth: 1, borderTopColor: BrandColors.border, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 16, elevation: 10 },
  checkoutBtn: { backgroundColor: BrandColors.primary, borderRadius: 16, padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', shadowColor: BrandColors.primary, shadowOpacity: 0.4, shadowRadius: 12, elevation: 8 },
  disabledBtn: { opacity: 0.7 },
  checkoutTotal: { color: BrandColors.surface, fontSize: 18, fontWeight: '900' },
  checkoutSub: { color: BrandColors.primaryLight, fontSize: 11, fontWeight: '800', marginTop: 2 },
  checkoutText: { color: BrandColors.surface, fontSize: 18, fontWeight: '900' }
});
