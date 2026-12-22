import { useState, useEffect } from 'react';
import api from '../../api/axios';
import socketService from '../../api/socket';
import Sidebar from '../../components/dashboard/Sidebar';
import { 
  Users, Store, ShoppingBag, Bike, ShieldAlert, 
  TrendingUp, AlertCircle, RefreshCw, User, Phone, Mail, Save, Loader2
} from 'lucide-react';
import { ImageUploadButton } from '../../components/ui/ImageUploadButton';
import CompanyAttribution from '../../components/ui/CompanyAttribution';
import { popup, toast } from '../../store/popupStore';

type Tab = 'overview' | 'restaurants' | 'orders' | 'delivery' | 'users' | 'payouts' | 'support' | 'audit' | 'config' | 'profile';

export default function AdminDashboard() {
  const [activeTab, setActiveTab] = useState<Tab>('overview');

  return (
    <div className="min-h-screen bg-brand-light flex font-sans text-brand-dark">
      <Sidebar role="admin" activeTab={activeTab} onTabChange={(tab) => setActiveTab(tab as Tab)} />

      <main className="flex-1 lg:ml-64 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-8 h-screen overflow-y-auto">
        <div className="max-w-7xl mx-auto">
          {activeTab === 'overview' && <OverviewTab />}
          {activeTab === 'orders' && <OrdersTab />}
          {activeTab === 'restaurants' && <RestaurantsTab />}
          {activeTab === 'delivery' && <DeliveryTab />}
          {activeTab === 'users' && <UsersTab />}
          {activeTab === 'payouts' && <PayoutsTab />}
          {activeTab === 'support' && <SupportTab />}
          {activeTab === 'audit' && <AuditTab />}
          {activeTab === 'config' && <ConfigTab />}
          {activeTab === 'profile' && <ProfileTab />}
          <div className="mt-10 border-t border-gray-200 pt-4 flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 text-center sm:text-left">
            <span className="text-xs text-gray-500">Tastifyy Platform |</span>
            <CompanyAttribution className="text-xs text-gray-500" />
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation for Admin */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 bg-brand-light text-brand-dark border-t border-gray-200 z-40 grid grid-cols-5 items-center py-2 px-1 shadow-2xl pb-safe">
        {[
          { id: 'overview', label: 'Overview', icon: <TrendingUp className="w-5 h-5" /> },
          { id: 'orders', label: 'Orders', icon: <ShoppingBag className="w-5 h-5" /> },
          { id: 'restaurants', label: 'Stores', icon: <Store className="w-5 h-5" /> },
          { id: 'delivery', label: 'Fleet', icon: <Bike className="w-5 h-5" /> },
          { id: 'profile', label: 'Admin', icon: <User className="w-5 h-5" /> },
        ].map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id as Tab)}
              className={`flex flex-col items-center justify-center py-1 transition-colors ${
                isActive ? 'text-brand-primary' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {item.icon}
              <span className={`text-[10px] font-bold mt-1 tracking-tight ${isActive ? 'text-brand-primary font-black' : 'text-gray-600'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

// ─── OVERVIEW TAB ────────────────────────────────────────────────────────────
function OverviewTab() {
  const [metrics, setMetrics] = useState<any>(null);
  const [launchStatus, setLaunchStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>({ chartData: [], kpis: null });

  useEffect(() => {
    Promise.all([
      api.get('/admin/dashboard'),
      api.get('/analytics/admin'),
      api.get('/admin/launch-status')
    ]).then(([resMetrics, resAnalytics, resLaunch]) => {
      setMetrics(resMetrics.data.data);
      setAnalytics(resAnalytics.data.data);
      setLaunchStatus(resLaunch.data.data);
      setLoading(false);
    }).catch(err => {
      console.error(err);
      setLoading(false);
    });
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="w-10 h-10 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const cards = [
    { title: 'Customers', value: <><span className="text-3xl font-black">{metrics?.activeCustomers || 0}</span><span className="text-xl font-bold opacity-50"> / {metrics?.totalCustomers || 0}</span></>, icon: <Users />, color: 'bg-blue-50 text-blue-600 border-blue-100' },
    { title: 'Restaurants', value: <><span className="text-3xl font-black">{metrics?.activeRestaurants || 0}</span><span className="text-xl font-bold opacity-50"> / {metrics?.totalRestaurants || 0}</span></>, icon: <Store />, color: 'bg-green-50 text-green-600 border-green-100' },
    { title: 'Delivery Fleet', value: <><span className="text-3xl font-black">{metrics?.activeDeliveryPartners || 0}</span><span className="text-xl font-bold opacity-50"> / {metrics?.totalDeliveryPartners || 0}</span></>, icon: <Bike />, color: 'bg-purple-50 text-purple-600 border-purple-100' },
    { title: 'Total Orders', value: metrics?.totalOrders || 0, icon: <ShoppingBag />, color: 'bg-brand-primary/10 text-brand-primary border-brand-primary/20' },
    { title: 'Avg Order Value', value: `₹${analytics.kpis?.aov?.toFixed(0) || 0}`, icon: <TrendingUp />, color: 'bg-indigo-50 text-indigo-600 border-indigo-100' },
    { title: 'Platform Revenue', value: `₹${analytics.kpis?.estCommission?.toFixed(0) || 0}`, icon: <TrendingUp />, color: 'bg-yellow-50 text-yellow-600 border-yellow-100' },
  ];

  const chartData = analytics.chartData || [];
  const maxRevenue = Math.max(...chartData.map((a: any) => a.revenue), 1);

  return (
    <div className="animate-fade-in-up">
      <div className="mb-8">
        <h1 className="text-3xl font-black text-gray-900">Platform Overview</h1>
        <p className="text-gray-500 font-medium mt-1">Real-time marketplace analytics and health</p>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-8">
        {cards.map((c, i) => (
          <div key={i} className={`p-6 rounded-3xl border shadow-sm flex flex-col ${c.color}`}>
            <div className="w-12 h-12 rounded-2xl bg-white/60 flex items-center justify-center mb-4 shadow-sm">
              {c.icon}
            </div>
            <p className="text-sm font-bold opacity-80 uppercase tracking-wider mb-1">{c.title}</p>
            <p className="text-3xl font-black">{c.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-xl font-black text-gray-900">Launch Day Operations</h2>
            <p className="text-sm text-gray-500 font-medium">Live production controls and order health</p>
          </div>
          <span className="px-3 py-1.5 rounded-lg bg-green-50 text-green-700 border border-green-200 text-xs font-black uppercase">Real-Time System: ACTIVE</span>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
          <div className="rounded-xl bg-orange-50 p-4"><p className="text-xs font-bold text-orange-700">Online Payment</p><p className="font-black text-orange-900">{launchStatus?.onlinePaymentEnabled ? 'ON' : 'OFF - Launch Day'}</p></div>
          <div className="rounded-xl bg-green-50 p-4"><p className="text-xs font-bold text-green-700">Free Delivery</p><p className="font-black text-green-900">{launchStatus?.freeDeliveryEnabled ? 'ACTIVE' : 'OFF'}</p></div>
          <div className="rounded-xl bg-blue-50 p-4"><p className="text-xs font-bold text-blue-700">Delivery Charge</p><p className="font-black text-blue-900">₹{launchStatus?.deliveryCharge ?? 0}</p></div>
          <div className="rounded-xl bg-gray-50 p-4"><p className="text-xs font-bold text-gray-600">Today's Orders</p><p className="font-black text-gray-900">{launchStatus?.todayOrders ?? 0}</p></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-sm font-bold">
          {[
            ['Pending', 'pending'], ['Accepted', 'restaurant_confirmed'], ['Preparing', 'preparing'],
            ['Out for Delivery', 'out_for_delivery'], ['Delivered', 'delivered'], ['Cancelled', 'cancelled']
          ].map(([label, key]) => <div key={key} className="flex justify-between rounded-lg border border-gray-100 px-3 py-2"><span>{label}</span><span>{launchStatus?.statusCounts?.[key] ?? 0}</span></div>)}
        </div>
      </div>

      <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 mb-8">
        <div className="flex items-center justify-between mb-8">
          <div>
            <h3 className="text-xl font-black text-gray-900 flex items-center">
              <TrendingUp className="w-6 h-6 mr-2 text-brand-primary" />
              Revenue Trend (30 Days)
            </h3>
            <p className="text-sm text-gray-500 font-medium mt-1">Platform fee generation over time</p>
          </div>
        </div>
        
        {chartData.length === 0 ? (
          <div className="bg-gray-50 rounded-2xl border border-dashed border-gray-200 h-64 flex items-center justify-center">
            <div className="text-gray-400 font-bold text-center">
              <TrendingUp className="w-12 h-12 mx-auto mb-2 opacity-50" />
              No revenue data available yet.
            </div>
          </div>
        ) : (
          <div className="flex items-end h-64 gap-2 px-2">
            {chartData.map((day: any, idx: number) => {
              const heightPct = (day.revenue / maxRevenue) * 100;
              return (
                <div key={idx} className="flex-1 flex flex-col justify-end items-center group relative h-full pt-10">
                  <div className="opacity-0 group-hover:opacity-100 absolute top-0 bg-gray-900 text-white text-xs font-bold py-1.5 px-3 rounded-lg pointer-events-none whitespace-nowrap transition-opacity z-10 shadow-xl">
                    {day.date}: ₹{day.revenue.toFixed(0)}
                  </div>
                  <div 
                    className="w-full bg-brand-primary/20 rounded-t-lg transition-all group-hover:bg-brand-primary" 
                    style={{ height: `${heightPct}%`, minHeight: '8px' }} 
                  ></div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── RESTAURANTS TAB ─────────────────────────────────────────────────────────
function RestaurantsTab() {
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');

  const fetchRestaurants = () => {
    api.get(`/admin/restaurants?status=${statusFilter === 'all' ? '' : statusFilter}`).then((res) => {
      setRestaurants(res.data.data);
    });
  };

  useEffect(() => {
    fetchRestaurants();
    // eslint-disable-next-line
  }, [statusFilter]);

  const handleAction = (id: string, action: 'approve' | 'reject' | 'suspend') => {
    popup.confirm({
      title: `${action.charAt(0).toUpperCase() + action.slice(1)} Restaurant?`,
      message: `Are you sure you want to ${action} this restaurant?`,
      confirmText: action.charAt(0).toUpperCase() + action.slice(1),
      destructive: action !== 'approve',
      onConfirm: async () => {
        try {
          const payload = action === 'reject' ? { reason: 'Admin rejected' } : {};
          await api.patch(`/admin/restaurants/${id}/${action}`, payload);
          toast.success(`Restaurant ${action}ed`);
          fetchRestaurants();
        } catch (err: any) {
          popup.error('Action Failed', err?.response?.data?.error?.message || `Failed to ${action} restaurant`);
        }
      },
    });
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900">Restaurants</h2>
          <p className="text-gray-500 font-medium mt-1">Manage restaurant partners and approvals</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-1 inline-flex shadow-sm">
          {['pending', 'active', 'rejected', 'suspended', 'all'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-4 py-2 rounded-lg text-sm font-bold capitalize transition-colors ${
                statusFilter === status 
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Restaurant</th>
                <th className="px-6 py-4">Mobile</th>
                <th className="px-6 py-4">Location</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {restaurants.map((r) => (
                <tr key={r.id} className="hover:bg-gray-50/50 transition-colors group">
                  <td className="px-6 py-4">
                    <p className="font-black text-gray-900 text-base">{r.name}</p>
                    <p className="text-sm font-medium text-gray-500 mt-0.5">
                      {r.type} {r.is_pure_veg && <span className="text-green-600 ml-1">🌿 Pure Veg</span>}
                    </p>
                    <p className="text-sm font-medium text-gray-600 mt-1">Owner: {r.owner_name || 'Not provided'}</p>
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-700 whitespace-nowrap">
                    {r.phone || 'Not provided'}
                  </td>
                  <td className="px-6 py-4 text-gray-700 font-medium">
                    {r.city}, {r.state}
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      r.approval_status === 'approved' ? 'bg-green-50 text-green-700 border border-green-200' :
                      r.approval_status === 'pending' ? 'bg-orange-50 text-orange-700 border border-orange-200' :
                      r.approval_status === 'suspended' ? 'bg-gray-100 text-gray-700 border border-gray-300' :
                      'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                      {r.approval_status || r.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                      {(r.approval_status === 'pending' || !r.approval_status) && (
                        <>
                          <button onClick={() => handleAction(r.id, 'approve')} className="bg-green-600 text-white px-4 py-2 rounded-xl font-bold text-sm hover:bg-green-700 shadow-sm shadow-green-600/20">Approve</button>
                          <button onClick={() => handleAction(r.id, 'reject')} className="bg-white border-2 border-red-100 text-red-600 px-4 py-2 rounded-xl font-bold text-sm hover:bg-red-50">Reject</button>
                        </>
                      )}
                      {r.approval_status === 'approved' && (
                        <button onClick={() => handleAction(r.id, 'suspend')} className="bg-white border-2 border-orange-100 text-orange-600 px-4 py-2 rounded-xl font-bold text-sm hover:bg-orange-50">Suspend</button>
                      )}
                      {r.approval_status === 'suspended' && (
                        <button onClick={() => handleAction(r.id, 'approve')} className="bg-green-600 text-white px-4 py-2 rounded-xl font-bold text-sm hover:bg-green-700 shadow-sm shadow-green-600/20">Reactivate</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {restaurants.length === 0 && (
                <tr><td colSpan={5} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No restaurants found in this category.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── DELIVERY TAB ────────────────────────────────────────────────────────────
function DeliveryTab() {
  const [partners, setPartners] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');

  const fetchPartners = () => {
    api.get(`/admin/delivery-partners?status=${statusFilter === 'all' ? '' : statusFilter}`).then((res) => {
      setPartners(res.data.data);
    });
  };

  useEffect(() => {
    fetchPartners();
    // eslint-disable-next-line
  }, [statusFilter]);

  const handleAction = (id: string, action: 'approve' | 'reject') => {
    popup.confirm({
      title: `${action === 'approve' ? 'Approve' : 'Reject'} Delivery Partner?`,
      message: `Are you sure you want to ${action} this partner?`,
      confirmText: action === 'approve' ? 'Approve' : 'Reject',
      destructive: action !== 'approve',
      onConfirm: async () => {
        try {
          const payload = action === 'reject' ? { reason: 'Admin rejected' } : {};
          await api.patch(`/admin/delivery-partners/${id}/${action}`, payload);
          toast.success(`Partner ${action}ed`);
          fetchPartners();
        } catch (err: any) {
          popup.error('Action Failed', err?.response?.data?.error?.message || `Failed to ${action} partner`);
        }
      },
    });
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900">Delivery Fleet</h2>
          <p className="text-gray-500 font-medium mt-1">Manage delivery partner applications</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-1 inline-flex shadow-sm">
          {['pending', 'active', 'rejected', 'all'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-4 py-2 rounded-lg text-sm font-bold capitalize transition-colors ${
                statusFilter === status 
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Partner</th>
                <th className="px-6 py-4">Vehicle Details</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {partners.map((p) => (
                <tr key={p.id} className="hover:bg-gray-50/50 transition-colors group">
                  <td className="px-6 py-4">
                    <p className="font-black text-gray-900 text-base">{p.name || 'Unnamed Partner'}</p>
                    <p className="text-sm font-medium text-gray-500 mt-0.5">{p.phone}</p>
                  </td>
                  <td className="px-6 py-4 text-gray-700">
                    <p className="font-bold text-gray-900 uppercase">{p.vehicle_number}</p>
                    <p className="text-sm font-medium text-gray-500 capitalize">{p.vehicle_type}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      p.status === 'active' ? 'bg-green-50 text-green-700 border border-green-200' :
                      p.status === 'pending' ? 'bg-orange-50 text-orange-700 border border-orange-200' :
                      'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                      {p.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    <div className="flex items-center justify-end gap-2 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity">
                      {p.status === 'pending' && (
                        <>
                          <button onClick={() => handleAction(p.id, 'approve')} className="bg-green-600 text-white px-4 py-2 rounded-xl font-bold text-sm hover:bg-green-700 shadow-sm shadow-green-600/20">Approve</button>
                          <button onClick={() => handleAction(p.id, 'reject')} className="bg-white border-2 border-red-100 text-red-600 px-4 py-2 rounded-xl font-bold text-sm hover:bg-red-50">Reject</button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {partners.length === 0 && (
                <tr><td colSpan={4} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No delivery partners found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── USERS TAB ───────────────────────────────────────────────────────────────
function UsersTab() {
  const [users, setUsers] = useState<any[]>([]);
  const [search, setSearch] = useState('');

  const fetchUsers = () => {
    api.get(`/admin/users?search=${search}&limit=1000`).then((res) => setUsers(res.data.data));
  };

  useEffect(() => {
    fetchUsers();
    // eslint-disable-next-line
  }, [search]);

  const handleBlock = (id: string, currentlyBlocked: boolean) => {
    const actionLabel = currentlyBlocked ? 'unblock' : 'block';
    popup.confirm({
      title: `${currentlyBlocked ? 'Unblock' : 'Block'} User?`,
      message: `Are you sure you want to ${actionLabel} this user?`,
      confirmText: currentlyBlocked ? 'Unblock' : 'Block',
      destructive: !currentlyBlocked,
      onConfirm: async () => {
        try {
          await api.patch(`/admin/users/${id}/block`, { block: !currentlyBlocked });
          toast.success(`User ${actionLabel}ed`);
          fetchUsers();
        } catch (err: any) {
          popup.error('Action Failed', err?.response?.data?.error?.message || `Failed to ${actionLabel} user`);
        }
      },
    });
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900">Platform Users</h2>
          <p className="text-gray-500 font-medium mt-1">Manage all user accounts globally</p>
        </div>
        <div className="relative">
          <input
            type="text"
            placeholder="Search users..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-64 bg-white border border-gray-200 rounded-xl pl-4 pr-4 py-3 font-medium text-gray-700 outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary shadow-sm"
          />
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">User</th>
                <th className="px-6 py-4">Mobile</th>
                <th className="px-6 py-4">Role</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="font-black text-gray-900 text-base">{u.name || 'Name not provided'}</p>
                    {u.email && <p className="text-sm font-medium text-gray-500">{u.email}</p>}
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-700 whitespace-nowrap">
                    {u.phone || 'Not provided'}
                  </td>
                  <td className="px-6 py-4">
                    <span className="bg-gray-100 text-gray-700 px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider">{u.role}</span>
                  </td>
                  <td className="px-6 py-4">
                    {u.is_active ? (
                      <span className="text-green-600 font-bold text-sm bg-green-50 px-3 py-1.5 rounded-lg">Active</span>
                    ) : (
                      <span className="text-red-600 font-bold text-sm bg-red-50 px-3 py-1.5 rounded-lg">Blocked</span>
                    )}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {u.role !== 'admin' && (
                      <button
                        onClick={() => handleBlock(u.id, !u.is_active)}
                        className={`px-4 py-2 rounded-xl font-bold text-sm transition-colors ${
                          u.is_active 
                            ? 'bg-white border-2 border-red-100 text-red-600 hover:bg-red-50' 
                            : 'bg-green-600 text-white hover:bg-green-700 shadow-sm shadow-green-600/20'
                        }`}
                      >
                        {u.is_active ? 'Block Access' : 'Unblock Access'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr><td colSpan={5} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No users found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── SUPPORT TAB ─────────────────────────────────────────────────────────────
function SupportTab() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [resolvingTicket, setResolvingTicket] = useState<{ id: string; order_id?: string | null; category?: string } | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [issueRefund, setIssueRefund] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [resolving, setResolving] = useState(false);

  const fetchTickets = () => {
    api.get(`/admin/support?status=${statusFilter === 'all' ? '' : statusFilter}`).then((res) => setTickets(res.data.data));
  };

  useEffect(() => {
    fetchTickets();
    // eslint-disable-next-line
  }, [statusFilter]);

  const openResolveModal = (ticket: any) => {
    setResolvingTicket({ id: ticket.id, order_id: ticket.order_id, category: ticket.category });
    setResolutionNotes('');
    setIssueRefund(false);
    setResolveError('');
  };

  const handleResolveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingTicket) return;
    setResolveError('');
    setResolving(true);
    try {
      await api.patch(`/admin/support/${resolvingTicket.id}/resolve`, {
        resolution_notes: resolutionNotes.trim() || 'Resolved by admin',
        issue_refund: resolvingTicket.order_id ? issueRefund : false,
      });
      toast.success('Support ticket resolved');
      setResolvingTicket(null);
      fetchTickets();
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || 'Failed to resolve ticket';
      setResolveError(msg);
      popup.error('Resolution Failed', msg);
    } finally {
      setResolving(false);
    }
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900">Support Center</h2>
          <p className="text-gray-500 font-medium mt-1">Resolve customer issues and manage refunds</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-1 inline-flex shadow-sm">
          {['open', 'resolved', 'all'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-4 py-2 rounded-lg text-sm font-bold capitalize transition-colors ${
                statusFilter === status 
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Ticket details</th>
                <th className="px-6 py-4">Customer Info</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tickets.map((t) => (
                <tr key={t.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4 max-w-sm">
                    <p className="font-black text-gray-900 uppercase tracking-wide flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-brand-primary" />
                      {t.category.replace('_', ' ')}
                    </p>
                    <p className="text-sm font-medium text-gray-600 mt-2 line-clamp-2">{t.description}</p>
                    {t.order_id && <p className="text-xs font-bold text-gray-400 mt-2 bg-gray-100 inline-block px-2 py-0.5 rounded">Order: {t.order_id.split('-')[0].toUpperCase()}</p>}
                  </td>
                  <td className="px-6 py-4">
                    <p className="font-bold text-gray-900">{t.customer?.name}</p>
                    <p className="text-sm font-medium text-gray-500">{t.customer?.phone}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      t.status === 'resolved' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-orange-50 text-orange-700 border border-orange-200'
                    }`}>
                      {t.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right">
                    {t.status === 'open' ? (
                      <button
                        onClick={() => openResolveModal(t)}
                        className="bg-brand-primary text-white px-5 py-2.5 rounded-xl font-bold text-sm hover:bg-brand-secondary shadow-sm shadow-brand-primary/20"
                      >
                        Resolve Ticket
                      </button>
                    ) : (
                      <div className="text-sm font-medium text-gray-500 bg-gray-50 p-3 rounded-xl border border-gray-100 max-w-[200px] ml-auto text-left">
                        <span className="font-bold text-gray-900 block mb-1">Resolution:</span>
                        {t.resolution_notes}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {tickets.length === 0 && (
                <tr><td colSpan={4} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No support tickets found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {resolvingTicket && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <form onSubmit={handleResolveSubmit} className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <h3 className="text-xl font-black text-gray-900">Resolve Support Ticket</h3>
            {resolveError && (
              <div className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm font-bold">
                {resolveError}
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5">Resolution Notes</label>
              <textarea
                required
                rows={4}
                value={resolutionNotes}
                onChange={(e) => setResolutionNotes(e.target.value)}
                placeholder="Describe actions taken or refund details..."
                className="w-full border border-gray-200 rounded-xl p-3 bg-gray-50 font-medium text-sm focus:ring-2 focus:ring-brand-primary outline-none resize-none"
              />
            </div>
            {resolvingTicket.order_id && (
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-orange-50/70 border border-orange-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={issueRefund}
                  onChange={(e) => setIssueRefund(e.target.checked)}
                  className="w-4 h-4 text-brand-primary rounded border-gray-300"
                />
                <span className="text-sm font-bold text-gray-800">Cancel &amp; issue refund for linked order</span>
              </label>
            )}
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setResolvingTicket(null)}
                disabled={resolving}
                className="flex-1 py-2.5 rounded-xl bg-gray-100 text-gray-700 font-bold hover:bg-gray-200 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={resolving}
                className="flex-1 py-2.5 rounded-xl bg-brand-primary text-white font-bold hover:bg-brand-secondary disabled:opacity-50"
              >
                {resolving ? 'Resolving...' : 'Confirm Resolve'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ─── ORDERS TAB ──────────────────────────────────────────────────────────────
function OrdersTab() {
  const [orders, setOrders] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');

  const fetchOrders = () => {
    api.get(`/admin/orders?status=${statusFilter === 'all' ? '' : statusFilter}`).then((res) => {
      setOrders(res.data.data || []);
    }).catch(err => console.error(err));
  };

  useEffect(() => {
    fetchOrders();

    socketService.setReconnectCallback(fetchOrders);

    const socket = socketService.getSocket();
    if (socket) {
      const handleNewOrder = (payload: any) => {
        setOrders(prev => {
          if (prev.find(o => o.id === payload.orderId)) return prev;
          const newOrder = {
            id: payload.orderId,
            status: payload.status,
            created_at: payload.created_at,
            total_amount: payload.totalAmount,
            customer: payload.customer,
            restaurant: payload.restaurant,
          };
          return [newOrder, ...prev];
        });
      };

      const handleStatusUpdate = (payload: any) => {
        setOrders(prev => prev.map(o => o.id === payload.orderId ? { ...o, status: payload.status } : o));
      };

      socket.on('order:created', handleNewOrder);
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
      ];
      events.forEach(event => socket.on(event, handleStatusUpdate));

      return () => {
        socket.off('order:created', handleNewOrder);
        events.forEach(event => socket.off(event, handleStatusUpdate));
        socketService.setReconnectCallback(null as any);
      };
    }
    // eslint-disable-next-line
  }, [statusFilter]);

  const getStatusColor = (status: string) => {
    const colors: Record<string, string> = {
      pending: 'bg-yellow-50 text-yellow-700 border-yellow-200',
      restaurant_confirmed: 'bg-blue-50 text-blue-700 border-blue-200',
      accepted: 'bg-blue-50 text-blue-700 border-blue-200',
      preparing: 'bg-purple-50 text-purple-700 border-purple-200',
      ready: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      ready_for_pickup: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      rider_assigned: 'bg-sky-50 text-sky-700 border-sky-200',
      picked_up: 'bg-amber-50 text-amber-700 border-amber-200',
      out_for_delivery: 'bg-orange-50 text-orange-700 border-orange-200',
      delivered: 'bg-green-50 text-green-700 border-green-200',
      cancelled: 'bg-red-50 text-red-700 border-red-200',
      rejected: 'bg-red-50 text-red-700 border-red-200',
    };
    return colors[status?.toLowerCase()] || 'bg-gray-50 text-gray-700 border-gray-200';
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900 flex items-center">
            Platform Orders 
            <RefreshCw className="w-5 h-5 ml-3 text-brand-primary animate-spin-slow" />
          </h2>
          <p className="text-gray-500 font-medium mt-1">Live monitoring of all marketplace orders</p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-white border border-gray-200 rounded-xl px-4 py-3 font-bold text-gray-700 outline-none focus:border-brand-primary shadow-sm"
        >
          <option value="all">All Orders</option>
          <option value="pending">Pending</option>
          <option value="restaurant_confirmed">Confirmed</option>
          <option value="preparing">Preparing</option>
          <option value="ready">Ready</option>
          <option value="rider_assigned">Rider Assigned</option>
          <option value="picked_up">Picked Up</option>
          <option value="out_for_delivery">Out for Delivery</option>
          <option value="delivered">Delivered</option>
          <option value="cancelled">Cancelled</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Order ID & Time</th>
                <th className="px-6 py-4">Customer</th>
                <th className="px-6 py-4">Mobile</th>
                <th className="px-6 py-4">Restaurant</th>
                <th className="px-6 py-4">Amount</th>
                <th className="px-6 py-4 text-right">Live Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {orders.map((o) => (
                <tr key={o.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4">
                    <p className="font-black text-gray-900">#{o.id?.split('-')[0].toUpperCase()}</p>
                    <p className="text-sm font-medium text-gray-500 mt-0.5">{new Date(o.created_at).toLocaleString()}</p>
                  </td>
                  <td className="px-6 py-4">
                    <p className="font-bold text-gray-800">{o.customer?.name || 'Customer'}</p>
                  </td>
                  <td className="px-6 py-4 text-sm font-medium text-gray-700 whitespace-nowrap">
                    {o.customer?.phone || 'Not provided'}
                  </td>
                  <td className="px-6 py-4">
                    <p className="font-bold text-gray-800">{o.restaurant?.name}</p>
                  </td>
                  <td className="px-6 py-4 font-black text-gray-900 text-lg">
                    ₹{o.total_amount}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider border ${getStatusColor(o.status)}`}>
                      {o.status?.replace(/_/g, ' ')}
                    </span>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr><td colSpan={6} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No orders found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── PROFILE TAB ─────────────────────────────────────────────────────────────
function ProfileTab() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const [profile, setProfile] = useState({
    name: '',
    phone: '',
    email: '',
    profile_photo_url: null as string | null
  });

  useEffect(() => {
    fetchProfile();
  }, []);

  const fetchProfile = async () => {
    try {
      const res = await api.get('/admin/profile');
      setProfile({
        name: res.data.data.name || '',
        phone: res.data.data.phone || '',
        email: res.data.data.email || '',
        profile_photo_url: res.data.data.profile_photo_url
      });
    } catch (err) {
      setError('Failed to load profile');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await api.put('/admin/profile', {
        name: profile.name,
        phone: profile.phone,
        email: profile.email
      });
      setSuccess('Profile updated successfully');
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (file: File) => {
    setError(null);
    setUploadingPhoto(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await api.post('/admin/profile/photo', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      setProfile(prev => ({ ...prev, profile_photo_url: res.data.data.profile_photo_url }));
      setSuccess('Photo uploaded successfully');
    } catch (err: any) {
      setError(err.response?.data?.error?.message || 'Failed to upload photo');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handlePhotoDelete = () => {
    popup.confirm({
      title: 'Delete Profile Photo?',
      message: 'Are you sure you want to delete your profile photo?',
      confirmText: 'Delete',
      destructive: true,
      onConfirm: async () => {
        setError(null);
        setUploadingPhoto(true);
        try {
          await api.delete('/admin/profile/photo');
          setProfile(prev => ({ ...prev, profile_photo_url: null }));
          setSuccess('Photo removed successfully');
          toast.success('Photo removed successfully');
        } catch (err: any) {
          setError(err.response?.data?.error?.message || 'Failed to remove photo');
        } finally {
          setUploadingPhoto(false);
        }
      },
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="w-10 h-10 border-4 border-brand-primary border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in-up">
      <div className="mb-8">
        <h2 className="text-3xl font-black text-gray-900">Admin Profile</h2>
        <p className="text-gray-500 font-medium mt-1">Manage your administrator account</p>
      </div>

      {error && (
        <div className="mb-6 p-4 bg-red-50 text-red-700 rounded-2xl flex items-center gap-3 border border-red-100">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="font-bold text-sm">{error}</p>
        </div>
      )}
      
      {success && (
        <div className="mb-6 p-4 bg-green-50 text-green-700 rounded-2xl flex items-center gap-3 border border-green-100">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <p className="font-bold text-sm">{success}</p>
        </div>
      )}

      <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100 max-w-3xl">
        <div className="flex flex-col md:flex-row gap-8 items-start">
          <div className="flex flex-col items-center">
            <ImageUploadButton
              label="Avatar"
              currentUrl={profile.profile_photo_url}
              onUpload={handlePhotoUpload}
              onDelete={handlePhotoDelete}
              uploading={uploadingPhoto}
            />
          </div>

          <div className="flex-1 w-full space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                  <User className="w-4 h-4 text-gray-400" />
                  Full Name
                </label>
                <input
                  type="text"
                  value={profile.name}
                  onChange={e => setProfile({...profile, name: e.target.value})}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition-all"
                />
              </div>

              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                  <Phone className="w-4 h-4 text-gray-400" />
                  Phone Number
                </label>
                <input
                  type="text"
                  value={profile.phone}
                  onChange={e => setProfile({...profile, phone: e.target.value})}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition-all"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                  <Mail className="w-4 h-4 text-gray-400" />
                  Email Address
                </label>
                <input
                  type="email"
                  value={profile.email}
                  onChange={e => setProfile({...profile, email: e.target.value})}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-brand-primary focus:border-transparent transition-all"
                />
              </div>
            </div>

            <div className="pt-6 border-t border-gray-100 flex justify-end">
              <button
                onClick={handleSave}
                disabled={saving || !profile.name || !profile.phone}
                className="flex items-center gap-2 bg-brand-primary text-white px-6 py-3 rounded-xl font-bold hover:bg-brand-secondary transition-colors disabled:opacity-50 shadow-sm"
              >
                {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
                Save Changes
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── AUDIT LOGS TAB ─────────────────────────────────────────────────────────
function AuditTab() {
  const [logs, setLogs] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState('');
  const limit = 20;

  useEffect(() => {
    api.get(`/admin/audit-logs?page=${page}&limit=${limit}${actionFilter ? `&action=${actionFilter}` : ''}`)
      .then(res => {
        setLogs(res.data.data || []);
        setTotal(res.data.total || 0);
      })
      .catch(console.error);
  }, [page, actionFilter]);

  const totalPages = Math.ceil(total / limit) || 1;

  return (
    <div className="animate-fade-in-up">
      <div className="flex justify-between items-end mb-8">
        <div>
          <h2 className="text-3xl font-black text-gray-900">System Audit Logs</h2>
          <p className="text-gray-500 font-medium mt-1">Immutable record of critical administrative actions.</p>
        </div>
        <div className="flex gap-4">
          <select 
            value={actionFilter} 
            onChange={(e) => { setActionFilter(e.target.value); setPage(1); }}
            className="bg-white border border-gray-200 rounded-xl px-4 py-2 font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-brand-primary"
          >
            <option value="">All Actions</option>
            <option value="REFUND_PROCESSED">Refunds</option>
            <option value="ORDER_CANCELLED">Cancellations</option>
          </select>
        </div>
      </div>

      <WhatsAppAlertsPanel />

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100">
                <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-wider">Timestamp</th>
                <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-wider">Admin</th>
                <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-wider">Action</th>
                <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-wider">Target</th>
                <th className="px-6 py-4 text-xs font-black text-gray-400 uppercase tracking-wider">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-50/50 transition-colors">
                  <td className="px-6 py-4 text-sm font-medium text-gray-500">
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                  <td className="px-6 py-4">
                    <p className="font-bold text-gray-900">{log.admin?.name || 'System'}</p>
                    <p className="text-xs font-medium text-gray-500">{log.admin?.email}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-3 py-1 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      log.action === 'REFUND_PROCESSED' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'
                    }`}>
                      {log.action}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <p className="text-sm font-bold text-gray-700">{log.target_type}</p>
                    <p className="text-xs font-medium text-gray-500 truncate max-w-[120px]" title={log.target_id}>{log.target_id}</p>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-600 font-medium">
                    <pre className="bg-gray-50 p-2 rounded-lg text-xs overflow-x-auto border border-gray-100">
                      {JSON.stringify(log.details, null, 2)}
                    </pre>
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr><td colSpan={5} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No audit logs found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        
        {/* Pagination Controls */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between bg-gray-50/50">
          <p className="text-sm font-medium text-gray-500">
            Showing <span className="font-bold text-gray-900">{total === 0 ? 0 : (page - 1) * limit + 1}</span> to <span className="font-bold text-gray-900">{Math.min(page * limit, total)}</span> of <span className="font-bold text-gray-900">{total}</span> entries
          </p>
          <div className="flex gap-2">
            <button 
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="px-4 py-2 rounded-lg text-sm font-bold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              Previous
            </button>
            <button 
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages || total === 0}
              className="px-4 py-2 rounded-lg text-sm font-bold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WhatsAppAlertsPanel() {
  const [alerts, setAlerts] = useState<any[]>([]);

  useEffect(() => {
    api.get('/admin/whatsapp-alerts?limit=50')
      .then(res => setAlerts(res.data.data || []))
      .catch(console.error);
  }, []);

  return (
    <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden mb-8">
      <div className="px-6 py-5 border-b border-gray-100">
        <h3 className="text-xl font-black text-gray-900">WhatsApp Order Alerts</h3>
        <p className="text-sm text-gray-500 font-medium mt-1">Backup delivery status for every new order recipient.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-gray-50 text-gray-500 text-xs font-black uppercase tracking-wider">
            <tr>
              <th className="px-6 py-4">Order</th>
              <th className="px-6 py-4">Restaurant</th>
              <th className="px-6 py-4">Mobile</th>
              <th className="px-6 py-4">Status</th>
              <th className="px-6 py-4">Attempts</th>
              <th className="px-6 py-4">Timestamp / Error</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {alerts.map(alert => (
              <tr key={alert.id} className="hover:bg-gray-50/50">
                <td className="px-6 py-4 text-sm font-bold text-gray-900">#{alert.order_id.slice(0, 8).toUpperCase()}</td>
                <td className="px-6 py-4 text-sm font-medium text-gray-700">{alert.order?.restaurant?.name || 'Unknown'}</td>
                <td className="px-6 py-4 text-sm font-medium text-gray-700">{alert.recipient_phone}</td>
                <td className="px-6 py-4">
                  <span className={`px-3 py-1 rounded-lg text-xs font-bold uppercase ${alert.status === 'sent' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                    {alert.status === 'failed' ? 'WhatsApp Notification Failed' : alert.status}
                  </span>
                </td>
                <td className="px-6 py-4 text-sm font-bold text-gray-700">{alert.attempts}</td>
                <td className="px-6 py-4 text-xs text-gray-500">
                  <div>{new Date(alert.sent_at || alert.updated_at || alert.created_at).toLocaleString()}</div>
                  {alert.last_error && <div className="text-red-600 mt-1 max-w-xs truncate" title={alert.last_error}>{alert.last_error}</div>}
                </td>
              </tr>
            ))}
            {alerts.length === 0 && <tr><td colSpan={6} className="px-6 py-8 text-center text-gray-400 font-bold">No WhatsApp alert logs yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── CONFIG TAB ──────────────────────────────────────────────────────────────
function ConfigTab() {
  const [configs, setConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState('');

  const fetchConfigs = () => {
    setLoading(true);
    api.get('/admin/config').then(res => {
      const defaultKeys = [
        { key: 'PLATFORM_FEE_PERCENT', value: '10', description: 'Percentage cut platform takes from each order' },
        { key: 'BASE_DELIVERY_FEE', value: '30', description: 'Base flat fee charged for delivery' },
        { key: 'MAX_DELIVERY_RADIUS_KM', value: '10', description: 'Maximum distance allowed for delivery (in km)' },
        { key: 'ONLINE_PAYMENT_ENABLED', value: 'false', description: 'Online Payment: OFF - Launch Day' },
        { key: 'FREE_DELIVERY_ENABLED', value: 'true', description: 'Free Delivery status' },
        { key: 'SHED_RECOMMENDATIONS', value: 'false', description: 'Kill-switch: shed AI recommendations under peak load' },
        { key: 'DISABLE_COD', value: 'false', description: 'Kill-switch: disable Cash on Delivery' },
        { key: 'DISABLE_ONLINE_PAYMENTS', value: 'false', description: 'Kill-switch: disable online payments' },
        { key: 'SURGE_OVERRIDE', value: '1.0', description: 'Global surge multiplier override' },
        { key: 'LAUNCH_DAY_END_DATE', value: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()), description: 'Launch-day mode remains active through this India date' }
      ];
      const fetched = res.data.data || [];
      const merged = defaultKeys.map(dk => {
        const found = fetched.find((f: any) => f.key === dk.key);
        return found ? found : dk;
      });
      setConfigs(merged);
      setLoading(false);
    }).catch(err => {
      console.error(err);
      setLoading(false);
    });
  };

  useEffect(() => { fetchConfigs(); }, []);

  const handleChange = (key: string, value: string) => {
    setConfigs(configs.map(c => c.key === key ? { ...c, value } : c));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.put('/admin/config', { configs });
      setToast('Configuration saved successfully');
      setTimeout(() => setToast(''), 3000);
      fetchConfigs();
    } catch (error) {
      setToast('Failed to save configuration');
      setTimeout(() => setToast(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-brand-primary" /></div>;
  }

  return (
    <div className="animate-fade-in-up">
      <div className="mb-8">
        <h1 className="text-3xl font-black text-gray-900">Platform Configuration</h1>
        <p className="text-gray-500 font-medium mt-1">Adjust core economic and operational variables</p>
      </div>

      {toast && (
        <div className="mb-6 p-4 bg-green-700 text-white rounded-xl shadow-lg flex items-center gap-3">
          <div className="w-2 h-2 bg-brand-primary rounded-full animate-pulse"></div>
          <span className="font-bold">{toast}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white rounded-3xl p-8 border border-gray-100 shadow-sm max-w-2xl">
        <div className="space-y-6">
          {configs.map(config => (
            <div key={config.key} className="pb-6 border-b border-gray-100 last:border-0 last:pb-0">
              <label className="block text-sm font-black text-gray-900 mb-1">{config.key.replace(/_/g, ' ')}</label>
              <p className="text-xs text-gray-500 font-medium mb-3">{config.description}</p>
              <input
                type={config.key === 'LAUNCH_DAY_END_DATE' ? 'date' : config.key.includes('ENABLED') ? 'checkbox' : 'number'}
                required
                checked={config.key.includes('ENABLED') ? config.value === 'true' : undefined}
                value={config.key.includes('ENABLED') ? undefined : config.value}
                onChange={e => handleChange(config.key, config.key.includes('ENABLED') ? String(e.target.checked) : e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-brand-primary focus:outline-none transition-all"
              />
            </div>
          ))}
        </div>

        <div className="mt-8 pt-6 border-t border-gray-100">
          <button 
            type="submit" 
            disabled={saving}
            className="w-full py-4 bg-brand-primary text-white rounded-xl font-bold hover:bg-brand-secondary transition-all shadow-lg shadow-brand-primary/20 flex justify-center items-center gap-2"
          >
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <Save className="w-5 h-5" />}
            {saving ? 'Saving...' : 'Save Configuration'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ─── PAYOUTS TAB ─────────────────────────────────────────────────────────────
function PayoutsTab() {
  const [assignments, setAssignments] = useState<any[]>([]);
  const [failedRefunds, setFailedRefunds] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [retryingRefundId, setRetryingRefundId] = useState<string | null>(null);

  const fetchPayouts = () => {
    api.get(`/admin/payouts?status=${statusFilter === 'all' ? '' : statusFilter}`).then((res) => {
      setAssignments(res.data.data || []);
    });
    api.get('/admin/refunds/failed').then((res) => {
      setFailedRefunds(res.data.data || []);
    }).catch(() => {});
  };

  useEffect(() => {
    fetchPayouts();
    // eslint-disable-next-line
  }, [statusFilter]);

  const handlePay = (assignmentId: string) => {
    popup.confirm({
      title: 'Trigger Partner Payout?',
      message: 'Are you sure you want to trigger payout for this assignment?',
      confirmText: 'Trigger Payout',
      onConfirm: async () => {
        setProcessingId(assignmentId);
        try {
          await api.post('/payments/payout', { assignment_id: assignmentId });
          toast.success('Payout triggered successfully');
          fetchPayouts();
        } catch (err: any) {
          const msg = err.response?.data?.error?.message || err.response?.data?.error || 'Failed to trigger payout';
          popup.error('Payout Failed', msg);
          fetchPayouts(); // refresh state in case of duplicate click
        } finally {
          setProcessingId(null);
        }
      },
    });
  };

  const handleRetryRefund = (orderId: string) => {
    popup.confirm({
      title: 'Retry Razorpay Refund?',
      message: 'Re-queue Razorpay refund for this order?',
      confirmText: 'Queue Refund',
      onConfirm: async () => {
        setRetryingRefundId(orderId);
        try {
          await api.post(`/admin/refunds/${orderId}/retry`);
          toast.success('Refund retry queued successfully');
          fetchPayouts();
        } catch (err: any) {
          const msg = err.response?.data?.error?.message || err.response?.data?.error || 'Failed to retry refund';
          popup.error('Refund Retry Failed', msg);
        } finally {
          setRetryingRefundId(null);
        }
      },
    });
  };

  return (
    <div className="animate-fade-in-up">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
        <div>
          <h2 className="text-3xl font-black text-gray-900">Partner Payouts</h2>
          <p className="text-gray-500 font-medium mt-1">Manage and disburse delivery partner earnings</p>
        </div>
        <div className="bg-white border border-gray-200 rounded-xl p-1 inline-flex shadow-sm flex-wrap">
          {['pending', 'processing', 'success', 'failed', 'reversed', 'all'].map(status => (
            <button
              key={status}
              onClick={() => setStatusFilter(status)}
              className={`px-4 py-2 rounded-lg text-sm font-bold capitalize transition-colors ${
                statusFilter === status 
                  ? 'bg-brand-primary text-white shadow-sm'
                  : 'text-gray-600 hover:bg-gray-50'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {failedRefunds.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-3xl p-6 mb-8">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-black text-red-900">Failed Customer Refunds ({failedRefunds.length})</h3>
              <p className="text-sm text-red-700 font-medium">Orders whose Razorpay refund failed and require manual retry</p>
            </div>
          </div>
          <div className="space-y-3">
            {failedRefunds.map((order) => (
              <div key={order.id} className="bg-white rounded-2xl p-4 border border-red-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-black text-gray-900">Order #{order.id?.split('-')[0].toUpperCase()} • ₹{Number(order.total_amount || 0).toFixed(2)}</p>
                  <p className="text-sm text-gray-600">{order.customer?.name || 'Customer'} ({order.customer?.phone || 'N/A'}) • {order.restaurant?.name || 'Restaurant'}</p>
                  {order.refund_failure_reason && (
                    <p className="text-xs font-medium text-red-600 mt-1">Reason: {order.refund_failure_reason}</p>
                  )}
                </div>
                <button
                  onClick={() => handleRetryRefund(order.id)}
                  disabled={retryingRefundId === order.id}
                  className="bg-red-600 text-white px-4 py-2 rounded-xl font-bold text-sm hover:bg-red-700 disabled:opacity-50 inline-flex items-center gap-2 shrink-0"
                >
                  {retryingRefundId === order.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  Retry Refund
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-gray-50/50 text-gray-500 text-xs font-black uppercase tracking-wider border-b border-gray-100">
              <tr>
                <th className="px-6 py-4">Delivery Partner</th>
                <th className="px-6 py-4">Order & Time</th>
                <th className="px-6 py-4">Earnings</th>
                <th className="px-6 py-4">Status</th>
                <th className="px-6 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {assignments.map((a) => (
                <tr key={a.id} className="hover:bg-gray-50/50 transition-colors group">
                  <td className="px-6 py-4">
                    <p className="font-black text-gray-900 text-base">{a.partner?.name || 'Unknown'}</p>
                    <p className="text-sm font-medium text-gray-500 mt-0.5">{a.partner?.phone}</p>
                  </td>
                  <td className="px-6 py-4 text-gray-700">
                    <p className="font-bold text-gray-900">#{a.order?.id?.split('-')[0].toUpperCase()}</p>
                    <p className="text-sm font-medium text-gray-500">{new Date(a.assigned_at || a.created_at).toLocaleString()}</p>
                  </td>
                  <td className="px-6 py-4 text-gray-700">
                    <p className="font-black text-gray-900 text-lg">₹{a.earning_amount}</p>
                  </td>
                  <td className="px-6 py-4">
                    <span className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider ${
                      a.payout_status === 'success' ? 'bg-green-50 text-green-700 border border-green-200' :
                      a.payout_status === 'processing' ? 'bg-blue-50 text-blue-700 border border-blue-200' :
                      a.payout_status === 'failed' || a.payout_status === 'reversed' ? 'bg-red-50 text-red-700 border border-red-200' :
                      'bg-orange-50 text-orange-700 border border-orange-200'
                    }`}>
                      {a.payout_status || 'unpaid'}
                    </span>
                    {a.payout_reference_id && <p className="text-xs text-gray-400 mt-1">{a.payout_reference_id}</p>}
                  </td>
                  <td className="px-6 py-4 text-right">
                    {(a.payout_status === 'pending' || a.payout_status === 'failed' || a.payout_status === 'reversed' || !a.payout_status) && (
                      <button 
                        onClick={() => handlePay(a.id)}
                        disabled={processingId === a.id}
                        className="bg-brand-primary text-white px-4 py-2 rounded-xl font-bold text-sm hover:bg-brand-secondary shadow-sm shadow-brand-primary/20 disabled:opacity-50 flex items-center justify-center gap-2 ml-auto"
                      >
                        {processingId === a.id ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                        Pay Partner
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {assignments.length === 0 && (
                <tr><td colSpan={5} className="px-6 py-12 text-center text-gray-400 font-bold text-lg">No payout records found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
