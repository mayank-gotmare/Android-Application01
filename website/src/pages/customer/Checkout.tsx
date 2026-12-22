import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { useCartStore } from '../../store/cartStore';
import { useActiveOrderStore } from '../../store/activeOrderStore';
import { popup, toast } from '../../store/popupStore';
import api from '../../api/axios';
import Header from '../../components/customer/Header';
import LocationModal from '../../components/customer/LocationModal';
import { useLocationStore, findMatchingWebAddress, SAKOLI_COORDS } from '../../store/locationStore';
import { detectBrowserAddressViaGps, lookupIndianPincodeAddress } from '../../lib/geocode';
import { CreditCard, Banknote, MapPin, Receipt, CheckCircle, Tag, Wallet, Landmark, Plus, Check } from 'lucide-react';

interface CheckoutAddress {
  id: string;
  label: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
  latitude?: number;
  longitude?: number;
  is_default?: boolean;
}

interface CheckoutProfile {
  phone?: string;
  email?: string;
}

interface LaunchSettings {
  onlinePaymentEnabled?: boolean;
  freeDeliveryEnabled?: boolean;
  deliveryCharge?: number;
  launchDayActive?: boolean;
}

interface RazorpayResponse {
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
}

interface RazorpayFailureEvent {
  error?: {
    description?: string;
  };
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): {
    on: (event: string, cb: (res: RazorpayFailureEvent) => void) => void;
    open: () => void;
  };
}

function flattenCustomizations(customizations?: string[] | Record<string, string[]>): string[] | undefined {
  if (!customizations) return undefined;
  const ids = Array.isArray(customizations)
    ? customizations
    : Object.values(customizations).flat();
  const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  return uniqueIds.length > 0 ? uniqueIds : undefined;
}

function extractErrorMessage(err: unknown, fallback: string): string {
  if (isAxiosError<{ error?: { message?: string } }>(err)) {
    return err.response?.data?.error?.message || fallback;
  }
  return fallback;
}

async function geocodeAddress(addressLine: string, city: string, state: string, pincode: string) {
  const query = [addressLine, city, state, pincode].filter(Boolean).join(', ');
  if (!query) return { latitude: 0, longitude: 0 };

  try {
    const response = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`, {
      headers: { 'Accept-Language': 'en' },
    });
    const results = await response.json();
    if (!results[0]) return { latitude: 0, longitude: 0 };
    return { latitude: Number(results[0].lat), longitude: Number(results[0].lon) };
  } catch {
    return { latitude: 0, longitude: 0 };
  }
}

export default function Checkout() {
  const navigate = useNavigate();
  const cart = useCartStore();
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Checkout State
  const [paymentMethod, setPaymentMethod] = useState<'cod' | 'card' | 'upi' | 'net_banking' | 'wallet'>('cod');
  const [couponCode, setCouponCode] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<{ code: string; discountAmount: number } | null>(null);
  const [couponError, setCouponError] = useState('');
  
  const [orderPlaced, setOrderPlaced] = useState(false);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);

  const [addresses, setAddresses] = useState<CheckoutAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showAddAddressForm, setShowAddAddressForm] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [newAddress, setNewAddress] = useState({
    label: 'Home', address_line: '', city: '', state: '', pincode: '', latitude: 0, longitude: 0, is_default: true
  });
  const [isAddressConfirmed, setIsAddressConfirmed] = useState(false);
  
  const [profile, setProfile] = useState<CheckoutProfile | null>(null);
  const [launchSettings, setLaunchSettings] = useState<LaunchSettings | null>(null);

  const lastSyncedSigRef = useRef<string | null>(null);
  const suppressNextAutoSyncRef = useRef(false);
  const isSyncingRef = useRef(false);
  const {
    coords: locCoords,
    fullAddress: locFullAddress,
    shortName: locShortName,
    city: locCity,
    pincode: locPincode,
    selectedZone: locZone,
    setDetectedAddress,
  } = useLocationStore();

  const locationSignature = [
    locPincode || '',
    locCity || '',
    locShortName || '',
    locFullAddress || '',
    locZone?.id || '',
    locCoords ? `${locCoords.latitude.toFixed(4)},${locCoords.longitude.toFixed(4)}` : '',
  ].join('|');

  const fetchProfile = async () => {
    try {
      const res = await api.get('/customer/profile');
      setProfile(res.data.data);
    } catch (err) {
      console.error('Failed to load profile', err);
    }
  };

  const syncCheckoutAddressesWithLocation = useCallback(async (forceCreate = false) => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      const res = await api.get('/customer/addresses');
      const data: CheckoutAddress[] = Array.isArray(res.data?.data) ? res.data.data : [];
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
        if (data.length > 0 && !selectedAddressId) {
          const def = data.find((a) => a.is_default) || data[0];
          setSelectedAddressId(def.id);
          setIsAddressConfirmed(true);
        }
        return;
      }

      const matched = hasLocationSelection
        ? findMatchingWebAddress(data, {
            pincode: loc.pincode,
            addressLine: loc.fullAddress,
            shortName: loc.shortName,
            coords: loc.coords,
          })
        : null;

      if (matched) {
        setSelectedAddressId(matched.id);
        setIsAddressConfirmed(true);
        lastSyncedSigRef.current = sig;
        if (!matched.is_default) {
          api.patch(`/customer/addresses/${matched.id}/default`).catch(() => undefined);
        }
        return;
      }

      if (hasLocationSelection && (forceCreate || data.length === 0 || lastSyncedSigRef.current !== sig)) {
        const createRes = await api.post('/customer/addresses', {
          label: 'home',
          address_line: loc.fullAddress || loc.shortName || loc.selectedZone?.name || 'Selected Delivery Location',
          city: loc.city || 'Sakoli',
          state: loc.stateName || 'Maharashtra',
          pincode: loc.pincode || '441802',
          latitude: loc.coords?.latitude || 0,
          longitude: loc.coords?.longitude || 0,
          is_default: true,
        });
        const created = createRes.data?.data as CheckoutAddress | undefined;
        if (created?.id) {
          setAddresses((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
          setSelectedAddressId(created.id);
          setIsAddressConfirmed(true);
          lastSyncedSigRef.current = sig;
          return;
        }
      }

      if (data.length > 0) {
        const defaultAddr = data.find((a) => a.is_default) || data[0];
        setSelectedAddressId(defaultAddr.id);
        setIsAddressConfirmed(true);
        lastSyncedSigRef.current = sig;
      }
    } catch (err) {
      console.error('Failed to sync checkout addresses', err);
    } finally {
      isSyncingRef.current = false;
    }
  }, [selectedAddressId]);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void fetchProfile();
        api.get('/orders/checkout-config').then(res => setLaunchSettings(res.data.data)).catch(() => undefined);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void syncCheckoutAddressesWithLocation();
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [locationSignature, syncCheckoutAddressesWithLocation]);

  const rawTotals = cart.getTotals();
  const resolvedDeliveryFee = launchSettings?.freeDeliveryEnabled
    ? 0
    : (typeof launchSettings?.deliveryCharge === 'number' && rawTotals.itemSubtotal > 0
      ? launchSettings.deliveryCharge
      : rawTotals.deliveryFee);
  const totals = {
    ...rawTotals,
    deliveryFee: resolvedDeliveryFee,
    totalAmount: rawTotals.itemSubtotal + resolvedDeliveryFee + rawTotals.platformFee + rawTotals.taxAmount,
  };
  const grandTotal = Math.max(0, totals.totalAmount - (appliedCoupon?.discountAmount || 0));

  const handleAddAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const coordinates = newAddress.latitude === 0 && newAddress.longitude === 0
        ? await geocodeAddress(newAddress.address_line, newAddress.city, newAddress.state, newAddress.pincode)
        : { latitude: newAddress.latitude, longitude: newAddress.longitude };
      const { data } = await api.post('/customer/addresses', { ...newAddress, ...coordinates });
      const address = data.data as CheckoutAddress;
      setAddresses(prev => [address, ...prev]);
      setSelectedAddressId(address.id);
      setIsAddressConfirmed(false);
      setShowAddAddressForm(false);
      setNewAddress({ label: 'Home', address_line: '', city: '', state: '', pincode: '', latitude: 0, longitude: 0, is_default: true });
      toast.success('Delivery address saved');
    } catch (err: unknown) {
      setError(extractErrorMessage(err, 'Failed to add delivery address'));
    }
  };

  const handleUseCurrentLocation = async () => {
    setError(null);
    setIsLocating(true);
    try {
      const gpsRes = await detectBrowserAddressViaGps();
      if (gpsRes.ok && gpsRes.address) {
        useLocationStore.getState().setDetectedAddress(gpsRes.address);
        await syncCheckoutAddressesWithLocation(true);
        toast.success('Delivery address updated to live GPS location');
      } else {
        setShowAddressModal(true);
        setShowAddAddressForm(true);
        setError(gpsRes.error || 'Could not determine your live GPS address. Try entering your 6-digit pincode.');
      }
    } finally {
      setIsLocating(false);
    }
  };

  const handleApplyPincodeInForm = async () => {
    const res = await lookupIndianPincodeAddress(newAddress.pincode);
    if (res.ok && res.address) {
      setNewAddress((prev) => ({
        ...prev,
        address_line: prev.address_line || res.address!.displayName,
        city: res.address!.city || prev.city,
        state: res.address!.state || prev.state || 'Maharashtra',
        pincode: res.address!.pincode || prev.pincode,
        latitude: res.address!.latitude,
        longitude: res.address!.longitude,
      }));
      toast.success(`Resolved pincode ${res.address.pincode}`);
    } else {
      toast.error(res.error || 'Enter a valid 6-digit pincode');
    }
  };

  const handleApplyCoupon = async () => {
    if (!couponCode) return;
    setCouponError('');
    try {
      const { data } = await api.post('/orders/validate-coupon', {
        code: couponCode,
        restaurant_id: cart.restaurantId,
        item_subtotal: totals.itemSubtotal
      });
      if (data.success) {
        setAppliedCoupon({ code: data.data.code, discountAmount: data.data.discount_amount });
        toast.success(`Coupon "${data.data.code}" applied!`);
      } else {
        setCouponError('Invalid coupon code');
      }
    } catch (err: unknown) {
      setCouponError(extractErrorMessage(err, 'Failed to validate coupon'));
    }
  };

  const handlePlaceOrder = async () => {
    if (cart.items.length === 0 || !cart.restaurantId) {
      setError('Your cart is empty');
      return;
    }
    setLoading(true);
    setError(null);
    const idempotencyKey = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      
    if (!selectedAddressId) {
      setError('Please select a delivery address.');
      setLoading(false);
      return;
    }

    if (!isAddressConfirmed) {
      setError('Please confirm your delivery address before placing the order.');
      setLoading(false);
      return;
    }

    try {
      const normalizedItems = cart.items.map(i => ({
        menu_item_id: i.menu_item_id,
        name: i.name,
        quantity: i.quantity,
        price: i.price,
        customizations: flattenCustomizations(i.customizations),
      }));

      let quoteId: string | undefined;
      let quoteSignature: string | undefined;
      try {
        const quoteRes = await api.post('/cart/price', {
          restaurant_id: cart.restaurantId,
          items: normalizedItems,
          address_id: selectedAddressId,
          coupon_code: appliedCoupon ? appliedCoupon.code : undefined,
        });
        if (quoteRes.data?.success && quoteRes.data.data?.quote_id) {
          quoteId = quoteRes.data.data.quote_id;
          quoteSignature = quoteRes.data.data.quote_signature;
        }
      } catch {
        // Fallback to server-side order pricing if quote endpoint is unreachable
      }

      const { data } = await api.post(
        '/orders',
        {
          restaurant_id: cart.restaurantId,
          delivery_address_id: selectedAddressId,
          items: normalizedItems,
          payment_method: paymentMethod,
          idempotency_key: idempotencyKey,
          quote_id: quoteId,
          quote_signature: quoteSignature,
          special_instructions: '',
          coupon_code: appliedCoupon ? appliedCoupon.code : undefined,
          confirm_address: isAddressConfirmed,
        },
        {
          headers: { 'Idempotency-Key': idempotencyKey },
        }
      );

      if (data.success) {
        if (data.data.razorpay_order_id) {
          const markUnpaidOrderFailed = (reason: string) => {
            if (!data?.data?.id) return;
            void api.post(`/orders/${data.data.id}/payment-failed`, { reason }).catch(() => undefined);
          };

          const RazorpaySDK = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
          if (!RazorpaySDK) {
            markUnpaidOrderFailed('Razorpay web SDK failed to load');
            setError('Payment gateway failed to load. Please refresh or use Cash on Delivery.');
            setLoading(false);
            return;
          }

          // Real Razorpay flow
          const options = {
            key: data.data.razorpay_key_id || import.meta.env.VITE_RAZORPAY_KEY_ID,
            amount: Math.round(Number(data.data.total_amount || 0) * 100),
            currency: 'INR',
            name: 'Tastifyy',
            description: 'Food Order',
            order_id: data.data.razorpay_order_id,
            prefill: {
              contact: profile?.phone || '',
              email: profile?.email || '',
              method: paymentMethod === 'upi' ? 'upi' : undefined
            },
            handler: async function (response: RazorpayResponse) {
              if (
                !response?.razorpay_payment_id ||
                !response?.razorpay_order_id ||
                !response?.razorpay_signature ||
                response.razorpay_order_id !== data.data.razorpay_order_id
              ) {
                const msg = 'Transaction unsuccessful. Incomplete payment response returned.';
                markUnpaidOrderFailed(msg);
                setError(msg);
                setLoading(false);
                popup.error('Transaction Unsuccessful', msg);
                return;
              }

              try {
                setLoading(true);
                const verifyRes = await api.post('/orders/verify-payment', {
                  razorpay_order_id: response.razorpay_order_id,
                  razorpay_payment_id: response.razorpay_payment_id,
                  razorpay_signature: response.razorpay_signature
                });

                const verifiedData = verifyRes.data?.data;
                const isConfirmed =
                  verifyRes.data?.success === true &&
                  verifiedData?.payment_status !== 'failed' &&
                  verifiedData?.status !== 'cancelled';

                if (isConfirmed) {
                  cart.clearCart();
                  useActiveOrderStore.getState().setActiveOrder(
                    verifiedData || { ...data.data, status: 'restaurant_confirmed', payment_status: 'success' },
                    true
                  );
                  setPlacedOrderId(data.data.id);
                  setOrderPlaced(true);
                } else {
                  const msg = 'Payment was not confirmed by server. Please try again.';
                  markUnpaidOrderFailed(msg);
                  setError(msg);
                  popup.error('Transaction Unsuccessful', msg);
                }
              } catch (verifyErr: unknown) {
                const msg = extractErrorMessage(verifyErr, 'Payment verification failed');
                markUnpaidOrderFailed(msg);
                setError(msg);
                popup.error('Transaction Unsuccessful', msg);
              } finally {
                setLoading(false);
              }
            },
            theme: { color: '#FF7900' },
            modal: {
              ondismiss: function() {
                const msg = 'Transaction unsuccessful. Payment was cancelled. Please try again or choose Cash on Delivery.';
                markUnpaidOrderFailed('Customer dismissed Razorpay modal');
                setError(msg);
                popup.error('Transaction Unsuccessful', 'Payment was cancelled. You can retry payment or switch to Cash on Delivery.');
                setLoading(false);
              }
            }
          };
          const rzp = new RazorpaySDK(options);
          rzp.on('payment.failed', function (response: RazorpayFailureEvent) {
            const desc = response?.error?.description;
            const msg = desc && desc !== 'undefined'
              ? `Transaction unsuccessful: ${desc}`
              : 'Transaction unsuccessful. Please try again.';
            markUnpaidOrderFailed(desc || 'Payment failed in Razorpay');
            setError(msg);
            setLoading(false);
            popup.error('Transaction Unsuccessful', msg);
          });
          rzp.open();
        } else if (paymentMethod === 'cod') {
          cart.clearCart();
          useActiveOrderStore.getState().setActiveOrder(data.data, true);
          setPlacedOrderId(data.data.id);
          setOrderPlaced(true);
          setLoading(false);
        } else {
          setError('Failed to initiate payment gateway');
          setLoading(false);
        }
      }
    } catch (err: unknown) {
      const msg = extractErrorMessage(err, 'Failed to place order');
      setError(msg);
      popup.error('Order Failed', msg);
      setLoading(false);
    }
  };

  if (orderPlaced) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col items-center justify-center p-4 text-center font-sans">
        <div className="w-24 h-24 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-6 shadow-sm border-[6px] border-white">
          <CheckCircle className="w-12 h-12" />
        </div>
        <h1 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Order Confirmed!</h1>
        <p className="text-gray-500 mb-8 max-w-md font-medium text-lg">
          Your order is now being processed. Track its status in real-time.
        </p>
        <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
          <Link 
            to={`/customer/orders/${placedOrderId}`} 
            className="px-8 py-4 bg-brand-primary text-white rounded-xl font-bold shadow-lg shadow-brand-primary/30 hover:bg-brand-secondary transition-all w-full sm:w-auto text-center"
          >
            Track Order Live
          </Link>
          <Link 
            to="/customer/home" 
            className="px-8 py-4 bg-white border border-gray-200 text-gray-700 rounded-xl font-bold hover:bg-gray-50 transition-colors w-full sm:w-auto text-center shadow-sm"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col">
        <Header showSearch={false} />
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div className="text-6xl mb-4">🛒</div>
          <h2 className="text-2xl font-black text-gray-900 mb-2">Your cart is empty</h2>
          <p className="text-gray-500 font-medium mb-8">Looks like you haven't added anything to your cart yet.</p>
          <button onClick={() => navigate('/customer/restaurants')} className="px-8 py-4 bg-brand-primary text-white font-bold rounded-xl shadow-md hover:bg-brand-secondary transition-colors">
            Browse Restaurants
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-brand-light font-sans text-brand-dark flex flex-col pb-32">
      <Header showSearch={false} />
      
      <main className="max-w-5xl mx-auto px-4 sm:px-6 w-full py-8">
        <h1 className="text-2xl font-black text-gray-900 mb-6">Checkout</h1>

        {launchSettings?.launchDayActive && (
          <div className="mb-6 rounded-xl border border-orange-200 bg-orange-50 p-4 text-orange-900">
            <div className="font-black">🎉 LAUNCH DAY OFFER</div>
            <div className="font-bold">FREE DELIVERY TODAY</div>
            <div className="text-sm mt-1">Online Payment: Currently Unavailable · Available Payment: Cash on Delivery</div>
          </div>
        )}
        
        {error && (
          <div className="mb-6 bg-red-50 text-red-600 p-4 rounded-xl border border-red-100 font-bold flex items-center justify-between">
            {error}
            <button onClick={() => setError('')} className="text-red-400 hover:text-red-600">×</button>
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8">
          
          {/* LEFT COLUMN: Address & Items */}
          <div className="flex-1 space-y-6">
            
            {/* Delivery Address */}
            <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100 relative overflow-hidden">
              <div className="absolute top-0 left-0 w-1 h-full bg-brand-primary"></div>
              <div className="flex items-start">
                <div className="bg-orange-50 p-3 rounded-full mr-4 text-brand-primary shrink-0">
                  <MapPin className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center justify-between mb-1">
                    <h2 className="text-xl font-bold text-gray-900">Delivery Address</h2>
                    {addresses.length > 0 && (
                      <button onClick={() => setShowAddressModal(true)} className="text-sm font-bold text-brand-primary hover:underline">Change</button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mb-4">
                    <button
                      type="button"
                      onClick={handleUseCurrentLocation}
                      disabled={isLocating}
                      className="inline-flex items-center gap-2 text-sm font-bold text-brand-primary hover:text-brand-secondary disabled:opacity-60"
                    >
                      <MapPin className="w-4 h-4" />
                      {isLocating ? 'Detecting location...' : 'Use Current GPS Location'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLocationModal(true)}
                      className="inline-flex items-center gap-1.5 text-sm font-bold text-gray-700 hover:text-brand-primary"
                    >
                      Change Area / Pincode
                    </button>
                  </div>
                  {addresses.length > 0 && selectedAddressId ? (() => {
                    const addr = addresses.find(a => a.id === selectedAddressId);
                    if (!addr) return null;
                    return (
                      <>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-xs font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded-md uppercase">{addr.label}</span>
                        </div>
                        <p className="text-gray-600 font-medium leading-relaxed mb-4">
                          {addr.address_line}, {addr.city}, {addr.state} - {addr.pincode}
                        </p>
                        
                        {!isAddressConfirmed ? (
                          <div className="bg-orange-50 border border-orange-100 p-4 rounded-xl mt-4">
                            <h3 className="font-bold text-brand-dark mb-1">📍 Confirm Delivery Address</h3>
                            <p className="text-sm text-gray-600 mb-3">Is this address correct for delivery?</p>
                            <div className="flex gap-3">
                              <button 
                                onClick={() => setIsAddressConfirmed(true)}
                                className="bg-brand-primary text-white text-sm font-bold px-4 py-2 rounded-lg hover:bg-brand-secondary transition-colors"
                              >
                                Confirm Address
                              </button>
                              <button 
                                onClick={() => {
                                  setIsAddressConfirmed(false);
                                  setShowAddressModal(true);
                                }}
                                className="bg-white border border-gray-200 text-gray-700 text-sm font-bold px-4 py-2 rounded-lg hover:bg-gray-50 transition-colors"
                              >
                                Edit Address
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-green-600 font-bold text-sm mt-2 bg-green-50 p-2 rounded-lg inline-flex">
                            <Check className="w-4 h-4" /> Address Confirmed
                          </div>
                        )}
                      </>
                    );
                  })() : (
                    <div className="mt-3">
                      <p className="text-red-500 font-medium text-sm mb-3">No delivery address found.</p>
                      <button onClick={() => { setShowAddressModal(true); setShowAddAddressForm(true); }} className="inline-flex items-center gap-2 text-sm font-bold text-white bg-brand-primary px-4 py-2 rounded-lg hover:bg-brand-secondary transition-colors">
                        <Plus className="w-4 h-4" /> Add Address
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Order Items */}
            <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100">
              <h2 className="text-lg font-bold text-gray-900 mb-4 flex items-center">
                <Receipt className="w-5 h-5 mr-3 text-brand-primary" />
                Order Items
              </h2>
              <div className="space-y-5">
                {cart.items.map((item) => (
                  <div key={item.menu_item_id} className="flex justify-between items-start group">
                    <div className="flex items-start gap-4">
                      <div className="flex flex-col items-center gap-1">
                        <div className="w-20 h-9 rounded-lg bg-white border border-gray-200 flex items-center justify-between font-bold text-brand-primary shrink-0 overflow-hidden shadow-sm">
                          <button onClick={() => cart.updateQuantity(item.menu_item_id, item.quantity - 1)} className="w-1/3 h-full flex items-center justify-center hover:bg-gray-50 transition-colors text-gray-500">
                            -
                          </button>
                          <span className="text-sm">{item.quantity}</span>
                          <button onClick={() => cart.updateQuantity(item.menu_item_id, item.quantity + 1)} className="w-1/3 h-full flex items-center justify-center hover:bg-gray-50 transition-colors text-gray-500">
                            +
                          </button>
                        </div>
                        <button onClick={() => cart.removeItem(item.menu_item_id)} className="text-[10px] text-gray-400 hover:text-red-500 font-bold uppercase underline decoration-gray-300 underline-offset-2">Remove</button>
                      </div>
                      <div>
                        <h4 className="font-bold text-gray-900 text-lg group-hover:text-brand-primary transition-colors">{item.name}</h4>
                        <p className="text-gray-500 font-medium mt-1">₹{item.price} each</p>
                      </div>
                    </div>
                    <span className="font-bold text-gray-900 text-lg">₹{item.price * item.quantity}</span>
                  </div>
                ))}
              </div>
              <div className="mt-8 pt-6 border-t border-dashed border-gray-200">
                <button onClick={() => navigate(-1)} className="text-brand-primary font-bold hover:underline flex items-center">
                  + Add more items
                </button>
              </div>
            </div>

          </div>

          {/* RIGHT COLUMN: Bill Summary & Payment */}
          <div className="w-full lg:w-[420px] space-y-6 lg:sticky lg:top-24 lg:self-start">
            
            {/* Coupons */}
            <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100">
              <h2 className="text-base font-bold text-gray-900 mb-4 flex items-center">
                <Tag className="w-5 h-5 mr-3 text-brand-primary" />
                Coupons & Offers
              </h2>
              {appliedCoupon ? (
                <div className="flex items-center justify-between bg-green-50 border border-green-200 p-4 rounded-xl">
                  <div>
                    <div className="font-bold text-green-800 uppercase tracking-wide">"{appliedCoupon.code}" APPLIED</div>
                    <div className="text-green-600 text-sm font-medium mt-0.5">You saved ₹{appliedCoupon.discountAmount.toFixed(2)}</div>
                  </div>
                  <button onClick={() => setAppliedCoupon(null)} className="text-red-500 hover:text-red-700 font-bold text-sm">
                    REMOVE
                  </button>
                </div>
              ) : (
                <div className="flex gap-2 relative">
                  <input
                    type="text"
                    placeholder="Enter coupon code"
                    value={couponCode}
                    onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                    className="flex-1 border border-gray-200 rounded-xl px-4 py-3 bg-gray-50 font-bold text-gray-700 uppercase focus:outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary"
                  />
                  <button 
                    onClick={handleApplyCoupon}
                    className="bg-brand-primary text-white font-bold px-6 py-3 rounded-xl hover:bg-brand-secondary transition-colors"
                  >
                    Apply
                  </button>
                </div>
              )}
              {couponError && <p className="text-red-500 font-medium text-sm mt-2">{couponError}</p>}
            </div>

            {/* Bill Summary */}
            <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100">
              <h2 className="text-base font-bold text-gray-900 mb-4">Bill Summary</h2>
              
              <div className="space-y-3 font-medium text-gray-600">
                <div className="flex justify-between">
                  <span>Item Total</span>
                  <span className="text-gray-900">₹{totals.itemSubtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery Fee</span>
                  <span className="text-gray-900">₹{totals.deliveryFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Platform Fee</span>
                  <span className="text-gray-900">₹{totals.platformFee.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Taxes (2%)</span>
                  <span className="text-gray-900">₹{totals.taxAmount.toFixed(2)}</span>
                </div>
                {appliedCoupon && (
                  <div className="flex justify-between text-green-600 font-bold">
                    <span>Discount ({appliedCoupon.code})</span>
                    <span>-₹{appliedCoupon.discountAmount.toFixed(2)}</span>
                  </div>
                )}
                <div className="pt-4 mt-4 border-t border-gray-100 flex justify-between items-end">
                  <div>
                    <div className="text-xl font-black text-gray-900">To Pay</div>
                  </div>
                  <div className="text-2xl font-black text-brand-dark">₹{grandTotal.toFixed(2)}</div>
                </div>
              </div>
            </div>

            {/* Payment Options */}
            <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100 mb-32 lg:mb-0">
              <h2 className="text-base font-bold text-gray-900 mb-4">Payment Method</h2>
              <div className="space-y-3">
                {[
                  { id: 'cod', icon: <Banknote />, label: 'Cash on Delivery', desc: 'Pay when your order arrives' },
                  { id: 'upi', icon: <img src="https://upload.wikimedia.org/wikipedia/commons/e/e1/UPI-Logo-vector.svg" className="h-5 w-auto" alt="UPI" />, label: 'UPI', desc: 'Google Pay, PhonePe, Paytm' },
                  { id: 'card', icon: <CreditCard />, label: 'Credit / Debit Card', desc: 'Visa, Mastercard, RuPay' },
                  { id: 'net_banking', icon: <Landmark />, label: 'Net Banking', desc: 'All Indian banks supported' },
                  { id: 'wallet', icon: <Wallet />, label: 'Wallets', desc: 'Paytm, Amazon Pay, Mobikwik' }
                ].filter(method => method.id === 'cod' || launchSettings?.onlinePaymentEnabled !== false).map((method) => (
                  <label 
                    key={method.id} 
                    className={`flex items-center p-4 border-2 rounded-2xl cursor-pointer transition-all ${
                      paymentMethod === method.id 
                        ? 'border-brand-primary bg-orange-50/50' 
                        : 'border-gray-100 hover:border-brand-primary/30 hover:bg-gray-50'
                    }`}
                  >
                    <input 
                      type="radio" 
                      name="payment" 
                      value={method.id} 
                      checked={paymentMethod === method.id} 
                      onChange={() => setPaymentMethod(method.id as 'cod' | 'card' | 'upi' | 'net_banking' | 'wallet')}
                      className="w-5 h-5 text-brand-primary border-gray-300 focus:ring-brand-primary shrink-0" 
                    />
                    <div className="ml-4 flex items-center justify-center text-gray-600 w-6">
                      {method.icon}
                    </div>
                    <div className="ml-4">
                      <div className={`font-bold ${paymentMethod === method.id ? 'text-gray-900' : 'text-gray-700'}`}>{method.label}</div>
                      <div className="text-xs text-gray-500 font-medium mt-0.5">{method.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

          </div>
        </div>
      </main>

      {/* Floating Action Mobile/Desktop */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-gray-200 shadow-[0_-10px_20px_-10px_rgba(0,0,0,0.05)]">
        <div className="max-w-5xl mx-auto px-4 py-3 flex flex-row items-center justify-between gap-4">
          <div className="flex flex-col text-left">
            <span className="text-gray-500 font-bold text-[10px] uppercase tracking-wider">Amount to Pay</span>
            <span className="text-lg font-black text-gray-900">₹{grandTotal.toFixed(2)}</span>
          </div>
          <button 
            onClick={handlePlaceOrder}
            disabled={loading}
            className="flex-1 max-w-[200px] bg-brand-primary text-white px-6 py-3 rounded-lg font-bold text-sm shadow-lg shadow-brand-primary/20 hover:bg-brand-secondary transition-all active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
          >
            {loading ? (
              <span className="flex items-center gap-2">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                Processing...
              </span>
            ) : (
              'Place Order'
            )}
          </button>
        </div>
      </div>

      {/* Address Selection Modal */}
      {showAddressModal && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-gray-100 flex justify-between items-center">
              <h3 className="text-xl font-bold text-gray-900">Select Delivery Address</h3>
              <button onClick={() => setShowAddressModal(false)} className="text-gray-400 hover:text-gray-600 font-bold text-xl leading-none">&times;</button>
            </div>
            <div className="p-4 max-h-[60vh] overflow-y-auto bg-gray-50/50 space-y-3">
              {showAddAddressForm ? (
                <form onSubmit={handleAddAddress} className="bg-white rounded-2xl border border-brand-primary/20 p-4 space-y-3">
                  <div className="flex justify-between items-center">
                    <h4 className="font-bold text-gray-900">Add delivery address</h4>
                    {addresses.length > 0 && <button type="button" onClick={() => setShowAddAddressForm(false)} className="text-gray-400 text-xl">&times;</button>}
                  </div>
                  <select value={newAddress.label} onChange={e => setNewAddress({ ...newAddress, label: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2">
                    <option>Home</option><option>Work</option><option>Other</option>
                  </select>
                  <input required placeholder="Address line" value={newAddress.address_line} onChange={e => setNewAddress({ ...newAddress, address_line: e.target.value })} className="w-full border border-gray-200 rounded-xl px-3 py-2" />
                  <div className="grid grid-cols-2 gap-2">
                    <input required placeholder="City" value={newAddress.city} onChange={e => setNewAddress({ ...newAddress, city: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2" />
                    <input required placeholder="State" value={newAddress.state} onChange={e => setNewAddress({ ...newAddress, state: e.target.value })} className="border border-gray-200 rounded-xl px-3 py-2" />
                  </div>
                  <div className="flex gap-2">
                    <input required placeholder="Pincode" maxLength={6} value={newAddress.pincode} onChange={e => setNewAddress({ ...newAddress, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="flex-1 border border-gray-200 rounded-xl px-3 py-2" />
                    <button type="button" onClick={handleApplyPincodeInForm} className="px-3 py-2 rounded-xl bg-brand-primary text-white text-xs font-bold hover:bg-brand-secondary shrink-0">
                      Apply Pin
                    </button>
                  </div>
                  <button type="submit" className="w-full py-3 rounded-xl bg-brand-primary text-white font-bold">Save Address</button>
                </form>
              ) : addresses.map((address) => (
                <div 
                  key={address.id} 
                  onClick={() => { 
                    setSelectedAddressId(address.id); 
                    setIsAddressConfirmed(true);
                    suppressNextAutoSyncRef.current = true;
                    const lat = Number(address.latitude);
                    const lng = Number(address.longitude);
                    const valid = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
                    setDetectedAddress({
                      displayName: [address.address_line, address.city, address.state, address.pincode].filter(Boolean).join(', '),
                      shortName: String(address.address_line || address.city || 'Saved').split(',')[0].trim(),
                      city: address.city || 'Sakoli',
                      state: address.state || 'Maharashtra',
                      pincode: address.pincode || '',
                      latitude: valid ? lat : SAKOLI_COORDS.latitude,
                      longitude: valid ? lng : SAKOLI_COORDS.longitude,
                    });
                    api.patch(`/customer/addresses/${address.id}/default`).catch(() => undefined);
                    setShowAddressModal(false); 
                  }}
                  className={`p-4 rounded-2xl border-2 cursor-pointer transition-all ${selectedAddressId === address.id ? 'border-brand-primary bg-orange-50/30' : 'border-gray-100 bg-white hover:border-brand-primary/30'}`}
                >
                  <div className="flex justify-between items-start mb-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-gray-900 bg-gray-100 px-2 py-0.5 rounded uppercase text-[10px] tracking-wider">{address.label}</span>
                      {address.is_default && <span className="text-[10px] font-bold text-white bg-green-500 px-2 py-0.5 rounded uppercase tracking-wider">Default</span>}
                    </div>
                    {selectedAddressId === address.id && <Check className="w-5 h-5 text-brand-primary" />}
                  </div>
                  <p className="text-gray-600 font-medium text-sm leading-relaxed mt-2 pr-4">
                    {address.address_line}, {address.city}, {address.state} - {address.pincode}
                  </p>
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-gray-100 bg-white">
                  <button onClick={() => setShowAddAddressForm(true)} className="flex items-center justify-center gap-2 w-full py-3 rounded-xl font-bold text-brand-primary border-2 border-brand-primary/20 hover:bg-orange-50 transition-colors">
                <Plus className="w-5 h-5" /> Add New Address
              </button>
            </div>
          </div>
        </div>
      )}

      <LocationModal
        isOpen={showLocationModal}
        onClose={() => setShowLocationModal(false)}
      />
    </div>
  );
}
