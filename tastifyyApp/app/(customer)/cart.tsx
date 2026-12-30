import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, TextInput, StatusBar, Image, NativeModules } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'card'>('cod');
  const [paymentSheetVisible, setPaymentSheetVisible] = useState(false);
  const [launchSettings, setLaunchSettings] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [selectedInstructions, setSelectedInstructions] = useState<string[]>([]);
  const [selectedTip, setSelectedTip] = useState<number>(0);
  const [customTipInput, setCustomTipInput] = useState('');
  const [showCustomTip, setShowCustomTip] = useState(false);
  const [couponExpanded, setCouponExpanded] = useState(false);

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
  const tipAmount = Math.max(0, Number(selectedTip) || 0);

  const finalTotal = Math.max(0, itemTotal + deliveryFee + platformFee + taxAmount + tipAmount - discountAmount);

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
    setSelectedTip(0);
    setCustomTipInput('');
    setShowCustomTip(false);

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
      let quoteGrandTotal: number | undefined;
      try {
        const quoteRes = await api.post('/cart/price', {
          restaurant_id: restaurantId,
          items: normalizedItems,
          address_id: activeAddressId,
          coupon_code: appliedCouponCode || undefined,
          tip_amount: tipAmount,
        });
        if (quoteRes.data?.success && quoteRes.data.data?.quote_id) {
          quoteId = quoteRes.data.data.quote_id;
          quoteSignature = quoteRes.data.data.quote_signature;
          const serverTotal = Number(quoteRes.data.data?.breakdown?.grand_total);
          if (Number.isFinite(serverTotal)) {
            quoteGrandTotal = serverTotal;
          }
        }
      } catch {
        // Fallback to server-side order pricing if quote endpoint is unreachable
      }

      const specialParts = [
        ...selectedInstructions,
        ...(tipAmount > 0
          ? [`Delivery partner tip: ₹${tipAmount.toFixed(0)} (${paymentMethod === 'cod' ? 'COD' : 'Prepaid'})`]
          : []),
      ];
      const specialInstructionsText = specialParts.length > 0 ? specialParts.join(' • ') : undefined;

      const submitOrder = (includeQuote: boolean, idemKey: string) =>
        api.post(
          '/orders',
          {
            restaurant_id: restaurantId,
            items: normalizedItems,
            payment_method: paymentMethod,
            idempotency_key: idemKey,
            ...(includeQuote && quoteId
              ? {
                  quote_id: quoteId,
                  quote_signature: quoteSignature,
                  ...(quoteGrandTotal !== undefined ? { expected_total: quoteGrandTotal } : {}),
                }
              : {}),
            delivery_address_id: activeAddressId,
            confirm_address: true,
            coupon_code: appliedCouponCode,
            tip_amount: tipAmount,
            ...(specialInstructionsText ? { special_instructions: specialInstructionsText } : {}),
          },
          {
            headers: { 'Idempotency-Key': idemKey },
          }
        );

      let res;
      try {
        res = await submitOrder(Boolean(quoteId), idempotencyKey);
      } catch (orderErr: any) {
        if (quoteId && orderErr?.response?.data?.error?.code === 'INVALID_QUOTE') {
          const retryKey = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          res = await submitOrder(false, retryKey);
        } else {
          throw orderErr;
        }
      }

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
        <StatusBar barStyle="dark-content" />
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

  const totalItemCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);
  const selectedAddressObj = selectedAddressId
    ? addresses.find((a) => a.id === selectedAddressId)
    : null;
  const activeAddressLabel = selectedAddressObj?.label
    ? String(selectedAddressObj.label).charAt(0).toUpperCase() + String(selectedAddressObj.label).slice(1)
    : selectedZone?.name || 'Home';
  const activeAddressLine = selectedAddressObj
    ? [selectedAddressObj.address_line, selectedAddressObj.city, selectedAddressObj.pincode].filter(Boolean).join(', ')
    : coords
    ? [fullAddress || shortName || 'Current GPS Location', pincode].filter(Boolean).join(' • ')
    : 'Select delivery address';

  const deliverySavings = deliveryFee === 0 ? 20 : 0;
  const totalSavings = deliverySavings + discountAmount;
  const onlineAvailable =
    launchSettings?.onlinePaymentEnabled !== false && launchSettings?.razorpayConfigured !== false;

  const toggleInstruction = (label: string) => {
    setSelectedInstructions((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()} hitSlop={8}>
          <Ionicons name="arrow-back" size={22} color={BrandColors.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Review Order</Text>
        <TouchableOpacity
          style={styles.headerSearchBtn}
          onPress={() => router.push('/(customer)/search')}
          hitSlop={8}
        >
          <Ionicons name="search-outline" size={20} color={BrandColors.text} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Customer Contact Strip */}
        <View style={styles.customerStrip}>
          <Text style={styles.customerStripText} numberOfLines={1}>
            {user
              ? `Order for ${user.name}${user.phone ? `, ${user.phone}` : ''}`
              : 'Guest Checkout • Sign in to save order history'}
          </Text>
          <TouchableOpacity
            onPress={() => (user ? router.push('/(customer)/profile') : router.push('/(auth)/login'))}
          >
            <Text style={styles.changeLinkText}>{user ? 'Change' : 'Sign In'}</Text>
          </TouchableOpacity>
        </View>

        {/* Delivery ETA & Order Items Card */}
        <View style={styles.sectionCard}>
          <View style={styles.etaRow}>
            <View style={styles.etaIconBadge}>
              <Ionicons name="time-outline" size={20} color={BrandColors.secondary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.etaTitle}>
                {deliveryFee === 0 ? 'Free delivery in 25–30 mins' : 'Delivery in 25–30 mins'}
              </Text>
              <Text style={styles.etaSub}>
                Shipment of {totalItemCount} {totalItemCount === 1 ? 'item' : 'items'}
              </Text>
            </View>
          </View>

          {cartItems.map((item, index) => (
            <View key={item.menu_item_id} style={[styles.itemRow, index > 0 && styles.itemBorder]}>
              <Image
                source={{
                  uri:
                    item.image_url ||
                    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=200&auto=format&fit=crop&q=80',
                }}
                style={styles.itemThumb}
              />
              <View style={styles.itemInfo}>
                <Text style={styles.itemName} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={styles.itemUnitMeta}>₹{item.price.toFixed(0)} per item</Text>
              </View>

              <View style={styles.itemRightCol}>
                <View style={styles.qtyControl}>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.menu_item_id, -1)}>
                    <Text style={styles.qtyBtnText}>−</Text>
                  </TouchableOpacity>
                  <Text style={styles.qtyText}>{item.quantity}</Text>
                  <TouchableOpacity style={styles.qtyBtn} onPress={() => updateQuantity(item.menu_item_id, 1)}>
                    <Text style={styles.qtyBtnText}>+</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.itemLinePrice}>₹{(item.price * item.quantity).toFixed(0)}</Text>
              </View>
            </View>
          ))}

          <TouchableOpacity style={styles.addMoreBtn} onPress={() => router.back()}>
            <Ionicons name="add-circle-outline" size={17} color={BrandColors.primary} />
            <Text style={styles.addMoreText}>Add more items</Text>
          </TouchableOpacity>
        </View>

        {/* Offers, Free Delivery & Coupons Card */}
        <View style={styles.sectionCard}>
          {deliveryFee === 0 && (
            <View style={styles.freeDeliveryBanner}>
              <View style={styles.freeDeliveryIcon}>
                <Ionicons name="checkmark" size={14} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.freeDeliveryTitle}>Yay! You got FREE Delivery</Text>
                <Text style={styles.freeDeliverySub}>No minimum order coupon needed</Text>
              </View>
            </View>
          )}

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
            <>
              <TouchableOpacity
                style={styles.couponToggleRow}
                onPress={() => setCouponExpanded((prev) => !prev)}
                activeOpacity={0.75}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <MaterialCommunityIcons name="ticket-percent-outline" size={20} color={BrandColors.primary} />
                  <Text style={styles.couponToggleText}>Apply coupon or view offers</Text>
                </View>
                <Ionicons
                  name={couponExpanded ? 'chevron-up' : 'chevron-forward'}
                  size={18}
                  color={BrandColors.textMuted}
                />
              </TouchableOpacity>

              {couponExpanded && (
                <View style={{ marginTop: 12 }}>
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
                      style={[styles.applyCouponBtn, (applyingCoupon || !couponCode) && styles.disabledBtn]}
                      onPress={handleApplyCoupon}
                      disabled={applyingCoupon || !couponCode}
                    >
                      {applyingCoupon ? (
                        <ActivityIndicator color={BrandColors.surface} size="small" />
                      ) : (
                        <Text style={styles.applyCouponBtnText}>APPLY</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                  {couponError ? <Text style={styles.couponErrorText}>{couponError}</Text> : null}
                  <TouchableOpacity
                    style={styles.seeOffersLink}
                    onPress={() => router.push('/(customer)/offers')}
                  >
                    <Text style={styles.seeOffersLinkText}>Browse available offers ▸</Text>
                  </TouchableOpacity>
                </View>
              )}
            </>
          )}
        </View>

        {/* Bill Details Card */}
        <View style={styles.sectionCard}>
          <Text style={styles.cardTitle}>Bill details</Text>

          {launchSettings?.launchDayActive && (
            <View style={styles.launchOffer}>
              <Text style={styles.launchOfferTitle}>LAUNCH DAY OFFER</Text>
              <Text style={styles.launchOfferText}>Free Delivery Active Today</Text>
            </View>
          )}

          <View style={styles.billRow}>
            <View style={styles.billLabelRow}>
              <Ionicons name="receipt-outline" size={15} color={BrandColors.textSecondary} />
              <Text style={styles.billLabel}>Items total</Text>
            </View>
            <Text style={styles.billValue}>₹{itemTotal.toFixed(2)}</Text>
          </View>

          <View style={styles.billRow}>
            <View style={styles.billLabelRow}>
              <Ionicons name="bicycle-outline" size={15} color={BrandColors.textSecondary} />
              <Text style={styles.billLabel}>Delivery charge</Text>
            </View>
            {deliveryFee === 0 ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.strikePrice}>₹20</Text>
                <Text style={styles.freeGreenText}>FREE</Text>
              </View>
            ) : (
              <Text style={styles.billValue}>₹{deliveryFee.toFixed(2)}</Text>
            )}
          </View>

          <View style={styles.billRow}>
            <View style={styles.billLabelRow}>
              <Ionicons name="bag-handle-outline" size={15} color={BrandColors.textSecondary} />
              <Text style={styles.billLabel}>Platform & handling fee</Text>
            </View>
            <Text style={styles.billValue}>₹{platformFee.toFixed(2)}</Text>
          </View>

          <View style={styles.billRow}>
            <View style={styles.billLabelRow}>
              <Ionicons name="document-text-outline" size={15} color={BrandColors.textSecondary} />
              <Text style={styles.billLabel}>Taxes (2%)</Text>
            </View>
            <Text style={styles.billValue}>₹{taxAmount.toFixed(2)}</Text>
          </View>

          {tipAmount > 0 && (
            <View style={styles.billRow}>
              <View style={styles.billLabelRow}>
                <MaterialCommunityIcons name="moped" size={15} color={BrandColors.textSecondary} />
                <Text style={styles.billLabel}>Delivery partner tip</Text>
              </View>
              <Text style={styles.billValue}>₹{tipAmount.toFixed(2)}</Text>
            </View>
          )}

          {discountAmount > 0 && (
            <View style={styles.billRow}>
              <View style={styles.billLabelRow}>
                <Ionicons name="pricetag-outline" size={15} color={BrandColors.secondaryDark} />
                <Text style={styles.billLabelDiscount}>Coupon discount</Text>
              </View>
              <Text style={styles.billValueDiscount}>- ₹{discountAmount.toFixed(2)}</Text>
            </View>
          )}

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Grand total</Text>
            <Text style={styles.totalValue}>₹{finalTotal.toFixed(2)}</Text>
          </View>

          {totalSavings > 0 && (
            <View style={styles.savingsBanner}>
              <View>
                <Text style={styles.savingsTitle}>Your total savings</Text>
                <Text style={styles.savingsSub}>
                  {deliveryFee === 0 ? 'Includes ₹20 saved via free delivery' : 'Coupon savings applied'}
                </Text>
              </View>
              <Text style={styles.savingsAmount}>₹{totalSavings.toFixed(0)}</Text>
            </View>
          )}
        </View>

        {/* Delivery Instructions Card */}
        <View style={styles.sectionCard}>
          <Text style={styles.cardTitle}>Delivery instructions</Text>
          <View style={styles.instructionsGrid}>
            {[
              { id: 'Avoid ringing bell', icon: 'notifications-off-outline' as const },
              { id: 'Leave at door', icon: 'home-outline' as const },
              { id: 'Leave with guard', icon: 'shield-checkmark-outline' as const },
            ].map((inst) => {
              const active = selectedInstructions.includes(inst.id);
              return (
                <TouchableOpacity
                  key={inst.id}
                  style={[styles.instructionTile, active && styles.instructionTileActive]}
                  onPress={() => toggleInstruction(inst.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.instructionTopRow}>
                    <Ionicons
                      name={inst.icon}
                      size={18}
                      color={active ? BrandColors.primary : BrandColors.textSecondary}
                    />
                    <Ionicons
                      name={active ? 'checkbox' : 'square-outline'}
                      size={17}
                      color={active ? BrandColors.primary : BrandColors.border}
                    />
                  </View>
                  <Text style={[styles.instructionText, active && styles.instructionTextActive]}>
                    {inst.id}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Tip Your Delivery Partner Card */}
        <View style={styles.sectionCard}>
          <View style={styles.tipHeaderRow}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={styles.cardTitle}>Tip your delivery partner</Text>
              <Text style={styles.tipSub}>
                Your kindness means a lot! 100% of your tip goes directly to your delivery partner.
              </Text>
            </View>
            <View style={styles.tipRiderBadge}>
              <MaterialCommunityIcons name="moped" size={26} color={BrandColors.primary} />
            </View>
          </View>

          <View style={styles.tipChipsRow}>
            {[20, 30, 50].map((amt) => {
              const active = !showCustomTip && selectedTip === amt;
              return (
                <TouchableOpacity
                  key={amt}
                  style={[styles.tipChip, active && styles.tipChipActive]}
                  onPress={() => {
                    setShowCustomTip(false);
                    setCustomTipInput('');
                    setSelectedTip((prev) => (prev === amt ? 0 : amt));
                  }}
                >
                  <Text style={[styles.tipChipText, active && styles.tipChipTextActive]}>₹{amt}</Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[
                styles.tipChip,
                (showCustomTip || (selectedTip > 0 && ![20, 30, 50].includes(selectedTip))) && styles.tipChipActive,
              ]}
              onPress={() => {
                if (showCustomTip) {
                  setShowCustomTip(false);
                  if (![20, 30, 50].includes(selectedTip)) {
                    setSelectedTip(0);
                    setCustomTipInput('');
                  }
                } else {
                  setShowCustomTip(true);
                  const parsed = Number(customTipInput || 0);
                  setSelectedTip(Number.isFinite(parsed) && parsed > 0 ? parsed : 0);
                }
              }}
            >
              <Text
                style={[
                  styles.tipChipText,
                  (showCustomTip || (selectedTip > 0 && ![20, 30, 50].includes(selectedTip))) &&
                    styles.tipChipTextActive,
                ]}
              >
                Custom
              </Text>
            </TouchableOpacity>
          </View>

          {showCustomTip && (
            <View style={styles.customTipRow}>
              <TextInput
                style={styles.customTipInput}
                placeholder="Enter tip amount (₹)"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="number-pad"
                value={customTipInput}
                onChangeText={(val) => {
                  const clean = val.replace(/\D/g, '').slice(0, 3);
                  setCustomTipInput(clean);
                  setSelectedTip(Number(clean || 0));
                }}
              />
            </View>
          )}
        </View>

        {/* Cancellation Policy Card */}
        <View style={styles.sectionCard}>
          <Text style={styles.policyTitle}>Cancellation Policy</Text>
          <Text style={styles.policyText}>
            Once order is placed, any cancellation may incur a fee. In case of unexpected delays leading to order cancellation, a full refund will be provided.
          </Text>
        </View>
      </ScrollView>

      {/* Sticky 2-Tier Checkout Dock */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.footerAddressBar}>
          <View style={styles.footerAddrLeft}>
            <Ionicons name="home" size={16} color={BrandColors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.footerAddrTitle} numberOfLines={1}>
                Delivering to {activeAddressLabel}
              </Text>
              <Text style={styles.footerAddrSub} numberOfLines={1}>
                {activeAddressLine}
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => setAddressModalVisible(true)}>
            <Text style={styles.changeLinkText}>Change</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.footerActionRow}>
          <TouchableOpacity
            style={styles.payUsingBtn}
            onPress={() => setPaymentSheetVisible(true)}
            activeOpacity={0.8}
          >
            <View style={styles.payUsingTop}>
              <Ionicons
                name={paymentMethod === 'card' ? 'card-outline' : 'cash-outline'}
                size={14}
                color={BrandColors.textMuted}
              />
              <Text style={styles.payUsingLabel}>PAY USING</Text>
              <Ionicons name="caret-up" size={11} color={BrandColors.textMuted} />
            </View>
            <Text style={styles.payUsingValue} numberOfLines={1}>
              {paymentMethod === 'card' ? 'Pay Online' : 'Cash on Delivery'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.checkoutBtn, loading && styles.disabledBtn]}
            onPress={handleCheckout}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color={BrandColors.surface} />
            ) : (
              <>
                <View>
                  <Text style={styles.checkoutTotal}>₹{finalTotal.toFixed(2)}</Text>
                  <Text style={styles.checkoutSub}>TOTAL</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={styles.checkoutText}>Place Order</Text>
                  <Ionicons name="caret-forward" size={14} color={BrandColors.surface} />
                </View>
              </>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Payment Method Selector Modal */}
      <Modal
        visible={paymentSheetVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setPaymentSheetVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalSheetHeader}>
              <Text style={styles.modalSheetTitle}>Select Payment Method</Text>
              <TouchableOpacity onPress={() => setPaymentSheetVisible(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={20} color={BrandColors.text} />
              </TouchableOpacity>
            </View>

            {onlineAvailable && (
              <TouchableOpacity
                style={[styles.codRow, paymentMethod === 'card' && styles.radioSelected, { marginBottom: 12 }]}
                onPress={() => {
                  setPaymentMethod('card');
                  setPaymentSheetVisible(false);
                }}
              >
                <View style={styles.paymentIconWrap}>
                  <Ionicons
                    name="card"
                    size={22}
                    color={paymentMethod === 'card' ? BrandColors.primary : BrandColors.textMuted}
                  />
                </View>
                <View style={styles.paymentTextWrap}>
                  <Text style={styles.codText}>Pay Online</Text>
                  <Text style={styles.paymentSub}>Credit, Debit, UPI via Razorpay</Text>
                </View>
                <View style={[styles.radioActive, paymentMethod !== 'card' && styles.radioInactive]}>
                  {paymentMethod === 'card' && <View style={styles.radioInner} />}
                </View>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.codRow, paymentMethod === 'cod' && styles.radioSelected]}
              onPress={() => {
                setPaymentMethod('cod');
                setPaymentSheetVisible(false);
              }}
            >
              <View style={styles.paymentIconWrap}>
                <Ionicons
                  name="cash"
                  size={22}
                  color={paymentMethod === 'cod' ? BrandColors.primary : BrandColors.textMuted}
                />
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
        </View>
      </Modal>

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

  header: { backgroundColor: BrandColors.surface, paddingHorizontal: 16, paddingTop: 52, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: BrandColors.border, flexDirection: 'row', alignItems: 'center' },
  backBtn: { marginRight: 12, padding: 2 },
  title: { flex: 1, fontSize: 19, fontWeight: '800', color: BrandColors.text },
  headerSearchBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: BrandColors.background, alignItems: 'center', justifyContent: 'center' },

  scroll: { padding: 12, paddingBottom: 165 },

  customerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 10,
  },
  customerStripText: { flex: 1, fontSize: 13, fontWeight: '600', color: BrandColors.textSecondary },
  changeLinkText: { fontSize: 13, fontWeight: '800', color: BrandColors.primary },

  sectionCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 12 },

  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: BrandColors.backgroundMuted },
  etaIconBadge: { width: 38, height: 38, borderRadius: 12, backgroundColor: BrandColors.secondaryLight, alignItems: 'center', justifyContent: 'center' },
  etaTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  etaSub: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted, marginTop: 2 },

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

  itemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, gap: 12 },
  itemBorder: { borderTopWidth: 1, borderTopColor: BrandColors.backgroundMuted },
  itemThumb: { width: 52, height: 52, borderRadius: 12, backgroundColor: BrandColors.background },
  itemInfo: { flex: 1 },
  itemName: { fontSize: 14, fontWeight: '700', color: BrandColors.text, marginBottom: 3 },
  itemUnitMeta: { fontSize: 12, fontWeight: '500', color: BrandColors.textMuted },
  itemRightCol: { alignItems: 'flex-end', gap: 6 },
  itemLinePrice: { fontSize: 14, fontWeight: '800', color: BrandColors.text },

  qtyControl: { flexDirection: 'row', alignItems: 'center', backgroundColor: BrandColors.primary, borderRadius: 10, paddingHorizontal: 4 },
  qtyBtn: { paddingHorizontal: 10, paddingVertical: 5 },
  qtyBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  qtyText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900', paddingHorizontal: 4 },

  addMoreBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: BrandColors.backgroundMuted, gap: 6 },
  addMoreText: { color: BrandColors.primary, fontWeight: '800', fontSize: 13 },

  freeDeliveryBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, marginBottom: 12, borderBottomWidth: 1, borderBottomColor: BrandColors.backgroundMuted },
  freeDeliveryIcon: { width: 24, height: 24, borderRadius: 12, backgroundColor: BrandColors.secondary, alignItems: 'center', justifyContent: 'center' },
  freeDeliveryTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.secondaryDark },
  freeDeliverySub: { fontSize: 12, color: BrandColors.textMuted, marginTop: 1 },
  couponToggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 2 },
  couponToggleText: { fontSize: 14, fontWeight: '700', color: BrandColors.text },
  couponInputRow: { flexDirection: 'row', alignItems: 'center' },
  couponInput: { flex: 1, height: 46, backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border, borderRadius: 12, paddingHorizontal: 14, fontSize: 14, marginRight: 10, textTransform: 'uppercase', color: BrandColors.text, fontWeight: '700' },
  applyCouponBtn: { backgroundColor: BrandColors.text, height: 46, paddingHorizontal: 20, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  applyCouponBtnText: { color: BrandColors.surface, fontWeight: '800', fontSize: 13 },
  couponErrorText: { color: '#EF4444', fontSize: 12, marginTop: 8, fontWeight: '600' },
  seeOffersLink: { marginTop: 10 },
  seeOffersLinkText: { fontSize: 13, fontWeight: '700', color: BrandColors.primary },
  appliedCouponBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: BrandColors.secondaryLight, padding: 14, borderRadius: 14, borderWidth: 1, borderColor: BrandColors.secondaryBorder },
  appliedCouponCode: { fontSize: 15, fontWeight: '900', color: BrandColors.secondaryDark, marginBottom: 2 },
  appliedCouponText: { fontSize: 12, color: BrandColors.secondaryDark, fontWeight: '600' },
  removeCouponBtnWrap: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: 'rgba(239, 68, 68, 0.1)', borderRadius: 8 },
  removeCouponBtn: { color: '#EF4444', fontWeight: '800', fontSize: 11 },

  launchOffer: { backgroundColor: BrandColors.background, borderRadius: 12, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: BrandColors.primaryLight },
  launchOfferTitle: { color: BrandColors.primaryDark, fontSize: 12, fontWeight: '900', marginBottom: 2 },
  launchOfferText: { color: BrandColors.textSecondary, fontSize: 12, fontWeight: '600' },
  billRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 11 },
  billLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  billLabel: { fontSize: 13.5, color: BrandColors.textSecondary, fontWeight: '500' },
  billValue: { fontSize: 13.5, color: BrandColors.text, fontWeight: '700' },
  strikePrice: { fontSize: 12, color: BrandColors.textMuted, textDecorationLine: 'line-through' },
  freeGreenText: { fontSize: 13, fontWeight: '800', color: BrandColors.secondaryDark },
  billLabelDiscount: { fontSize: 13.5, color: BrandColors.secondaryDark, fontWeight: '700' },
  billValueDiscount: { fontSize: 13.5, color: BrandColors.secondaryDark, fontWeight: '800' },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: BrandColors.backgroundMuted, marginTop: 4, paddingTop: 12 },
  totalLabel: { fontSize: 16, color: BrandColors.text, fontWeight: '800' },
  totalValue: { fontSize: 17, color: BrandColors.text, fontWeight: '900' },
  savingsBanner: {
    marginTop: 14,
    backgroundColor: BrandColors.secondaryLight,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: BrandColors.secondaryBorder,
  },
  savingsTitle: { fontSize: 13, fontWeight: '800', color: BrandColors.secondaryDark },
  savingsSub: { fontSize: 11, color: BrandColors.secondaryDark, marginTop: 1 },
  savingsAmount: { fontSize: 15, fontWeight: '900', color: BrandColors.secondaryDark },

  instructionsGrid: { flexDirection: 'row', gap: 8 },
  instructionTile: {
    flex: 1,
    backgroundColor: BrandColors.background,
    borderRadius: 14,
    padding: 11,
    borderWidth: 1,
    borderColor: BrandColors.border,
    justifyContent: 'space-between',
    minHeight: 74,
  },
  instructionTileActive: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.primaryLight,
  },
  instructionTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  instructionText: { fontSize: 12, fontWeight: '600', color: BrandColors.textSecondary, lineHeight: 16 },
  instructionTextActive: { color: BrandColors.primaryDark, fontWeight: '800' },

  tipHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  tipSub: { fontSize: 12, color: BrandColors.textMuted, lineHeight: 17, marginTop: -6 },
  tipRiderBadge: { width: 52, height: 52, borderRadius: 16, backgroundColor: BrandColors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  tipChipsRow: { flexDirection: 'row', gap: 8 },
  tipChip: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
  },
  tipChipActive: { borderColor: BrandColors.primary, backgroundColor: BrandColors.primaryLight },
  tipChipText: { fontSize: 13, fontWeight: '700', color: BrandColors.text },
  tipChipTextActive: { color: BrandColors.primaryDark, fontWeight: '800' },
  customTipRow: { marginTop: 10 },
  customTipInput: { height: 42, backgroundColor: BrandColors.background, borderRadius: 12, borderWidth: 1, borderColor: BrandColors.border, paddingHorizontal: 14, fontSize: 14, fontWeight: '700', color: BrandColors.text },

  policyTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.text, marginBottom: 4 },
  policyText: { fontSize: 12, color: BrandColors.textMuted, lineHeight: 18 },

  codRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: BrandColors.background, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: BrandColors.border },
  radioSelected: { borderColor: BrandColors.primary, backgroundColor: BrandColors.primaryLight },
  paymentIconWrap: { width: 44, height: 44, borderRadius: 12, backgroundColor: BrandColors.surface, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  paymentTextWrap: { flex: 1 },
  codText: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginBottom: 2 },
  paymentSub: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '500' },
  radioActive: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: BrandColors.primary, alignItems: 'center', justifyContent: 'center' },
  radioInactive: { borderColor: BrandColors.border },
  radioInner: { width: 11, height: 11, borderRadius: 5.5, backgroundColor: BrandColors.primary },

  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 12,
  },
  footerAddressBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
    gap: 10,
  },
  footerAddrLeft: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  footerAddrTitle: { fontSize: 13, fontWeight: '800', color: BrandColors.text },
  footerAddrSub: { fontSize: 11.5, color: BrandColors.textMuted, marginTop: 1 },
  footerActionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  payUsingBtn: {
    width: '38%',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  payUsingTop: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
  payUsingLabel: { fontSize: 10, fontWeight: '800', color: BrandColors.textMuted, letterSpacing: 0.4 },
  payUsingValue: { fontSize: 12.5, fontWeight: '800', color: BrandColors.text },
  checkoutBtn: {
    flex: 1,
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 6,
  },
  disabledBtn: { opacity: 0.7 },
  checkoutTotal: { color: BrandColors.surface, fontSize: 16, fontWeight: '900' },
  checkoutSub: { color: BrandColors.primaryLight, fontSize: 10, fontWeight: '800', marginTop: 1 },
  checkoutText: { color: BrandColors.surface, fontSize: 16, fontWeight: '900' },
});
