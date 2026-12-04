import { useState, useEffect } from 'react';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import socketService from '../../api/socket';
import { MapPin, Phone, Package, CheckCircle, Navigation, Loader2, ShieldCheck, KeyRound, IndianRupee } from 'lucide-react';
import StatusBadge from '../../components/ui/StatusBadge';
import { popup, toast } from '../../store/popupStore';
import {
  detectBrowserAddressViaGps,
  lookupIndianPincodeAddress,
} from '../../lib/geocode';

export default function DeliveryDashboard() {
  const { user } = useAuthStore();
  const [isOnline, setIsOnline] = useState(false);
  const [stats, setStats] = useState({ today_deliveries: 0, today_earnings: 0 });
  const [availableOrders, setAvailableOrders] = useState<any[]>([]);
  const [activeOrder, setActiveOrder] = useState<any>(null);
  const [riderCoords, setRiderCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationLabel, setLocationLabel] = useState('');
  const [pincodeInput, setPincodeInput] = useState('');
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'available' | 'active'>('available');
  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otp, setOtp] = useState('');
  const [verifiedPaymentInfo, setVerifiedPaymentInfo] = useState<{
    codRequired: boolean;
    totalAmount: number;
    paymentMethod: string;
  } | null>(null);

  const fetchData = async () => {
    try {
      const [dashRes, activeRes, availableRes] = await Promise.all([
        api.get('/delivery/dashboard'),
        api.get('/delivery/orders/active'),
        api.get('/delivery/orders/available')
      ]);

      if (dashRes.data.success) {
        setIsOnline(dashRes.data.data.is_online);
        setStats({
          today_deliveries: dashRes.data.data.today_deliveries,
          today_earnings: dashRes.data.data.today_earnings
        });
        const lat = Number(dashRes.data.data.current_latitude);
        const lng = Number(dashRes.data.data.current_longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
          setRiderCoords(prev => prev ?? { latitude: lat, longitude: lng });
        }
      }

      if (activeRes.data.success && activeRes.data.data) {
        setActiveOrder(activeRes.data.data);
        setActiveTab('active');
      } else {
        setActiveOrder(null);
      }

      if (availableRes.data.success) {
        setAvailableOrders(availableRes.data.data);
      }
    } catch (err) {
      console.error('Failed to fetch dashboard data', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 15000); // refresh every 15s

    socketService.setReconnectCallback(fetchData);

    const socket = socketService.getSocket();
    const handleAssigned = () => {
      setActiveTab('active');
      fetchData();
    };
    const handleOrderUpdate = () => {
      fetchData();
    };
    socket?.on('delivery:assigned', handleAssigned);
    socket?.on('order:ready', handleOrderUpdate);
    socket?.on('order:cancelled', handleOrderUpdate);
    socket?.on('order:rejected', handleOrderUpdate);

    return () => {
      clearInterval(interval);
      socket?.off('delivery:assigned', handleAssigned);
      socket?.off('order:ready', handleOrderUpdate);
      socket?.off('order:cancelled', handleOrderUpdate);
      socket?.off('order:rejected', handleOrderUpdate);
      socketService.setReconnectCallback(null as any);
    };
  }, []);

  // Broadcast live rider coordinates while an active order is out_for_delivery
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'out_for_delivery') return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;

    const sendCoords = (pos: GeolocationPosition) => {
      const { latitude: lat, longitude: lng } = pos.coords;
      const socket = socketService.getSocket();
      socket?.emit('update_location', {
        customerId: activeOrder.customer_id,
        orderId: activeOrder.id,
        lat,
        lng,
      });
      api.post('/delivery/location', { latitude: lat, longitude: lng }).catch(() => {});
    };

    const watchId = navigator.geolocation.watchPosition(sendCoords, () => {}, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 10000,
    });

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [activeOrder?.id, activeOrder?.status, activeOrder?.customer_id]);

  const toggleStatus = async () => {
    const newVal = !isOnline;
    try {
      setIsOnline(newVal);
      await api.patch('/delivery/status', { is_online: newVal });
      if (newVal && !riderCoords) {
        void handleSyncGpsLocation();
      }
      fetchData(); // refresh pool
    } catch (err: any) {
      setIsOnline(!newVal); // revert
      popup.error('Status Error', err.response?.data?.error?.message || 'Failed to update online status');
    }
  };

  const applyRiderCoordinates = async (latitude: number, longitude: number, label: string, pin?: string) => {
    await api.post('/delivery/location', { latitude, longitude });
    setRiderCoords({ latitude, longitude });
    setLocationLabel(label);
    if (pin !== undefined) setPincodeInput(pin);
    await fetchData();
  };

  const handleSyncGpsLocation = async () => {
    setLocatingAction('gps');
    try {
      const result = await detectBrowserAddressViaGps();
      if (result.ok && result.address) {
        const addr = result.address;
        const label = addr.pincode ? `${addr.shortName || addr.city} • ${addr.pincode}` : (addr.shortName || addr.city);
        await applyRiderCoordinates(addr.latitude, addr.longitude, label, addr.pincode || '');
        toast.success(`Delivery location synced: ${label}`);
      } else {
        toast.error(result.error || 'Unable to detect GPS location. Enter your pincode instead.');
      }
    } catch (err: any) {
      popup.error('Location Update Failed', err.response?.data?.error?.message || 'Unable to save GPS location');
    } finally {
      setLocatingAction(null);
    }
  };

  const handleApplyPincodeLocation = async () => {
    setLocatingAction('pincode');
    try {
      const result = await lookupIndianPincodeAddress(pincodeInput);
      if (result.ok && result.address) {
        const addr = result.address;
        const label = `${addr.shortName || addr.city} • ${addr.pincode}`;
        await applyRiderCoordinates(addr.latitude, addr.longitude, label, addr.pincode);
        toast.success(`Service area set to ${label}`);
      } else {
        toast.error(result.error || 'Could not resolve this pincode');
      }
    } catch (err: any) {
      popup.error('Location Update Failed', err.response?.data?.error?.message || 'Unable to save pincode location');
    } finally {
      setLocatingAction(null);
    }
  };

  const acceptOrder = async (id: string) => {
    setActionLoading(true);
    try {
      await api.post(`/delivery/orders/${id}/accept`);
      toast.success('Order claimed!');
      await fetchData();
    } catch (err: any) {
      popup.error('Claim Failed', err.response?.data?.error?.message || 'Failed to accept order');
    } finally {
      setActionLoading(false);
    }
  };

  const verifyOtpStep = async () => {
    if (!activeOrder || otp.length !== 4) return;
    setActionLoading(true);
    try {
      const res = await api.post(`/delivery/orders/${activeOrder.id}/verify-otp`, { otp });
      const info = res.data?.data;
      setVerifiedPaymentInfo({
        codRequired: Boolean(info?.cod_payment_required),
        totalAmount: Number(info?.total_amount ?? activeOrder.total_amount ?? 0),
        paymentMethod: info?.payment_method || activeOrder.payment_method || 'cod',
      });
    } catch (err: any) {
      popup.error('OTP Verification Failed', err.response?.data?.error?.message || 'Invalid OTP');
    } finally {
      setActionLoading(false);
    }
  };

  const updateOrderStatus = async (status: string, overrideOtp?: string) => {
    if (!activeOrder) return;
    setActionLoading(true);
    try {
      const payload: any = { status };
      if (overrideOtp) {
        payload.otp = overrideOtp;
        payload.payment_collected = true;
      }
      await api.patch(`/delivery/orders/${activeOrder.id}/status`, payload);
      await fetchData();
      if (status === 'delivered') {
        setShowOtpModal(false);
        setOtp('');
        setVerifiedPaymentInfo(null);
        toast.success('Order marked as delivered!');
      }
    } catch (err: any) {
      popup.error('Update Failed', err.response?.data?.error?.message || 'Failed to update status');
    } finally {
      setActionLoading(false);
    }
  };

  if (loading && !activeOrder && availableOrders.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-20">
      {/* Header & Status */}
      <div className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900">Welcome, {user?.name?.split(' ')[0]}!</h1>
          <p className="text-gray-500 font-medium text-sm mt-1">
            {stats.today_deliveries} deliveries today • ₹{stats.today_earnings.toFixed(2)} earned
          </p>
        </div>
        
        <div className="flex items-center gap-3 bg-gray-50 p-2 pr-4 rounded-xl border border-gray-100">
          <button 
            onClick={toggleStatus}
            className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${isOnline ? 'bg-green-500' : 'bg-gray-300'}`}
          >
            <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${isOnline ? 'translate-x-6' : 'translate-x-1'}`} />
          </button>
          <span className={`font-bold text-sm ${isOnline ? 'text-green-600' : 'text-gray-500'}`}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </div>

      {/* Delivery Service Location & Pincode Picker */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 shadow-sm border border-gray-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-50 text-brand-primary flex items-center justify-center shrink-0">
            <MapPin className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-400">Active Service Location</p>
            <p className="text-sm font-bold text-gray-900">
              {riderCoords
                ? `${locationLabel ? `${locationLabel} • ` : ''}${riderCoords.latitude.toFixed(4)}, ${riderCoords.longitude.toFixed(4)}`
                : 'Location not pinned yet — grant GPS or apply your pincode'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSyncGpsLocation}
            disabled={locatingAction !== null}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary bg-orange-50 hover:bg-orange-100 border border-orange-200 px-3 py-2.5 rounded-xl transition-colors disabled:opacity-60"
          >
            {locatingAction === 'gps' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Navigation className="w-3.5 h-3.5" />
            )}
            {locatingAction === 'gps' ? 'Detecting...' : 'Grant GPS'}
          </button>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              maxLength={6}
              value={pincodeInput}
              onChange={e => setPincodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit Pincode"
              className="w-36 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
            />
            <button
              type="button"
              onClick={handleApplyPincodeLocation}
              disabled={locatingAction !== null}
              className="px-3 py-2 rounded-xl bg-gray-900 hover:bg-black text-white text-xs font-bold transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {locatingAction === 'pincode' ? 'Applying...' : 'Apply Pin'}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 p-1 bg-gray-200/50 rounded-xl w-full max-w-sm">
        <button
          onClick={() => setActiveTab('available')}
          className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'available' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
        >
          Available Pool ({availableOrders.length})
        </button>
        <button
          onClick={() => setActiveTab('active')}
          className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'active' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
        >
          Active Delivery {activeOrder && '🟢'}
        </button>
      </div>

      {/* Content */}
      <div className="mt-6">
        {activeTab === 'available' && (
          <div className="space-y-4">
            {!isOnline ? (
              <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-100">
                <p className="text-gray-500 font-bold">You are offline</p>
                <p className="text-sm text-gray-400 mt-1">Go online to receive delivery requests.</p>
              </div>
            ) : availableOrders.length === 0 ? (
              <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-100">
                <Loader2 className="w-8 h-8 animate-spin text-gray-300 mx-auto mb-3" />
                <p className="text-gray-500 font-bold">Waiting for orders...</p>
                <p className="text-sm text-gray-400 mt-1">Stay in high-demand areas to get more requests.</p>
              </div>
            ) : (
              availableOrders.map(order => (
                <div key={order.id} className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100">
                  <div className="flex justify-between items-start mb-4">
                    <span className="bg-orange-100 text-orange-700 text-xs font-bold px-2.5 py-1 rounded-md">
                      Earn ₹{order.estimated_earnings}
                    </span>
                    <span className="text-xs text-gray-400 font-mono">#{order.id.slice(0,6).toUpperCase()}</span>
                  </div>
                  
                  <div className="space-y-4 mb-5">
                    <div className="flex gap-3">
                      <div className="mt-1"><MapPin className="w-5 h-5 text-gray-400" /></div>
                      <div>
                        <p className="text-xs font-bold text-gray-400 uppercase">Pickup</p>
                        <p className="font-bold text-gray-900">{order.restaurant?.name}</p>
                        <p className="text-sm text-gray-500 line-clamp-1">{order.restaurant?.address_line}, {order.restaurant?.city}</p>
                      </div>
                    </div>
                    
                    <div className="flex gap-3">
                      <div className="mt-1"><Navigation className="w-5 h-5 text-brand-primary" /></div>
                      <div>
                        <p className="text-xs font-bold text-gray-400 uppercase">Dropoff</p>
                        <p className="font-bold text-gray-900">{order.customer?.name}</p>
                        <p className="text-sm text-gray-500">View map on acceptance</p>
                      </div>
                    </div>
                  </div>
                  
                  <button 
                    onClick={() => acceptOrder(order.id)}
                    disabled={actionLoading || !!activeOrder}
                    className="w-full bg-brand-primary hover:bg-brand-secondary text-white font-bold py-3.5 rounded-xl transition-all disabled:opacity-50"
                  >
                    {activeOrder ? 'Finish active order first' : 'Accept Order'}
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'active' && (
          <div>
            {!activeOrder ? (
              <div className="text-center py-12 bg-gray-50 rounded-2xl border border-gray-100">
                <CheckCircle className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                <p className="text-gray-500 font-bold">No active delivery</p>
                <p className="text-sm text-gray-400 mt-1">Check the Available Pool for new orders.</p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-lg border border-brand-primary/20 overflow-hidden">
                <div className="bg-brand-secondary text-white p-5 text-center">
                  <h3 className="font-black text-lg">Current Delivery</h3>
                  <p className="text-white/80 font-mono text-sm mt-1">#{activeOrder.id.slice(0,8).toUpperCase()}</p>
                  <div className="mt-3 inline-block">
                    <StatusBadge status={activeOrder.status} />
                  </div>
                </div>

                <div className="p-6 space-y-6">
                  {/* Restaurant Info */}
                  <div className="border-b border-gray-100 pb-5">
                    <div className="flex gap-3 items-start">
                      <MapPin className="w-6 h-6 text-gray-400 shrink-0 mt-1" />
                      <div className="flex-1">
                        <p className="text-xs font-bold text-brand-primary uppercase tracking-wider mb-1">1. Pickup Location</p>
                        <h4 className="font-black text-lg text-gray-900">{activeOrder.restaurant?.name}</h4>
                        <p className="text-sm text-gray-600 mt-1">{activeOrder.restaurant?.address_line}, {activeOrder.restaurant?.city}</p>
                        <div className="flex gap-2 flex-wrap">
                          {activeOrder.restaurant?.phone && (
                            <a href={`tel:${activeOrder.restaurant.phone}`} className="inline-flex items-center mt-3 text-sm font-bold text-gray-600 bg-gray-100 px-3 py-1.5 rounded-lg hover:bg-gray-200">
                              <Phone className="w-4 h-4 mr-2" /> Call
                            </a>
                          )}
                          {activeOrder.restaurant && (
                            <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activeOrder.restaurant.latitude},${activeOrder.restaurant.longitude}`)}`} target="_blank" rel="noreferrer" className="inline-flex items-center mt-3 text-sm font-bold text-brand-primary bg-brand-primary/10 px-3 py-1.5 rounded-lg hover:bg-brand-primary/20">
                              <MapPin className="w-4 h-4 mr-2" /> Navigate
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Customer Info */}
                  <div className="border-b border-gray-100 pb-5">
                    <div className="flex gap-3 items-start">
                      <Navigation className="w-6 h-6 text-brand-primary shrink-0 mt-1" />
                      <div className="flex-1">
                        <p className="text-xs font-bold text-brand-primary uppercase tracking-wider mb-1">2. Drop-off Location</p>
                        <h4 className="font-black text-lg text-gray-900">{activeOrder.customer?.name}</h4>
                        <p className="text-sm text-gray-600 mt-1">
                          {activeOrder.delivery_address?.address_line || activeOrder.delivery_address?.street_address}
                          {activeOrder.delivery_address?.city && <>, {activeOrder.delivery_address.city}</>}
                          {activeOrder.delivery_address?.apartment && <><br/>{activeOrder.delivery_address.apartment}</>}
                          {activeOrder.delivery_address?.landmark && <><br/><span className="text-gray-400">Landmark: {activeOrder.delivery_address.landmark}</span></>}
                        </p>
                        <div className="flex gap-2 flex-wrap">
                          {activeOrder.customer?.phone && (
                            <a href={`tel:${activeOrder.customer.phone}`} className="inline-flex items-center mt-3 text-sm font-bold text-gray-600 bg-gray-100 px-3 py-1.5 rounded-lg hover:bg-gray-200">
                              <Phone className="w-4 h-4 mr-2" /> Call
                            </a>
                          )}
                          {activeOrder.delivery_address && (
                            <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${activeOrder.delivery_address.latitude},${activeOrder.delivery_address.longitude}`)}`} target="_blank" rel="noreferrer" className="inline-flex items-center mt-3 text-sm font-bold text-brand-primary bg-brand-primary/10 px-3 py-1.5 rounded-lg hover:bg-brand-primary/20">
                              <Navigation className="w-4 h-4 mr-2" /> Navigate
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Order Items */}
                  <div className="pb-2">
                    <h5 className="font-bold text-gray-900 mb-3 flex items-center">
                      <Package className="w-4 h-4 mr-2 text-gray-400" /> Package Contents
                    </h5>
                    <ul className="text-sm text-gray-600 space-y-2">
                      {(activeOrder.items || activeOrder.order_items || []).map((item: any) => (
                        <li key={item.id} className="flex justify-between border-b border-gray-50 pb-2">
                          <span>{item.quantity}x {item.name_snapshot || item.menu_item?.name || item.name || 'Item'}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Action Buttons */}
                  <div className="pt-4 flex flex-col gap-3">
                    {['ready_for_pickup', 'ready', 'rider_assigned'].includes(activeOrder.status) && (
                      <button 
                        onClick={() => updateOrderStatus('picked_up')}
                        disabled={actionLoading}
                        className="w-full bg-brand-primary hover:bg-brand-secondary text-white font-black py-4 rounded-xl text-lg shadow-lg disabled:opacity-50"
                      >
                        {actionLoading ? 'Updating...' : 'Confirm Pickup'}
                      </button>
                    )}

                    {activeOrder.status === 'picked_up' && (
                      <button 
                        onClick={() => updateOrderStatus('out_for_delivery')}
                        disabled={actionLoading}
                        className="w-full bg-brand-primary hover:bg-brand-secondary text-white font-black py-4 rounded-xl text-lg shadow-lg disabled:opacity-50"
                      >
                        {actionLoading ? 'Updating...' : 'Start Trip to Customer'}
                      </button>
                    )}

                    {['restaurant_confirmed', 'preparing'].includes(activeOrder.status) && (
                      <div className="text-center py-3 px-4 bg-orange-50 border border-orange-200 rounded-xl text-sm font-bold text-orange-800">
                        Restaurant is preparing the order. Pickup button unlocks once ready or claimed.
                      </div>
                    )}
                    
                    {activeOrder.status === 'out_for_delivery' && (
                      <button 
                        onClick={() => setShowOtpModal(true)}
                        disabled={actionLoading}
                        className="w-full bg-green-500 hover:bg-green-600 text-white font-black py-4 rounded-xl text-lg shadow-lg disabled:opacity-50"
                      >
                        {actionLoading ? 'Updating...' : 'Mark as Delivered'}
                      </button>
                    )}
                  </div>

                </div>
              </div>
            )}
          </div>
        )}
      </div>
      
      {showOtpModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            {verifiedPaymentInfo ? (
              <>
                <div className="flex items-center justify-center gap-2 text-green-700 bg-green-50 px-3 py-1.5 rounded-full text-xs font-bold w-fit mx-auto mb-3">
                  <ShieldCheck className="w-4 h-4" /> OTP {otp} Verified
                </div>
                <h3 className="text-xl font-black mb-2 text-center text-gray-900">
                  {verifiedPaymentInfo.codRequired
                    ? `Collect ₹${verifiedPaymentInfo.totalAmount.toFixed(2)}`
                    : 'Online Payment Confirmed'}
                </h3>
                <p className="text-sm text-center text-gray-500 mb-6">
                  {verifiedPaymentInfo.codRequired
                    ? 'Collect Cash or UPI payment from customer, then confirm below to complete delivery.'
                    : `Order total ₹${verifiedPaymentInfo.totalAmount.toFixed(2)} is already paid online.`}
                </p>
                <div className="flex gap-3">
                  <button
                    onClick={() => setVerifiedPaymentInfo(null)}
                    className="flex-1 font-bold text-gray-500 hover:text-gray-700 py-3 rounded-xl border border-gray-200"
                  >
                    Back
                  </button>
                  <button
                    onClick={() => updateOrderStatus('delivered', otp)}
                    disabled={actionLoading}
                    className="flex-1 bg-green-600 text-white font-black py-3 rounded-xl hover:bg-green-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <IndianRupee className="w-4 h-4" />
                    {verifiedPaymentInfo.codRequired ? 'Paid & Deliver' : 'Complete Delivery'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-center mb-2 text-brand-primary">
                  <KeyRound className="w-7 h-7" />
                </div>
                <h3 className="text-xl font-black mb-2 text-center text-gray-900">Verify Delivery OTP</h3>
                <p className="text-sm text-center text-gray-500 mb-6">
                  Step 1: Enter the customer&apos;s 4-digit OTP to proceed to payment.
                </p>
                <input
                  type="text"
                  maxLength={4}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  placeholder="0000"
                  className="w-full text-center text-3xl font-mono font-black tracking-[0.5em] bg-gray-50 border border-gray-200 rounded-xl py-4 focus:outline-none focus:ring-2 focus:ring-brand-primary mb-6"
                />
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowOtpModal(false);
                      setOtp('');
                      setVerifiedPaymentInfo(null);
                    }}
                    className="flex-1 font-bold text-gray-500 hover:text-gray-700 py-3 rounded-xl border border-gray-200"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={verifyOtpStep}
                    disabled={otp.length !== 4 || actionLoading}
                    className="flex-1 bg-brand-primary text-white font-black py-3 rounded-xl hover:bg-brand-secondary disabled:opacity-50"
                  >
                    {actionLoading ? 'Verifying...' : 'Verify OTP'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
