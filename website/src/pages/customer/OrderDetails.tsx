import { useCallback, useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { isAxiosError } from 'axios';
import api from '../../api/axios';
import socketService from '../../api/socket';
import Header from '../../components/customer/Header';
import StatusBadge from '../../components/ui/StatusBadge';
import LoadingSkeleton from '../../components/ui/LoadingSkeleton';
import EmptyState from '../../components/ui/EmptyState';
import {
  ArrowLeft,
  Bike,
  CheckCircle,
  KeyRound,
  MapPin,
  MessageSquareWarning,
  Navigation,
  Phone,
  Receipt,
  RefreshCw,
  RotateCcw,
  Star,
  AlertCircle,
  XCircle,
} from 'lucide-react';
import { useCartStore } from '../../store/cartStore';
import { useActiveOrderStore } from '../../store/activeOrderStore';
import { popup, toast } from '../../store/popupStore';

interface OrderItemDetail {
  id: string;
  menu_item_id: string;
  name_snapshot: string;
  price_snapshot: number | string;
  quantity: number;
  subtotal: number | string;
}

interface OrderRatingDetail {
  id?: string;
  food_rating?: number;
  restaurant_rating?: number;
  delivery_rating?: number | null;
}

interface OrderDetail {
  id: string;
  status: string;
  created_at: string;
  restaurant_id: string;
  delivery_partner_id?: string | null;
  delivery_otp?: string | null;
  payment_method?: string;
  payment_status?: string;
  cancellation_reason?: string | null;
  item_subtotal: number | string;
  delivery_fee: number | string;
  platform_fee: number | string;
  tax_amount?: number | string;
  discount_amount?: number | string;
  total_amount: number | string;
  restaurant?: {
    name?: string;
    phone?: string;
    logo_url?: string;
    latitude?: number | string | null;
    longitude?: number | string | null;
  };
  delivery_address?: {
    address_line?: string;
    city?: string;
    pincode?: string;
    latitude?: number | string | null;
    longitude?: number | string | null;
  };
  delivery_partner?: {
    name?: string;
    phone?: string;
    vehicle_type?: string;
    current_latitude?: number | string | null;
    current_longitude?: number | string | null;
  } | null;
  order_items?: OrderItemDetail[];
  ratings?: OrderRatingDetail | null;
  rating?: OrderRatingDetail | null;
}

const TIMELINE_STAGES = [
  { key: 'pending', label: 'Order Placed' },
  { key: 'restaurant_confirmed', label: 'Restaurant Confirmed' },
  { key: 'preparing', label: 'Preparing Food' },
  { key: 'ready', label: 'Ready for Pickup' },
  { key: 'rider_assigned', label: 'Rider Assigned' },
  { key: 'picked_up', label: 'Picked Up' },
  { key: 'out_for_delivery', label: 'Out for Delivery' },
  { key: 'delivered', label: 'Delivered' },
];

const STATUS_ALIASES: Record<string, string> = {
  placed: 'pending',
  confirmed: 'restaurant_confirmed',
  accepted: 'restaurant_confirmed',
  ready_for_pickup: 'ready',
};

function normalizeStageKey(status: string): string {
  const normalized = status.toLowerCase();
  return STATUS_ALIASES[normalized] || normalized;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function extractApiError(err: unknown, fallback: string): string {
  if (isAxiosError<{ error?: { message?: string } }>(err)) {
    return err.response?.data?.error?.message || fallback;
  }
  return fallback;
}

export default function OrderDetails() {
  const { id } = useParams();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [riderLocation, setRiderLocation] = useState<{ lat: number; lng: number; timestamp?: string } | null>(null);
  const [liveEtaMins, setLiveEtaMins] = useState<number | null>(null);

  const cart = useCartStore();
  const navigate = useNavigate();

  // Support Modal State
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [ticketSubmitted, setTicketSubmitted] = useState(false);
  const [supportCategory, setSupportCategory] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportError, setSupportError] = useState('');
  const [isSubmittingSupport, setIsSubmittingSupport] = useState(false);

  // Rating Modal State
  const [showRatingModal, setShowRatingModal] = useState(false);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [foodRating, setFoodRating] = useState(0);
  const [restaurantRating, setRestaurantRating] = useState(0);
  const [deliveryRating, setDeliveryRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);

  const fetchOrder = useCallback(async (quiet = false) => {
    if (!id) return;
    try {
      const { data } = await api.get(`/orders/customer/${id}`);
      if (data.success) {
        const fetched = data.data as OrderDetail;
        setOrder(fetched);
        const lat = Number(fetched.delivery_partner?.current_latitude);
        const lng = Number(fetched.delivery_partner?.current_longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
          setRiderLocation((prev) => prev || { lat, lng });
        }
      } else if (!quiet) {
        setError('Failed to fetch order details');
      }
    } catch (err: unknown) {
      if (!quiet) {
        setError(extractApiError(err, 'Something went wrong'));
      }
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    const initTimer = window.setTimeout(() => {
      if (!cancelled) {
        void fetchOrder();
      }
    }, 0);

    const socket = socketService.getSocket();
    if (!socket || !id) {
      return () => {
        cancelled = true;
        window.clearTimeout(initTimer);
      };
    }

    const handleStatusUpdate = (payload: {
      orderId?: string;
      status?: string;
      cancellation_reason?: string;
    }) => {
      if (payload?.orderId !== id || !payload.status) return;
      const nextStatus = payload.status;
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              status: nextStatus,
              cancellation_reason: payload.cancellation_reason || prev.cancellation_reason,
            }
          : prev
      );

      const label = nextStatus.replace(/_/g, ' ').toUpperCase();
      toast.info(`Order update: ${label}`);
      void fetchOrder(true);
    };

    const handleRiderLocation = (payload: {
      orderId?: string;
      lat?: number;
      lng?: number;
      timestamp?: string;
      live_eta_mins?: number;
    }) => {
      if (payload?.orderId !== id) return;
      const lat = Number(payload.lat);
      const lng = Number(payload.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        setRiderLocation({ lat, lng, timestamp: payload.timestamp });
      }
      if (typeof payload.live_eta_mins === 'number') {
        setLiveEtaMins(payload.live_eta_mins);
      }
    };

    const events = [
      'order:restaurant_confirmed',
      'order:accepted',
      'order:rejected',
      'order:preparing',
      'order:ready',
      'order:ready_for_pickup',
      'order:rider_assigned',
      'order:picked_up',
      'order:out_for_delivery',
      'order:delivered',
      'order:cancelled',
      'order_status_update',
    ];
    events.forEach((event) => socket.on(event, handleStatusUpdate));
    socket.on('rider_location_update', handleRiderLocation);

    socketService.setReconnectCallback(() => {
      void fetchOrder(true);
    });

    const locationPollTimer = window.setInterval(() => {
      if (!id) return;
      api.get(`/orders/${id}/location`)
        .then((res) => {
          const loc = res.data?.data?.location;
          if (loc && Number.isFinite(Number(loc.lat)) && Number.isFinite(Number(loc.lng))) {
            setRiderLocation({ lat: Number(loc.lat), lng: Number(loc.lng), timestamp: loc.ts ? new Date(loc.ts).toISOString() : undefined });
          }
          if (typeof res.data?.data?.live_eta_mins === 'number') {
            setLiveEtaMins(res.data.data.live_eta_mins);
          }
        })
        .catch(() => undefined);
    }, 8000);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.clearInterval(locationPollTimer);
      events.forEach((event) => socket.off(event, handleStatusUpdate));
      socket.off('rider_location_update', handleRiderLocation);
      socketService.setReconnectCallback(null);
    };
  }, [id, fetchOrder]);

  const handleReorder = () => {
    if (!order?.order_items) return;
    cart.clearCart();
    order.order_items.forEach((item) => {
      cart.addItem(
        {
          menu_item_id: item.menu_item_id,
          name: item.name_snapshot,
          price: Number(item.price_snapshot),
          quantity: item.quantity,
        },
        order.restaurant_id
      );
    });
    navigate('/customer/checkout');
  };

  const handleCancelOrder = () => {
    if (!order || order.status !== 'pending' || isCancelling) return;
    popup.confirm({
      title: 'Cancel Order?',
      message:
        order.payment_method !== 'cod' && order.payment_status === 'success'
          ? 'Are you sure you want to cancel this order? Your prepaid amount will be refunded automatically.'
          : 'Are you sure you want to cancel this order?',
      confirmText: 'Yes, Cancel Order',
      cancelText: 'Keep Order',
      destructive: true,
      onConfirm: async () => {
        setIsCancelling(true);
        try {
          const { data } = await api.put(`/orders/${order.id}/status`, {
            status: 'cancelled',
            cancellation_reason: 'Cancelled by customer',
          });
          if (data.success) {
            setOrder((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'cancelled',
                    cancellation_reason: 'Cancelled by customer',
                  }
                : prev
            );
            const activeStore = useActiveOrderStore.getState();
            if (activeStore.activeOrder?.id === order.id) {
              activeStore.setActiveOrder(null);
            }
            toast.success('Order cancelled');
          }
        } catch (err: unknown) {
          popup.error('Unable to Cancel', extractApiError(err, 'Failed to cancel order'));
        } finally {
          setIsCancelling(false);
        }
      },
    });
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supportCategory || !supportDescription.trim()) {
      setSupportError('Please select an issue type and describe the problem.');
      return;
    }

    setSupportError('');
    setIsSubmittingSupport(true);
    try {
      const { data } = await api.post('/support', {
        order_id: id,
        category: supportCategory,
        description: supportDescription.trim(),
      });
      if (data.success) {
        setSupportCategory('');
        setSupportDescription('');
        setTicketSubmitted(true);
        toast.success('Support ticket submitted');
      } else {
        setSupportError('Failed to submit support ticket');
      }
    } catch (err: unknown) {
      setSupportError(extractApiError(err, 'Failed to submit support ticket'));
    } finally {
      setIsSubmittingSupport(false);
    }
  };

  const handleRatingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setIsSubmittingRating(true);
    try {
      const { data } = await api.post(`/orders/${id}/rate`, {
        food_rating: foodRating || 5,
        restaurant_rating: restaurantRating || 5,
        delivery_rating: order.delivery_partner_id ? (deliveryRating || 5) : null,
        review_text: reviewText,
      });
      if (data.success) {
        setShowRatingModal(false);
        setRatingSubmitted(true);
        setOrder({ ...order, ratings: data.data, rating: data.data });
        toast.success('Thank you for rating your order!');
      } else {
        toast.error('Failed to submit rating');
      }
    } catch (err: unknown) {
      toast.error(extractApiError(err, 'Something went wrong submitting rating'));
    } finally {
      setIsSubmittingRating(false);
    }
  };

  if (loading && !order) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col">
        <Header showSearch={false} />
        <main className="max-w-3xl mx-auto w-full p-6 space-y-6">
          <LoadingSkeleton type="card" />
          <LoadingSkeleton type="card" />
          <LoadingSkeleton type="card" />
        </main>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="min-h-screen bg-brand-light flex flex-col">
        <Header showSearch={false} />
        <main className="flex-1 flex items-center justify-center p-6">
          <EmptyState
            title="Order not found"
            description={error || "We couldn't load the details for this order."}
            action={
              <Link to="/customer/orders" className="text-brand-primary font-bold hover:underline">
                Go back to orders
              </Link>
            }
          />
        </main>
      </div>
    );
  }

  const normalizedStatus = normalizeStageKey(order.status || '');
  const currentStageIndex = TIMELINE_STAGES.findIndex((s) => s.key === normalizedStatus);
  const isCancelled = normalizedStatus === 'cancelled' || normalizedStatus === 'rejected';
  const existingRating = order.ratings || order.rating;

  const addrLat = Number(order.delivery_address?.latitude);
  const addrLng = Number(order.delivery_address?.longitude);
  const riderLat = riderLocation?.lat ?? Number(order.delivery_partner?.current_latitude);
  const riderLng = riderLocation?.lng ?? Number(order.delivery_partner?.current_longitude);
  const hasRiderCoords =
    Number.isFinite(riderLat) && Number.isFinite(riderLng) && (riderLat !== 0 || riderLng !== 0);
  const hasAddrCoords =
    Number.isFinite(addrLat) && Number.isFinite(addrLng) && (addrLat !== 0 || addrLng !== 0);
  const liveDistanceKm =
    hasRiderCoords && hasAddrCoords ? haversineKm(riderLat, riderLng, addrLat, addrLng) : null;

  return (
    <div className="min-h-screen bg-brand-light pb-20 font-sans text-brand-dark flex flex-col">
      <Header showSearch={false} />

      {/* Sticky Top Bar for Navigation */}
      <div className="bg-white/90 backdrop-blur-md sticky top-16 z-20 shadow-sm border-b border-gray-100">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              to="/customer/orders"
              className="p-2 -ml-2 rounded-full hover:bg-gray-100 text-gray-600 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-lg font-black text-gray-900 tracking-tight">
                Order #{order.id.split('-')[0].toUpperCase()}
              </h1>
              <p className="text-xs text-gray-500 font-medium">
                {new Date(order.created_at).toLocaleString()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {normalizedStatus === 'pending' && (
              <button
                type="button"
                onClick={handleCancelOrder}
                disabled={isCancelling}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 text-xs font-bold transition-colors disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                {isCancelling ? 'Cancelling...' : 'Cancel Order'}
              </button>
            )}
            <StatusBadge status={order.status} />
          </div>
        </div>
      </div>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 w-full py-6 space-y-6">
        {/* Real-time Indicator & Timeline */}
        <div className="bg-white rounded-xl p-5 sm:p-6 shadow-sm border border-gray-100 relative overflow-hidden">
          {!isCancelled && normalizedStatus !== 'delivered' && (
            <div className="absolute top-0 right-0 bg-brand-primary/10 text-brand-primary font-bold text-xs px-4 py-2 rounded-bl-2xl flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              Live Updates
            </div>
          )}

          <div className="flex items-center justify-between mb-8 gap-3">
            <h2 className="text-xl font-bold text-gray-900">Order Status</h2>
            {liveEtaMins !== null && !isCancelled && normalizedStatus !== 'delivered' && (
              <span className="px-3 py-1 rounded-full bg-orange-50 border border-orange-200 text-orange-700 text-xs font-bold">
                Live ETA: ~{liveEtaMins} min
              </span>
            )}
          </div>

          {isCancelled ? (
            <div className="bg-red-50 border border-red-100 rounded-2xl p-6 flex flex-col items-center text-center">
              <div className="w-14 h-14 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-2xl font-black text-red-700 mb-2">
                Order {normalizedStatus === 'rejected' ? 'Rejected' : 'Cancelled'}
              </h3>
              <p className="text-red-600/80 font-medium">
                {order.cancellation_reason || 'This order could not be fulfilled.'}
              </p>
            </div>
          ) : (
            <div className="relative pt-2 pb-4">
              <div className="space-y-6 relative">
                {TIMELINE_STAGES.map((stage, idx) => {
                  const isCompleted = currentStageIndex >= idx;
                  const isCurrent = currentStageIndex === idx;
                  const isPending = currentStageIndex < idx;

                  return (
                    <div
                      key={stage.key}
                      className={`flex items-center gap-5 ${isPending ? 'opacity-40' : 'opacity-100'}`}
                    >
                      <div
                        className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center z-10 shadow-sm border-4 border-white transition-colors duration-500 ${
                          isCompleted ? 'bg-brand-primary text-white' : 'bg-gray-200 text-gray-500'
                        }`}
                      >
                        {isCompleted ? <div className="w-2.5 h-2.5 bg-white rounded-full" /> : null}
                      </div>
                      <div>
                        <h4
                          className={`text-base sm:text-lg font-bold ${
                            isCurrent ? 'text-brand-primary' : 'text-gray-900'
                          }`}
                        >
                          {stage.label}
                        </h4>
                        {isCurrent && (
                          <p className="text-xs sm:text-sm text-gray-500 font-medium animate-pulse mt-0.5">
                            Current phase
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Live Delivery Partner Card */}
        {order.delivery_partner && !isCancelled && normalizedStatus !== 'delivered' && (
          <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="bg-orange-50 text-brand-primary p-3 rounded-xl shrink-0">
                <Bike className="w-5 h-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                  Delivery Partner
                </p>
                <h3 className="font-bold text-gray-900 text-base">
                  {order.delivery_partner.name || 'Rider Assigned'}
                </h3>
                <p className="text-xs text-gray-500 font-medium mt-0.5">
                  {order.delivery_partner.vehicle_type || 'Two-wheeler'}
                  {liveDistanceKm !== null
                    ? ` • ${liveDistanceKm.toFixed(1)} km away from your address`
                    : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {hasRiderCoords && (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${riderLat},${riderLng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold transition-colors"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Track Rider
                </a>
              )}
              {order.delivery_partner.phone && (
                <a
                  href={`tel:${order.delivery_partner.phone}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-primary hover:bg-brand-secondary text-white text-xs font-bold transition-colors shadow-sm"
                >
                  <Phone className="w-3.5 h-3.5" />
                  Call Rider
                </a>
              )}
            </div>
          </div>
        )}

        {/* Delivery OTP Card (Active Orders Only) */}
        {order.delivery_otp && !isCancelled && normalizedStatus !== 'delivered' && (
          <div className="bg-orange-50/90 border border-brand-primary/30 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="bg-brand-primary/15 text-brand-primary p-2.5 rounded-xl shrink-0">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900">Delivery Verification OTP</h3>
                <p className="text-sm text-gray-600 font-medium mt-0.5">
                  Share this 4-digit PIN with your rider at the door.{' '}
                  {order.payment_method === 'cod' && order.payment_status !== 'success'
                    ? `Pay ₹${Number(order.total_amount || 0).toFixed(2)} (Cash / UPI) on delivery.`
                    : order.payment_status === 'success'
                      ? 'Prepaid online — no cash needed.'
                      : 'Online payment pending confirmation.'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {String(order.delivery_otp)
                .split('')
                .map((digit, idx) => (
                  <div
                    key={idx}
                    className="w-11 h-12 rounded-xl bg-white border-2 border-brand-primary/40 flex items-center justify-center font-mono text-xl font-black text-brand-primary shadow-sm"
                  >
                    {digit}
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Action Buttons (Rating, Support, Reorder) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            onClick={() => {
              setSupportError('');
              setShowSupportModal(true);
            }}
            className="bg-white border border-gray-200 hover:border-gray-300 p-4 rounded-xl flex items-center gap-4 text-left transition-colors shadow-sm"
          >
            <div className="bg-gray-100 p-2.5 rounded-xl text-gray-600">
              <MessageSquareWarning className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-gray-900">Need Help?</h4>
              <p className="text-sm text-gray-500 font-medium">Report missing items or issues</p>
            </div>
          </button>

          <button
            onClick={() => setShowRatingModal(true)}
            disabled={normalizedStatus !== 'delivered' || !!existingRating}
            className={`p-4 rounded-xl flex items-center gap-4 text-left transition-colors shadow-sm ${
              normalizedStatus === 'delivered' && !existingRating
                ? 'bg-white border border-brand-primary/30 hover:border-brand-primary cursor-pointer'
                : 'bg-gray-50 border border-gray-200 opacity-80 cursor-not-allowed'
            }`}
          >
            <div
              className={`p-2.5 rounded-xl ${
                normalizedStatus === 'delivered' && !existingRating
                  ? 'bg-orange-50 text-brand-primary'
                  : 'bg-gray-100 text-gray-400'
              }`}
            >
              <Star
                className={`w-5 h-5 ${existingRating ? 'fill-gray-400 text-gray-400' : ''}`}
              />
            </div>
            <div>
              <h4 className="font-bold text-gray-900">
                {existingRating ? 'Rated' : 'Rate Order'}
              </h4>
              <p className="text-sm text-gray-500 font-medium">
                {existingRating
                  ? `${existingRating.food_rating} Stars Given`
                  : 'Share your experience'}
              </p>
            </div>
          </button>

          <button
            onClick={handleReorder}
            disabled={normalizedStatus !== 'delivered'}
            className={`p-4 rounded-xl flex items-center gap-4 text-left transition-colors shadow-sm ${
              normalizedStatus === 'delivered'
                ? 'bg-white border border-gray-200 hover:border-gray-300 cursor-pointer'
                : 'bg-gray-50 border border-gray-200 opacity-80 cursor-not-allowed'
            }`}
          >
            <div
              className={`p-2.5 rounded-xl ${
                normalizedStatus === 'delivered'
                  ? 'bg-blue-50 text-blue-600'
                  : 'bg-gray-100 text-gray-400'
              }`}
            >
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h4 className="font-bold text-gray-900">Reorder</h4>
              <p className="text-sm text-gray-500 font-medium">Order these items again</p>
            </div>
          </button>
        </div>

        {/* Restaurant & Address Card */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100">
            <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">
              Restaurant
            </h3>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-gray-900 truncate pr-4">
                {order.restaurant?.name}
              </h2>
              <Link
                to={`/customer/restaurants/${order.restaurant_id}`}
                className="text-brand-primary text-sm font-bold hover:underline shrink-0"
              >
                Menu
              </Link>
            </div>
            <p className="text-sm text-gray-600 flex items-center font-medium bg-gray-50 p-3 rounded-xl">
              <Phone className="w-3.5 h-3.5 mr-2 text-gray-400 shrink-0" />
              {order.restaurant?.phone}
            </p>
          </div>

          <div className="bg-white rounded-xl p-4 md:p-5 shadow-sm border border-gray-100">
            <h3 className="text-sm font-bold text-gray-400 uppercase tracking-wider mb-4">
              Delivery To
            </h3>
            <div className="flex items-start">
              <MapPin className="w-4 h-4 text-brand-primary mt-0.5 mr-3 shrink-0" />
              <div>
                <p className="text-gray-900 font-bold leading-relaxed">
                  {order.delivery_address?.address_line}
                </p>
                <p className="text-gray-500 text-sm font-medium">
                  {order.delivery_address?.city}, {order.delivery_address?.pincode}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Bill Details */}
        <div className="bg-white rounded-xl p-4 sm:p-5 shadow-sm border border-gray-100">
          <h2 className="text-lg font-bold text-gray-900 mb-6 flex items-center">
            <Receipt className="w-4 h-4 mr-3 text-gray-400" />
            Bill Details
          </h2>

          <div className="space-y-4 mb-6">
            {order.order_items?.map((item) => (
              <div key={item.id} className="flex justify-between items-start group">
                <div className="flex items-start gap-4">
                  <div className="w-7 h-7 rounded-lg bg-gray-50 border border-gray-100 flex items-center justify-center font-bold text-brand-primary shrink-0 text-sm">
                    {item.quantity}
                  </div>
                  <div>
                    <h4 className="font-bold text-gray-900 text-base">{item.name_snapshot}</h4>
                  </div>
                </div>
                <span className="font-bold text-gray-900">₹{item.subtotal}</span>
              </div>
            ))}
          </div>

          <div className="pt-6 border-t border-dashed border-gray-200 space-y-3 font-medium text-gray-600">
            <div className="flex justify-between">
              <span>Item Total</span>
              <span className="text-gray-900">₹{order.item_subtotal}</span>
            </div>
            <div className="flex justify-between">
              <span>Delivery Fee</span>
              <span className="text-gray-900">₹{order.delivery_fee}</span>
            </div>
            <div className="flex justify-between">
              <span>Platform Fee</span>
              <span className="text-gray-900">₹{order.platform_fee}</span>
            </div>
            {Number(order.tax_amount) > 0 && (
              <div className="flex justify-between">
                <span>Taxes (2%)</span>
                <span className="text-gray-900">₹{order.tax_amount}</span>
              </div>
            )}
            {Number(order.discount_amount) > 0 && (
              <div className="flex justify-between text-green-600 font-bold">
                <span>Discount</span>
                <span>-₹{order.discount_amount}</span>
              </div>
            )}

            <div className="flex justify-between items-center pt-4 mt-4 border-t border-gray-100">
              <div>
                <span className="block text-xl font-black text-gray-900">
                  Paid via {order.payment_method?.toUpperCase()}
                </span>
                <span className="text-xs text-gray-500">
                  {order.payment_status === 'refunded'
                    ? 'Payment refunded'
                    : order.payment_status === 'success'
                      ? 'Transaction complete'
                      : 'Pay on delivery / pending'}
                </span>
              </div>
              <span className="text-2xl font-black text-brand-dark">₹{order.total_amount}</span>
            </div>
          </div>
        </div>
      </main>

      {/* Support Ticket Modal */}
      {showSupportModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowSupportModal(false)}
          ></div>
          <div className="bg-white w-full max-w-md rounded-2xl p-6 relative z-10 animate-fade-in-up shadow-xl">
            <h2 className="text-2xl font-black mb-2">Report an Issue</h2>
            <p className="text-gray-500 font-medium mb-6">
              Our team will resolve this as soon as possible.
            </p>

            {ticketSubmitted ? (
              <div className="text-center py-6">
                <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-8 h-8" />
                </div>
                <h3 className="font-bold text-lg">Ticket Submitted</h3>
                <p className="text-gray-500 mt-2">We&apos;ll get back to you shortly.</p>
                <button
                  onClick={() => {
                    setShowSupportModal(false);
                    setTicketSubmitted(false);
                  }}
                  className="mt-6 w-full py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSupportSubmit} className="space-y-4">
                {supportError && (
                  <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm font-bold">
                    {supportError}
                  </div>
                )}
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-2">Issue Type</label>
                  <select
                    required
                    value={supportCategory}
                    onChange={(e) => setSupportCategory(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-brand-primary outline-none font-medium"
                  >
                    <option value="">Select an issue</option>
                    <option value="missing_item">Missing Item</option>
                    <option value="wrong_item">Wrong Item</option>
                    <option value="quality">Food Quality Issue</option>
                    <option value="delivery">Delivery Issue</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 mb-2">Description</label>
                  <textarea
                    required
                    rows={4}
                    value={supportDescription}
                    onChange={(e) => setSupportDescription(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-brand-primary outline-none resize-none font-medium"
                    placeholder="Please describe the issue in detail..."
                  ></textarea>
                </div>
                <div className="pt-4 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowSupportModal(false)}
                    disabled={isSubmittingSupport}
                    className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingSupport}
                    className="flex-1 py-3 bg-brand-primary text-white rounded-xl font-bold hover:bg-brand-secondary shadow-lg shadow-brand-primary/20 disabled:opacity-50"
                  >
                    {isSubmittingSupport ? 'Submitting...' : 'Submit'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Rating Modal */}
      {showRatingModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            onClick={() => setShowRatingModal(false)}
          ></div>
          <div className="bg-white w-full max-w-md rounded-2xl p-6 relative z-10 animate-fade-in-up text-center shadow-xl">
            {ratingSubmitted ? (
              <div className="py-6">
                <div className="text-5xl mb-4">🎉</div>
                <h3 className="font-black text-2xl mb-2">Thanks for rating!</h3>
                <p className="text-gray-500 font-medium">Your feedback helps us improve.</p>
                <button
                  onClick={() => {
                    setShowRatingModal(false);
                    setRatingSubmitted(false);
                  }}
                  className="mt-8 w-full py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleRatingSubmit} className="space-y-6 text-left">
                <div>
                  <h2 className="text-2xl font-black mb-2 text-center">How was your food?</h2>
                  <p className="text-gray-500 font-medium text-center mb-6">
                    Rate your experience with {order.restaurant?.name}
                  </p>

                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gray-700">Food Quality</span>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={`food-${star}`}
                            onClick={() => setFoodRating(star)}
                            className={`text-2xl hover:scale-110 transition-all ${
                              foodRating >= star ? 'text-yellow-400' : 'text-gray-200'
                            }`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gray-700">Restaurant</span>
                      <div className="flex gap-1">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            type="button"
                            key={`rest-${star}`}
                            onClick={() => setRestaurantRating(star)}
                            className={`text-2xl hover:scale-110 transition-all ${
                              restaurantRating >= star ? 'text-yellow-400' : 'text-gray-200'
                            }`}
                          >
                            ★
                          </button>
                        ))}
                      </div>
                    </div>

                    {order.delivery_partner_id && (
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-gray-700">Delivery Partner</span>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              type="button"
                              key={`del-${star}`}
                              onClick={() => setDeliveryRating(star)}
                              className={`text-2xl hover:scale-110 transition-all ${
                                deliveryRating >= star ? 'text-yellow-400' : 'text-gray-200'
                              }`}
                            >
                              ★
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <textarea
                    rows={3}
                    value={reviewText}
                    onChange={(e) => setReviewText(e.target.value)}
                    className="w-full border border-gray-200 rounded-xl p-3 bg-gray-50 focus:ring-2 focus:ring-brand-primary outline-none resize-none font-medium text-sm"
                    placeholder="Write a review (optional)..."
                  ></textarea>
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowRatingModal(false)}
                    className="flex-1 py-3 bg-gray-100 text-gray-700 rounded-xl font-bold hover:bg-gray-200"
                  >
                    Skip
                  </button>
                  <button
                    type="submit"
                    disabled={
                      isSubmittingRating ||
                      !foodRating ||
                      !restaurantRating ||
                      (Boolean(order.delivery_partner_id) && !deliveryRating)
                    }
                    className="flex-1 py-3 bg-brand-primary text-white rounded-xl font-bold hover:bg-brand-secondary shadow-lg shadow-brand-primary/20 disabled:opacity-50"
                  >
                    {isSubmittingRating ? 'Submitting...' : 'Submit Rating'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
