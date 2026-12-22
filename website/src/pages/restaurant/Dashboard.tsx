import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { isAxiosError } from 'axios';
import api from '../../api/axios';
import { Package, Clock, Check, X, ChefHat, TrendingUp, AlertCircle, Calendar } from 'lucide-react';
import socketService from '../../api/socket';
import { popup, toast } from '../../store/popupStore';

interface DashboardOrderItem {
  id: string;
  menu_item_id?: string;
  quantity: number;
  name_snapshot: string;
}

interface DashboardOrder {
  id: string;
  status: string;
  created_at: string;
  total_amount: number | string;
  customer?: {
    name?: string;
    phone?: string;
  };
  order_items?: DashboardOrderItem[];
}

interface RestaurantAnalytics {
  completed_orders?: number;
  today_revenue?: number;
  total_sales?: number;
}

interface OrderSocketPayload {
  orderId?: string;
  status?: string;
  created_at?: string;
  totalAmount?: number | string;
  customer?: { name?: string; phone?: string };
  order_items?: DashboardOrderItem[];
}

const READY_COLUMN_STATUS_LABELS: Record<string, string> = {
  ready: 'Ready for rider pickup',
  rider_assigned: 'Rider assigned — on the way to pickup',
  picked_up: 'Picked up by rider',
  out_for_delivery: 'Out for delivery',
};

export default function RestaurantDashboard() {
  const [orders, setOrders] = useState<DashboardOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [busyMode, setBusyMode] = useState(false);
  const [analytics, setAnalytics] = useState<RestaurantAnalytics | null>(null);

  const fetchProfileStatus = useCallback(async () => {
    try {
      const { data } = await api.get('/profile');
      if (data.success && data.data) {
        setIsOpen(Boolean(data.data.is_open));
        setBusyMode(Boolean(data.data.busy_mode));
        if (data.data.id) {
          socketService.joinRestaurant(data.data.id);
        }
      }
    } catch {
      // Ignore profile fetch error on initial mount
    }
  }, []);

  const toggleAcceptingOrders = async () => {
    const newVal = !isOpen;
    setIsOpen(newVal);
    try {
      await api.patch('/profile/accepting-orders', { is_open: newVal });
      toast.success(newVal ? 'Store is now open for orders' : 'Store marked as closed');
    } catch {
      setIsOpen(!newVal);
      toast.error('Failed to update store availability');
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
      toast.success(nextBusy ? 'Busy Mode ON (+15m prep time)' : 'Busy Mode OFF');
    } catch {
      setBusyMode(!nextBusy);
      toast.error('Failed to update busy mode');
    }
  };

  const handleMarkItemOutOfStock = async (orderId: string, itemId: string, itemName: string) => {
    try {
      await api.post(`/orders/${orderId}/items/${itemId}/out-of-stock`, {
        action: 'substitution_or_partial_refund',
      });
      toast.info(`Customer notified: ${itemName} out of stock`);
    } catch {
      toast.error('Failed to notify customer about out-of-stock item');
    }
  };

  const fetchOrders = useCallback(async () => {
    try {
      const { data } = await api.get('/orders/restaurant/active');
      if (data.success) {
        setOrders(data.data);
      } else {
        setError('Failed to fetch orders');
      }
    } catch (err: unknown) {
      const message = isAxiosError<{ error?: { message?: string } }>(err)
        ? err.response?.data?.error?.message
        : undefined;
      setError(message || 'Something went wrong');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAnalytics = useCallback(async () => {
    try {
      const { data } = await api.get('/analytics/restaurant');
      if (data.success) {
        setAnalytics(data.data.kpis);
      }
    } catch (err) {
      console.error('Failed to fetch analytics', err);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const initTimer = window.setTimeout(() => {
      if (!cancelled) {
        void fetchOrders();
        void fetchProfileStatus();
        void fetchAnalytics();
      }
    }, 0);

    socketService.setReconnectCallback(() => {
      void fetchOrders();
    });

    const socket = socketService.getSocket();
    if (!socket) {
      return () => {
        cancelled = true;
        window.clearTimeout(initTimer);
        socketService.setReconnectCallback(null);
      };
    }

    const handleNewOrder = (payload: OrderSocketPayload) => {
      if (!payload?.orderId) return;
      setOrders((prev) => {
        if (prev.find((o) => o.id === payload.orderId)) return prev;
        const newOrder: DashboardOrder = {
          id: payload.orderId!,
          status: payload.status || 'pending',
          created_at: payload.created_at || new Date().toISOString(),
          total_amount: payload.totalAmount ?? 0,
          customer: payload.customer,
          order_items: payload.order_items,
        };
        return [...prev, newOrder];
      });
      toast.brand('New incoming order received!');
    };

    const handleOrderLifecycle = (payload: OrderSocketPayload) => {
      if (!payload?.orderId || !payload?.status) return;
      const nextStatus = payload.status;
      if (['delivered', 'cancelled', 'rejected'].includes(nextStatus)) {
        setOrders((prev) => prev.filter((o) => o.id !== payload.orderId));
        void fetchAnalytics();
        return;
      }

      setOrders((prev) => {
        const exists = prev.some((o) => o.id === payload.orderId);
        if (!exists) {
          void fetchOrders();
          return prev;
        }
        return prev.map((o) => (o.id === payload.orderId ? { ...o, status: nextStatus } : o));
      });
    };

    const lifecycleEvents = [
      'order:restaurant_confirmed',
      'order:preparing',
      'order:ready',
      'order:rider_assigned',
      'order:picked_up',
      'order:out_for_delivery',
      'order:delivered',
      'order:cancelled',
      'order:rejected',
    ];

    socket.on('order:created', handleNewOrder);
    lifecycleEvents.forEach((event) => socket.on(event, handleOrderLifecycle));

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      socket.off('order:created', handleNewOrder);
      lifecycleEvents.forEach((event) => socket.off(event, handleOrderLifecycle));
      socketService.setReconnectCallback(null);
    };
  }, [fetchOrders, fetchProfileStatus, fetchAnalytics]);

  const updateOrderStatus = async (orderId: string, status: string) => {
    try {
      const { data } = await api.put(`/orders/${orderId}/status`, { status });
      if (data.success) {
        const terminalStatuses = ['delivered', 'cancelled', 'rejected'];
        if (terminalStatuses.includes(status)) {
          setOrders((prev) => prev.filter((o) => o.id !== orderId));
        } else {
          setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, status } : o)));
        }
        toast.success(`Order updated to ${status.replace(/_/g, ' ')}`);
      }
    } catch (err: unknown) {
      const message = isAxiosError<{ error?: { message?: string } }>(err)
        ? err.response?.data?.error?.message
        : undefined;
      popup.error('Order Update Failed', message || 'Failed to update order status');
    }
  };

  // Group orders for Kanban board
  const newOrders = useMemo(() => orders.filter((o) => o.status === 'pending' || o.status === 'restaurant_confirmed'), [orders]);
  const preparingOrders = useMemo(() => orders.filter((o) => o.status === 'preparing'), [orders]);
  const readyOrders = useMemo(
    () => orders.filter((o) => ['ready', 'rider_assigned', 'picked_up', 'out_for_delivery'].includes(o.status)),
    [orders]
  );

  const totalActive = orders.length;

  const renderOrderCard = (order: DashboardOrder, actionButton: React.ReactNode) => (
    <div key={order.id} className="bg-white rounded-xl p-4 shadow-sm border border-gray-200 flex flex-col mb-3 hover:shadow-md transition-shadow">
      <div className="flex justify-between items-start mb-3">
        <div>
          <div className="text-sm font-black text-gray-900">#{order.id.split('-')[0].toUpperCase()}</div>
          <div className="flex items-center text-xs font-bold text-gray-500 mt-1">
            <Clock className="w-3 h-3 mr-1" />
            {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </div>
        </div>
        <div className="bg-gray-100 text-gray-800 px-2 py-1 rounded-md text-xs font-bold">
          ₹{order.total_amount}
        </div>
      </div>

      <div className="flex-1 mb-4">
        <div className="font-bold text-gray-900 mb-2 truncate">{order.customer?.name}</div>
        <div className="bg-gray-50 rounded-xl p-3 text-sm space-y-2 border border-gray-100">
          {order.order_items?.map((item) => (
            <div key={item.id} className="flex justify-between items-center gap-2 font-medium text-gray-700">
              <span className="truncate pr-2"><span className="font-bold text-gray-900">{item.quantity}x</span> {item.name_snapshot}</span>
              {['pending', 'restaurant_confirmed', 'preparing'].includes(order.status) && item.menu_item_id && (
                <button
                  type="button"
                  onClick={() => handleMarkItemOutOfStock(order.id, item.menu_item_id!, item.name_snapshot)}
                  className="text-[11px] font-bold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 px-2 py-0.5 rounded border border-amber-200 shrink-0"
                >
                  Out of stock
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-gray-100 pt-4 flex gap-2">
        {actionButton}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header & Stats */}
      <div className="mb-6 shrink-0">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-4 gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900">Kitchen Display</h1>
            <p className="text-gray-500 font-medium text-sm mt-0.5">Manage and track orders in real-time</p>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3 bg-white px-4 py-2 rounded-lg border border-gray-200 shadow-sm">
              <span className="text-sm font-bold text-gray-700">Accepting Orders</span>
              <button
                onClick={toggleAcceptingOrders}
                className={`relative inline-flex w-12 h-6 rounded-full transition-colors ${isOpen ? 'bg-green-500' : 'bg-gray-300'}`}
              >
                <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${isOpen ? 'translate-x-6' : 'translate-x-0'}`}></div>
              </button>
              <span className={`text-sm font-bold w-12 ${isOpen ? 'text-green-600' : 'text-gray-400'}`}>
                {isOpen ? 'Open' : 'Closed'}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleBusyMode}
              className={`px-3 py-2 rounded-lg border text-sm font-bold shadow-sm transition-colors ${
                busyMode
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              {busyMode ? 'Busy Mode: ON (+15m)' : 'Busy Mode (+15m)'}
            </button>
            
            <div className="hidden md:flex bg-white border border-gray-200 px-4 py-2 rounded-lg text-sm font-bold text-gray-700 items-center shadow-sm">
              <Calendar className="w-4 h-4 mr-2 text-gray-400" />
              {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200 flex items-center">
              <div className="w-12 h-12 bg-orange-50 text-brand-primary rounded-xl flex items-center justify-center mr-4">
                <Package className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Active Orders</p>
                <p className="text-2xl font-black text-gray-900 leading-none">{totalActive}</p>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200 flex items-center">
              <div className="w-12 h-12 bg-purple-50 text-purple-500 rounded-xl flex items-center justify-center mr-4">
                <ChefHat className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Completed</p>
                <p className="text-2xl font-black text-gray-900 leading-none">{analytics?.completed_orders || 0}</p>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200 flex items-center">
              <div className="w-12 h-12 bg-green-50 text-green-500 rounded-xl flex items-center justify-center mr-4">
                <TrendingUp className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Today&apos;s Sales</p>
                <p className="text-2xl font-black text-gray-900 leading-none">₹{analytics?.today_revenue || 0}</p>
              </div>
            </div>
            
            <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-200 flex items-center">
              <div className="w-12 h-12 bg-brand-primary/10 text-brand-primary rounded-xl flex items-center justify-center mr-4">
                <Check className="w-6 h-6" />
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Total Sales</p>
                <p className="text-2xl font-black text-gray-900 leading-none">₹{analytics?.total_sales || 0}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Kanban Board */}
        {loading && orders.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-10 h-10 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : error ? (
          <div className="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl font-medium flex items-center shadow-sm">
            <AlertCircle className="w-6 h-6 mr-3" /> {error}
          </div>
        ) : (
          <div className="flex-1 flex gap-6 overflow-x-auto pb-4 scrollbar-hide snap-x">
            
            {/* Column 1: New / Confirmed */}
            <div className="bg-gray-100/60 rounded-2xl p-3 flex flex-col min-w-[300px] max-w-[320px] snap-start border border-gray-200">
              <div className="flex items-center justify-between mb-3 px-1">
                <h2 className="text-sm font-black text-gray-900 flex items-center">
                  <div className="w-2.5 h-2.5 bg-blue-500 rounded-full mr-2"></div>
                  NEW ORDERS
                </h2>
                <span className="bg-gray-200 text-gray-700 font-bold px-2 py-0.5 rounded-full text-xs">{newOrders.length}</span>
              </div>
              <div className="flex-1 overflow-y-auto pr-2 scrollbar-hide space-y-4">
                {newOrders.map(order => renderOrderCard(order, 
                  order.status === 'pending' ? (
                    <>
                      <button 
                        onClick={() => updateOrderStatus(order.id, 'restaurant_confirmed')}
                        className="flex-1 bg-brand-primary text-white py-2.5 rounded-xl font-bold flex items-center justify-center hover:bg-brand-secondary transition-colors"
                      >
                        <Check className="w-4 h-4 mr-1.5" /> Accept
                      </button>
                      <button 
                        onClick={() => updateOrderStatus(order.id, 'cancelled')}
                        className="px-4 bg-white text-red-500 border border-red-500 rounded-xl font-bold flex items-center justify-center hover:bg-red-50 transition-colors"
                      >
                        <X className="w-4 h-4 mr-1" /> Reject
                      </button>
                    </>
                  ) : (
                    <button 
                      onClick={() => updateOrderStatus(order.id, 'preparing')}
                      className="w-full bg-purple-600 text-white py-2.5 rounded-xl font-bold flex items-center justify-center hover:bg-purple-700 transition-colors shadow-sm"
                    >
                      <ChefHat className="w-4 h-4 mr-2" /> Start Preparing
                    </button>
                  )
                ))}
              </div>
            </div>

            {/* Column 2: Preparing */}
            <div className="bg-gray-100/60 rounded-2xl p-3 flex flex-col min-w-[300px] max-w-[320px] snap-start border border-gray-200">
              <div className="flex items-center justify-between mb-3 px-1">
                <h2 className="text-sm font-black text-gray-900 flex items-center">
                  <div className="w-2.5 h-2.5 bg-purple-500 rounded-full mr-2"></div>
                  PREPARING
                </h2>
                <span className="bg-gray-200 text-gray-700 font-bold px-2 py-0.5 rounded-full text-xs">{preparingOrders.length}</span>
              </div>
              <div className="flex-1 overflow-y-auto pr-2 scrollbar-hide space-y-4">
                {preparingOrders.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-4">
                    <div className="w-16 h-16 bg-purple-50 rounded-full flex items-center justify-center mb-4">
                       <ChefHat className="w-8 h-8 text-purple-300" />
                    </div>
                    <h3 className="font-bold text-gray-900 text-sm">No orders are being prepared</h3>
                    <p className="text-xs text-gray-500 mt-1 max-w-[200px]">Orders moved here will appear for kitchen preparation.</p>
                  </div>
                ) : (
                  preparingOrders.map(order => renderOrderCard(order, 
                    <button 
                      onClick={() => updateOrderStatus(order.id, 'ready')}
                      className="w-full bg-indigo-600 text-white py-2.5 rounded-xl font-bold flex items-center justify-center hover:bg-indigo-700 transition-colors shadow-sm"
                    >
                      <Package className="w-4 h-4 mr-2" /> Mark Ready
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Column 3: Ready */}
            <div className="bg-brand-light rounded-2xl p-4 flex flex-col min-w-[320px] max-w-[340px] snap-start border border-gray-200 shadow-sm">
              <div className="flex items-center justify-between mb-4 px-1">
                <h2 className="text-xs font-black text-gray-900 flex items-center">
                  <div className="w-2.5 h-2.5 bg-green-500 rounded-full mr-2"></div>
                  READY / PICKUP
                </h2>
                <span className="bg-gray-200/60 text-gray-700 font-bold px-2.5 py-0.5 rounded-full text-xs">{readyOrders.length}</span>
              </div>
              <div className="flex-1 overflow-y-auto pr-2 scrollbar-hide space-y-4">
                {readyOrders.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-4">
                    <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mb-4 relative">
                       <div className="absolute inset-0 flex items-center justify-center">
                          <Check className="w-5 h-5 text-green-500 absolute bottom-1 right-1 bg-white rounded-full" />
                       </div>
                       <Package className="w-8 h-8 text-green-300" />
                    </div>
                    <h3 className="font-bold text-gray-900 text-sm">No orders ready for pickup</h3>
                    <p className="text-xs text-gray-500 mt-1 max-w-[200px]">Completed orders will appear here for pickup.</p>
                  </div>
                ) : (
                  readyOrders.map(order => renderOrderCard(order, 
                    <div className="w-full rounded-xl border border-green-200 bg-green-50 px-3 py-2.5 text-center text-sm font-bold text-green-700">
                      {READY_COLUMN_STATUS_LABELS[order.status] || 'Ready for rider pickup'}
                    </div>
                  ))
                )}
              </div>
            </div>

          </div>
        )}
    </div>
  );
}
