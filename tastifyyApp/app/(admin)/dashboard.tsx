import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
  TextInput,
  Modal,
  Image,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import AdminUsersTab from '../../components/admin/AdminUsersTab';
import AdminPayoutsTab from '../../components/admin/AdminPayoutsTab';
import AdminSupportTab from '../../components/admin/AdminSupportTab';
import AdminAuditTab from '../../components/admin/AdminAuditTab';
import { AdminConfigTab, AdminProfileTab } from '../../components/admin/AdminConfigAndProfileTabs';

type AdminTab =
  | 'overview'
  | 'restaurants'
  | 'delivery'
  | 'orders'
  | 'users'
  | 'payouts'
  | 'support'
  | 'audit'
  | 'config'
  | 'profile';

export default function AdminDashboardScreen() {
  const { user, logout } = useAuthStore();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Data states
  const [metrics, setMetrics] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [launchStatus, setLaunchStatus] = useState<any>(null);
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [restaurantFilter, setRestaurantFilter] = useState('pending');
  const [deliveryPartners, setDeliveryPartners] = useState<any[]>([]);
  const [deliveryFilter, setDeliveryFilter] = useState('pending');
  const [orders, setOrders] = useState<any[]>([]);
  const [orderStatusFilter, setOrderStatusFilter] = useState('all');
  const [docPreview, setDocPreview] = useState<{ title: string; url: string } | null>(null);
  const [tabRefreshNonce, setTabRefreshNonce] = useState(0);

  const fetchOverview = async () => {
    try {
      const [metricsRes, analyticsRes, launchRes] = await Promise.allSettled([
        api.get('/admin/dashboard'),
        api.get('/analytics/admin'),
        api.get('/admin/launch-status'),
      ]);

      if (metricsRes.status === 'fulfilled' && metricsRes.value.data?.success) {
        setMetrics(metricsRes.value.data.data);
      }
      if (analyticsRes.status === 'fulfilled' && analyticsRes.value.data?.success) {
        setAnalytics(analyticsRes.value.data.data);
      }
      if (launchRes.status === 'fulfilled' && launchRes.value.data?.success) {
        setLaunchStatus(launchRes.value.data.data);
      }
    } catch (err) {
      console.error('Failed to load admin overview', err);
    }
  };

  const fetchRestaurants = async () => {
    try {
      const query = restaurantFilter === 'all' ? '' : `?status=${restaurantFilter}`;
      const res = await api.get(`/admin/restaurants${query}`);
      if (res.data?.success) {
        setRestaurants(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load restaurants', err);
    }
  };

  const fetchDeliveryPartners = async () => {
    try {
      const query = deliveryFilter === 'all' ? '' : `?status=${deliveryFilter}`;
      const res = await api.get(`/admin/delivery-partners${query}`);
      if (res.data?.success) {
        setDeliveryPartners(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load delivery partners', err);
    }
  };

  const fetchOrders = async () => {
    try {
      const statusParam =
        orderStatusFilter && orderStatusFilter !== 'all' ? `&status=${orderStatusFilter}` : '';
      const res = await api.get(`/admin/orders?limit=40${statusParam}`);
      if (res.data?.success) {
        setOrders(res.data.data || []);
      }
    } catch (err) {
      console.error('Failed to load admin orders', err);
    }
  };

  const handleOpenKycDoc = async (doc: any) => {
    const rawUrl = doc?.document_url || doc?.file_url || '';
    if (!rawUrl) {
      popup.error('Unavailable', 'No document file uploaded for this entry.');
      return;
    }
    try {
      const res = await api.get(`/admin/documents/signed-url?path=${encodeURIComponent(rawUrl)}`);
      const signedUrl = res.data?.data?.signedUrl || rawUrl;
      setDocPreview({
        title: String(doc?.document_type || 'KYC Document').replace(/_/g, ' ').toUpperCase(),
        url: signedUrl,
      });
    } catch {
      if (String(rawUrl).startsWith('http')) {
        setDocPreview({
          title: String(doc?.document_type || 'KYC Document').replace(/_/g, ' ').toUpperCase(),
          url: rawUrl,
        });
      } else {
        popup.error('Document Error', 'Unable to fetch signed KYC document URL.');
      }
    }
  };

  const refreshAll = async () => {
    setRefreshing(true);
    if (activeTab === 'overview') await fetchOverview();
    else if (activeTab === 'restaurants') await fetchRestaurants();
    else if (activeTab === 'delivery') await fetchDeliveryPartners();
    else if (activeTab === 'orders') await fetchOrders();
    else setTabRefreshNonce((n) => n + 1);
    setRefreshing(false);
  };

  useEffect(() => {
    setLoading(true);
    fetchOverview().finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab === 'overview') fetchOverview();
    else if (activeTab === 'restaurants') fetchRestaurants();
    else if (activeTab === 'delivery') fetchDeliveryPartners();
    else if (activeTab === 'orders') fetchOrders();
  }, [activeTab, restaurantFilter, deliveryFilter, orderStatusFilter]);

  const handleRestaurantAction = async (id: string, action: 'approve' | 'reject' | 'suspend') => {
    popup.confirm({
      title: `${action.toUpperCase()} Restaurant?`,
      message: `Are you sure you want to ${action} this restaurant on Tastifyy?`,
      confirmText: action.toUpperCase(),
      cancelText: 'Cancel',
      destructive: action === 'reject' || action === 'suspend',
      type: action === 'approve' ? 'success' : 'danger',
      onConfirm: async () => {
        try {
          const payload = action === 'reject' ? { reason: 'Admin rejected' } : {};
          await api.patch(`/admin/restaurants/${id}/${action}`, payload);
          toast.success(`Restaurant ${action}d! 🏪`, 'Platform records updated');
          fetchRestaurants();
        } catch (err: any) {
          popup.error('Action Failed', err.response?.data?.error?.message || `Failed to ${action}`);
        }
      },
    });
  };

  const handleDeliveryAction = async (id: string, action: 'approve' | 'reject') => {
    popup.confirm({
      title: `${action.toUpperCase()} Rider?`,
      message: `Are you sure you want to ${action} this delivery partner?`,
      confirmText: action.toUpperCase(),
      cancelText: 'Cancel',
      destructive: action === 'reject',
      type: action === 'approve' ? 'success' : 'danger',
      onConfirm: async () => {
        try {
          const payload = action === 'reject' ? { reason: 'Admin rejected' } : {};
          await api.patch(`/admin/delivery-partners/${id}/${action}`, payload);
          toast.success(`Delivery partner ${action}d! 🛵`, 'Fleet status updated');
          fetchDeliveryPartners();
        } catch (err: any) {
          popup.error('Action Failed', err.response?.data?.error?.message || `Failed to ${action}`);
        }
      },
    });
  };

  const handleLogout = async () => {
    popup.confirm({
      title: 'Admin Logout',
      message: 'Exit admin console and log out of this session?',
      confirmText: 'Log Out',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        await logout();
        toast.info('Logged Out', 'Admin session ended');
        router.replace('/(auth)/login');
      },
    });
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <View style={styles.adminBadgeRow}>
            <View style={styles.adminPill}>
              <Ionicons name="shield-checkmark" size={14} color={BrandColors.primary} style={{ marginRight: 4 }} />
              <Text style={styles.adminPillText}>SUPER ADMIN</Text>
            </View>
          </View>
          <Text style={styles.title}>Tastifyy Console</Text>
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Ionicons name="log-out-outline" size={22} color={BrandColors.danger} />
        </TouchableOpacity>
      </View>

      {/* Segmented Navigation Bar */}
      <View style={styles.navBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.navScroll}>
          {[
            { key: 'overview', label: 'Overview', icon: 'stats-chart' },
            { key: 'restaurants', label: 'Stores', icon: 'restaurant' },
            { key: 'delivery', label: 'Fleet', icon: 'bicycle' },
            { key: 'orders', label: 'Orders', icon: 'receipt' },
            { key: 'users', label: 'Users', icon: 'people' },
            { key: 'payouts', label: 'Payouts', icon: 'wallet' },
            { key: 'support', label: 'Support', icon: 'chatbubbles' },
            { key: 'audit', label: 'Audit & WA', icon: 'shield' },
            { key: 'config', label: 'Config', icon: 'settings' },
            { key: 'profile', label: 'Profile', icon: 'person-circle' },
          ].map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.navItem, isActive && styles.navItemActive]}
                onPress={() => setActiveTab(tab.key as AdminTab)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={tab.icon as any}
                  size={15}
                  color={isActive ? BrandColors.primary : BrandColors.textMuted}
                  style={{ marginRight: 5 }}
                />
                <Text style={[styles.navText, isActive && styles.navTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Syncing platform state...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} colors={[BrandColors.primary]} />}
          showsVerticalScrollIndicator={false}
        >
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <View>
              {/* Metric Cards */}
              <View style={styles.kpiGrid}>
                {/* Customers */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#EFF6FF' }]}>
                    <Ionicons name="people" size={20} color="#2563EB" />
                  </View>
                  <Text style={styles.kpiValue}>
                    {metrics?.activeCustomers || 0}
                    <Text style={styles.kpiSubValue}> / {metrics?.totalCustomers || 0}</Text>
                  </Text>
                  <Text style={styles.kpiLabel}>Active Customers</Text>
                </View>

                {/* Restaurants */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: BrandColors.secondaryLight }]}>
                    <Ionicons name="restaurant" size={20} color={BrandColors.secondary} />
                  </View>
                  <Text style={styles.kpiValue}>
                    {metrics?.activeRestaurants || 0}
                    <Text style={styles.kpiSubValue}> / {metrics?.totalRestaurants || 0}</Text>
                  </Text>
                  <Text style={styles.kpiLabel}>Partner Stores</Text>
                </View>

                {/* Delivery Fleet */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#F3E8FF' }]}>
                    <Ionicons name="bicycle" size={20} color="#9333EA" />
                  </View>
                  <Text style={styles.kpiValue}>
                    {metrics?.activeDeliveryPartners || 0}
                    <Text style={styles.kpiSubValue}> / {metrics?.totalDeliveryPartners || 0}</Text>
                  </Text>
                  <Text style={styles.kpiLabel}>Active Fleet</Text>
                </View>

                {/* Total Orders */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: BrandColors.backgroundMuted }]}>
                    <Ionicons name="bag-check" size={20} color={BrandColors.primary} />
                  </View>
                  <Text style={styles.kpiValue}>{metrics?.totalOrders || 0}</Text>
                  <Text style={styles.kpiLabel}>Platform Orders</Text>
                </View>

                {/* Avg Order Value */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: '#FEF3C7' }]}>
                    <Ionicons name="trending-up" size={20} color="#D97706" />
                  </View>
                  <Text style={styles.kpiValue}>₹{analytics?.kpis?.aov?.toFixed(0) || 0}</Text>
                  <Text style={styles.kpiLabel}>Average Order Value</Text>
                </View>

                {/* Platform Revenue */}
                <View style={styles.kpiCard}>
                  <View style={[styles.kpiIconBox, { backgroundColor: BrandColors.secondaryLight }]}>
                    <Ionicons name="cash" size={20} color={BrandColors.secondary} />
                  </View>
                  <Text style={styles.kpiValue}>₹{analytics?.kpis?.estCommission?.toFixed(0) || 0}</Text>
                  <Text style={styles.kpiLabel}>Estimated Revenue</Text>
                </View>
              </View>

              {/* Launch Day Operations */}
              {launchStatus && (
                <View style={styles.launchCard}>
                  <View style={styles.launchHeader}>
                    <View>
                      <Text style={styles.launchTitle}>Live Operations Status</Text>
                      <Text style={styles.launchSubtitle}>Sakoli production environment</Text>
                    </View>
                    <View style={styles.liveIndicatorPill}>
                      <Ionicons name="pulse" size={12} color={BrandColors.secondary} style={{ marginRight: 4 }} />
                      <Text style={styles.liveIndicatorText}>ACTIVE</Text>
                    </View>
                  </View>

                  <View style={styles.launchStatusGrid}>
                    <View style={styles.launchMiniItem}>
                      <Text style={styles.miniItemLabel}>Free Delivery</Text>
                      <Text style={[styles.miniItemVal, { color: BrandColors.secondary }]}>
                        {launchStatus.freeDeliveryEnabled ? 'ACTIVE' : 'OFF'}
                      </Text>
                    </View>

                    <View style={styles.launchMiniItem}>
                      <Text style={styles.miniItemLabel}>Online Pay</Text>
                      <Text style={[styles.miniItemVal, { color: BrandColors.primary }]}>
                        {launchStatus.onlinePaymentEnabled ? 'ONLINE' : 'COD Active'}
                      </Text>
                    </View>

                    <View style={styles.launchMiniItem}>
                      <Text style={styles.miniItemLabel}>Fee / Order</Text>
                      <Text style={styles.miniItemVal}>₹{launchStatus.deliveryCharge ?? 0}</Text>
                    </View>

                    <View style={styles.launchMiniItem}>
                      <Text style={styles.miniItemLabel}>Today's Orders</Text>
                      <Text style={styles.miniItemVal}>{launchStatus.todayOrders ?? 0}</Text>
                    </View>
                  </View>

                  {/* Order Status Breakdown */}
                  {launchStatus.statusCounts && (
                    <View style={styles.statusBreakdownBox}>
                      <Text style={styles.breakdownTitle}>Today's Order Pipeline</Text>
                      <View style={styles.breakdownGrid}>
                        {Object.entries(launchStatus.statusCounts).map(([statusKey, count]) => (
                          <View key={statusKey} style={styles.pipelinePill}>
                            <Text style={styles.pipelineStatus}>
                              {statusKey.replace(/_/g, ' ')}
                            </Text>
                            <Text style={styles.pipelineCount}>{count as number}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}

          {/* TAB 2: STORES / RESTAURANTS */}
          {activeTab === 'restaurants' && (
            <View>
              {/* Filter Pills */}
              <View style={styles.filterRow}>
                {['pending', 'approved', 'rejected', 'all'].map((filter) => (
                  <TouchableOpacity
                    key={filter}
                    style={[styles.filterChip, restaurantFilter === filter && styles.filterChipActive]}
                    onPress={() => setRestaurantFilter(filter)}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        restaurantFilter === filter && styles.filterChipTextActive,
                      ]}
                    >
                      {filter.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {restaurants.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Ionicons name="restaurant-outline" size={44} color={BrandColors.textMuted} />
                  <Text style={styles.emptyTitle}>No Stores Found</Text>
                  <Text style={styles.emptySubtitle}>No restaurants matching status "{restaurantFilter}".</Text>
                </View>
              ) : (
                restaurants.map((r) => (
                  <View key={r.id} style={styles.entityCard}>
                    <View style={styles.entityHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entityName}>{r.name}</Text>
                        <Text style={styles.entitySub}>{r.address_line}, {r.city}</Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          r.approval_status === 'approved'
                            ? { backgroundColor: BrandColors.secondaryLight }
                            : r.approval_status === 'pending'
                            ? { backgroundColor: '#FEF3C7' }
                            : { backgroundColor: BrandColors.dangerLight },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            r.approval_status === 'approved'
                              ? { color: BrandColors.secondary }
                              : r.approval_status === 'pending'
                              ? { color: '#D97706' }
                              : { color: BrandColors.danger },
                          ]}
                        >
                          {(r.approval_status || 'pending').toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.phoneText}>Phone: {r.phone || 'N/A'}</Text>

                    {Array.isArray(r.documents) && r.documents.length > 0 ? (
                      <View style={styles.docChipRow}>
                        {r.documents.map((doc: any, dIdx: number) => (
                          <TouchableOpacity
                            key={doc.id || dIdx}
                            style={styles.docChip}
                            onPress={() => handleOpenKycDoc(doc)}
                          >
                            <Ionicons name="document-attach-outline" size={14} color={BrandColors.info} />
                            <Text style={styles.docChipText}>
                              {String(doc.document_type || 'KYC Doc').replace(/_/g, ' ')}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : null}

                    {/* Actions */}
                    <View style={styles.entityActions}>
                      {(r.approval_status === 'pending' || !r.approval_status) && (
                        <>
                          <TouchableOpacity
                            style={[styles.actionButton, { backgroundColor: BrandColors.secondary }]}
                            onPress={() => handleRestaurantAction(r.id, 'approve')}
                          >
                            <Ionicons name="checkmark" size={16} color={BrandColors.surface} />
                            <Text style={styles.actionBtnText}>Approve</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.actionButton, { backgroundColor: BrandColors.danger }]}
                            onPress={() => handleRestaurantAction(r.id, 'reject')}
                          >
                            <Ionicons name="close" size={16} color={BrandColors.surface} />
                            <Text style={styles.actionBtnText}>Reject</Text>
                          </TouchableOpacity>
                        </>
                      )}
                      {r.approval_status === 'approved' && (
                        <TouchableOpacity
                          style={[styles.actionButton, { backgroundColor: BrandColors.danger }]}
                          onPress={() => handleRestaurantAction(r.id, 'suspend')}
                        >
                          <Ionicons name="pause" size={16} color={BrandColors.surface} />
                          <Text style={styles.actionBtnText}>Suspend</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {/* TAB 3: DELIVERY FLEET */}
          {activeTab === 'delivery' && (
            <View>
              {/* Filter Pills */}
              <View style={styles.filterRow}>
                {['pending', 'approved', 'rejected', 'all'].map((filter) => (
                  <TouchableOpacity
                    key={filter}
                    style={[styles.filterChip, deliveryFilter === filter && styles.filterChipActive]}
                    onPress={() => setDeliveryFilter(filter)}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        deliveryFilter === filter && styles.filterChipTextActive,
                      ]}
                    >
                      {filter.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {deliveryPartners.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Ionicons name="bicycle-outline" size={44} color={BrandColors.textMuted} />
                  <Text style={styles.emptyTitle}>No Delivery Partners Found</Text>
                  <Text style={styles.emptySubtitle}>No riders matching status "{deliveryFilter}".</Text>
                </View>
              ) : (
                deliveryPartners.map((p) => (
                  <View key={p.id} style={styles.entityCard}>
                    <View style={styles.entityHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.entityName}>{p.name || 'Delivery Partner'}</Text>
                        <Text style={styles.entitySub}>
                          {p.vehicle_type ? `${p.vehicle_type} • ${p.vehicle_number || ''}` : 'Vehicle info not set'}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          p.status === 'approved' || p.status === 'active'
                            ? { backgroundColor: BrandColors.secondaryLight }
                            : p.status === 'pending'
                            ? { backgroundColor: '#FEF3C7' }
                            : { backgroundColor: BrandColors.dangerLight },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            p.status === 'approved' || p.status === 'active'
                              ? { color: BrandColors.secondary }
                              : p.status === 'pending'
                              ? { color: '#D97706' }
                              : { color: BrandColors.danger },
                          ]}
                        >
                          {(p.status || 'pending').toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.phoneText}>Phone: {p.phone || 'N/A'}</Text>

                    {/* Actions */}
                    {p.status === 'pending' && (
                      <View style={styles.entityActions}>
                        <TouchableOpacity
                          style={[styles.actionButton, { backgroundColor: BrandColors.secondary }]}
                          onPress={() => handleDeliveryAction(p.id, 'approve')}
                        >
                          <Ionicons name="checkmark" size={16} color={BrandColors.surface} />
                          <Text style={styles.actionBtnText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[styles.actionButton, { backgroundColor: BrandColors.danger }]}
                          onPress={() => handleDeliveryAction(p.id, 'reject')}
                        >
                          <Ionicons name="close" size={16} color={BrandColors.surface} />
                          <Text style={styles.actionBtnText}>Reject</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                ))
              )}
            </View>
          )}

          {/* TAB 4: ORDERS */}
          {activeTab === 'orders' && (
            <View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 12 }}>
                {['all', 'placed', 'preparing', 'picked_up', 'delivered', 'cancelled'].map((st) => (
                  <TouchableOpacity
                    key={st}
                    style={[styles.filterChip, orderStatusFilter === st && styles.filterChipActive]}
                    onPress={() => setOrderStatusFilter(st)}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        orderStatusFilter === st && styles.filterChipTextActive,
                      ]}
                    >
                      {st.replace('_', ' ').toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <Text style={styles.sectionHeaderTitle}>Recent Platform Orders</Text>
              {orders.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <Ionicons name="receipt-outline" size={44} color={BrandColors.textMuted} />
                  <Text style={styles.emptyTitle}>No Orders Found</Text>
                  <Text style={styles.emptySubtitle}>Live orders will appear here in real-time.</Text>
                </View>
              ) : (
                orders.map((o) => (
                  <View key={o.id} style={styles.orderCard}>
                    <View style={styles.orderTop}>
                      <View>
                        <Text style={styles.orderId}>
                          #{o.id.slice(0, 8).toUpperCase()}
                        </Text>
                        <Text style={styles.orderSub}>
                          {new Date(o.created_at).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </Text>
                      </View>
                      <View style={styles.orderAmountBox}>
                        <Text style={styles.orderAmount}>₹{o.total_amount}</Text>
                        <Text style={styles.orderStatusPill}>
                          {o.status.replace(/_/g, ' ').toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.orderDetails}>
                      <Text style={styles.orderPartyText}>
                        Store: <Text style={{ fontWeight: '700', color: BrandColors.text }}>{o.restaurant?.name || 'Store'}</Text>
                      </Text>
                      <Text style={styles.orderPartyText}>
                        Customer: <Text style={{ fontWeight: '700', color: BrandColors.text }}>{o.customer?.name || 'Customer'}</Text>
                      </Text>
                    </View>
                  </View>
                ))
              )}
            </View>
          )}

          {activeTab === 'users' && <AdminUsersTab key={`users-${tabRefreshNonce}`} />}
          {activeTab === 'payouts' && <AdminPayoutsTab key={`payouts-${tabRefreshNonce}`} />}
          {activeTab === 'support' && <AdminSupportTab key={`support-${tabRefreshNonce}`} />}
          {activeTab === 'audit' && <AdminAuditTab key={`audit-${tabRefreshNonce}`} />}
          {activeTab === 'config' && <AdminConfigTab key={`config-${tabRefreshNonce}`} />}
          {activeTab === 'profile' && <AdminProfileTab key={`profile-${tabRefreshNonce}`} />}
        </ScrollView>
      )}

      <Modal
        visible={Boolean(docPreview)}
        transparent
        animationType="fade"
        onRequestClose={() => setDocPreview(null)}
      >
        <View style={styles.docModalBackdrop}>
          <View style={styles.docModalCard}>
            <View style={styles.docModalHeader}>
              <Text style={styles.docModalTitle}>{docPreview?.title || 'KYC Document'}</Text>
              <TouchableOpacity onPress={() => setDocPreview(null)}>
                <Ionicons name="close" size={22} color={BrandColors.text} />
              </TouchableOpacity>
            </View>
            {docPreview?.url ? (
              <Image
                source={{ uri: docPreview.url }}
                style={styles.docModalImage}
                resizeMode="contain"
              />
            ) : null}
            <TouchableOpacity
              style={styles.docOpenBtn}
              onPress={() => docPreview?.url && Linking.openURL(docPreview.url)}
            >
              <Ionicons name="open-outline" size={16} color={BrandColors.surface} />
              <Text style={styles.docOpenBtnText}>Open Signed Link</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
    backgroundColor: BrandColors.surface,
    paddingTop: 56,
    paddingBottom: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  adminBadgeRow: {
    marginBottom: 4,
  },
  adminPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  adminPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: BrandColors.primary,
    letterSpacing: 0.8,
  },
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  logoutBtn: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: BrandColors.dangerLight,
  },
  navBar: {
    backgroundColor: BrandColors.surface,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  navScroll: {
    paddingHorizontal: 12,
    gap: 6,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  docChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  docChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  docChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.info,
    textTransform: 'capitalize',
  },
  docModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: 20,
  },
  docModalCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
  },
  docModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  docModalTitle: { fontSize: 15, fontWeight: '900', color: BrandColors.text },
  docModalImage: {
    width: '100%',
    height: 300,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
  },
  docOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingVertical: 12,
    marginTop: 12,
  },
  docOpenBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },
  navItemActive: {
    backgroundColor: BrandColors.backgroundMuted,
  },
  navText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textMuted,
  },
  navTextActive: {
    color: BrandColors.primary,
    fontWeight: '800',
  },
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  kpiCard: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  kpiIconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  kpiSubValue: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.textMuted,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginTop: 2,
  },
  launchCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  launchHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  launchTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  launchSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  liveIndicatorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  liveIndicatorText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.secondary,
  },
  launchStatusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  launchMiniItem: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    padding: 12,
  },
  miniItemLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textMuted,
  },
  miniItemVal: {
    fontSize: 16,
    fontWeight: '900',
    color: BrandColors.text,
    marginTop: 4,
  },
  statusBreakdownBox: {
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
    paddingTop: 12,
  },
  breakdownTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.textSecondary,
    marginBottom: 8,
  },
  breakdownGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pipelinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  pipelineStatus: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    textTransform: 'capitalize',
    marginRight: 6,
  },
  pipelineCount: {
    fontSize: 11,
    fontWeight: '900',
    color: BrandColors.primary,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  filterChipActive: {
    backgroundColor: BrandColors.primary,
    borderColor: BrandColors.primary,
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.textSecondary,
  },
  filterChipTextActive: {
    color: BrandColors.surface,
  },
  entityCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  entityHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  entityName: {
    fontSize: 16,
    fontWeight: '800',
    color: BrandColors.text,
  },
  entitySub: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  phoneText: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    marginBottom: 12,
  },
  entityActions: {
    flexDirection: 'row',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
    paddingTop: 12,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
  },
  actionBtnText: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.surface,
    marginLeft: 4,
  },
  sectionHeaderTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 12,
  },
  orderCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  orderTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  orderId: {
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
  },
  orderSub: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  orderAmountBox: {
    alignItems: 'flex-end',
  },
  orderAmount: {
    fontSize: 16,
    fontWeight: '900',
    color: BrandColors.primary,
  },
  orderStatusPill: {
    fontSize: 10,
    fontWeight: '700',
    color: BrandColors.textMuted,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    marginTop: 2,
  },
  orderDetails: {
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
    paddingTop: 8,
    gap: 4,
  },
  orderPartyText: {
    fontSize: 12,
    color: BrandColors.textSecondary,
  },
  emptyContainer: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 36,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
    marginTop: 10,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
  },
});
