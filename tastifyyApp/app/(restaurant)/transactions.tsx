import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup } from '../../store/popupStore';

export default function RestaurantTransactions() {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [analytics7d, setAnalytics7d] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchPayoutData = useCallback(async () => {
    try {
      const [txRes, profRes, anaRes] = await Promise.allSettled([
        api.get('/orders/restaurant/transactions'),
        api.get('/profile'),
        api.get('/analytics/restaurant', { params: { period: '7d' } }),
      ]);

      if (txRes.status === 'fulfilled' && txRes.value.data?.success) {
        setData(txRes.value.data.data);
      } else if (txRes.status === 'rejected') {
        popup.error('Error', 'Failed to fetch payout transactions');
      }

      if (profRes.status === 'fulfilled' && profRes.value.data?.data) {
        setProfile(profRes.value.data.data);
      }

      if (anaRes.status === 'fulfilled' && anaRes.value.data?.data) {
        setAnalytics7d(anaRes.value.data.data);
      }
    } catch (err: any) {
      popup.error('Error', err?.response?.data?.error?.message || 'Something went wrong');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchPayoutData();
  }, [fetchPayoutData]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  if (!data) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Failed to load payout data.</Text>
        <TouchableOpacity style={styles.retryBtn} onPress={() => void fetchPayoutData()}>
          <Text style={styles.retryBtnText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const totalEarnings = Number(data.total_earnings || 0);
  const pendingPayout = Number(data.pending_payout || 0);
  const completedOrders = Number(data.total_completed_orders || 0);
  const transactions: any[] = Array.isArray(data.transactions) ? data.transactions : [];

  const kpis7d = analytics7d?.kpis || {};
  const chart7d: any[] = Array.isArray(analytics7d?.chartData) ? analytics7d.chartData : [];
  const max7dNet = Math.max(...chart7d.map((d) => Number(d.net_revenue || 0)), 1);
  const total7dNet = Number(kpis7d.range_net_revenue ?? totalEarnings);

  const gross7d = Number(kpis7d.range_revenue ?? totalEarnings);
  const discounts7d = Number(kpis7d.range_discounts ?? 0);
  const commission7d = Number(kpis7d.range_commission ?? 0);
  const netBreakdown = Number(kpis7d.range_net_revenue ?? Math.max(0, gross7d - discounts7d - commission7d));

  const lastSettledTx = transactions.find((t) => t.is_paid_to_restaurant);
  const bankLabel = profile?.bank_account_number
    ? `Bank (${String(profile.bank_account_number)})`
    : 'Configure Bank / Razorpay Route';
  const restaurantTitle = [profile?.name, profile?.city].filter(Boolean).join(' • ') || 'Store Settlement Ledger';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Top Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.navigate('/(restaurant)/dashboard')}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={22} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>Payouts & Settlements</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{restaurantTitle}</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => router.push('/(restaurant)/analytics')}
            accessibilityLabel="Sales Analytics"
          >
            <Ionicons name="bar-chart-outline" size={19} color={BrandColors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => router.push('/(restaurant)/profile')}
            accessibilityLabel="Settlement Settings"
          >
            <Ionicons name="settings-outline" size={19} color={BrandColors.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingBottom: Math.max(insets.bottom, 16) + 96 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void fetchPayoutData();
            }}
            colors={[BrandColors.primary]}
          />
        }
      >
        {/* Next Settlement Hero Card */}
        <View style={styles.card}>
          <View style={styles.settlementTopRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.mutedLabel}>Pending Settlement</Text>
              <Text style={styles.heroAmount}>₹{pendingPayout.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
              <Text style={styles.heroSub} numberOfLines={1}>
                {pendingPayout > 0 ? 'Processing • Next payout cycle' : 'All completed payouts settled'}
              </Text>
            </View>

            <View style={styles.lastSettledBox}>
              <Text style={styles.lastSettledVal}>
                Total: ₹{totalEarnings.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </Text>
              <Text style={styles.lastSettledMeta}>{completedOrders} completed orders</Text>
              {lastSettledTx ? (
                <Text style={styles.lastSettledMeta} numberOfLines={1}>
                  Last: ₹{Number(lastSettledTx.earnings || 0).toFixed(0)}
                </Text>
              ) : null}
            </View>
          </View>

          <TouchableOpacity
            style={styles.bankBanner}
            onPress={() => router.push('/(restaurant)/profile')}
            activeOpacity={0.8}
          >
            <View style={styles.greenDot} />
            <Text style={styles.bankBannerText} numberOfLines={1}>
              {bankLabel}
            </Text>
            <Ionicons name="checkmark-circle" size={16} color={BrandColors.secondary} />
          </TouchableOpacity>
        </View>

        {/* Settlement Breakdown (7-Day Cycle) */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Settlement Breakdown (Last 7 Days)</Text>

          <View style={styles.breakdownRow}>
            <Text style={styles.breakdownLabel}>
              Gross Food Sales ({Number(kpis7d.range_orders ?? completedOrders)} Orders)
            </Text>
            <Text style={styles.breakdownVal}>₹{gross7d.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
          </View>

          <View style={styles.breakdownRow}>
            <Text style={styles.breakdownLabel}>Restaurant Discounts / Promos</Text>
            <Text style={styles.breakdownMinus}>- ₹{discounts7d.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
          </View>

          <View style={[styles.breakdownRow, styles.breakdownDivider]}>
            <Text style={styles.breakdownLabel}>Platform Commission & Fees</Text>
            <Text style={styles.breakdownMinus}>- ₹{commission7d.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
          </View>

          <View style={styles.netRow}>
            <Text style={styles.netLabel}>Net Payout Amount</Text>
            <Text style={styles.netValue}>₹{netBreakdown.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</Text>
          </View>

          <TouchableOpacity
            style={styles.cardFooterLink}
            onPress={() => router.push('/(restaurant)/analytics')}
            activeOpacity={0.75}
          >
            <Text style={styles.cardFooterLinkText}>View Detailed Revenue Analytics</Text>
            <Ionicons name="arrow-forward" size={15} color={BrandColors.primary} />
          </TouchableOpacity>
        </View>

        {/* Last 7 Days Payouts Chart */}
        <View style={styles.card}>
          <View style={styles.chartHeaderRow}>
            <Text style={styles.cardTitle}>Last 7 Days Payouts</Text>
            <Text style={styles.chartTotalText}>
              Total: ₹{total7dNet.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </Text>
          </View>

          {chart7d.length === 0 ? (
            <Text style={styles.emptySubText}>No payout trend data recorded yet.</Text>
          ) : (
            <View style={styles.barChartRow}>
              {chart7d.slice(-7).map((d) => {
                const netVal = Number(d.net_revenue || 0);
                const barH = Math.max(10, Math.round((netVal / max7dNet) * 76));
                const dayLabel = new Date(d.date).toLocaleDateString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                });
                return (
                  <View key={d.date} style={styles.barCol}>
                    <Text style={styles.barValLabel}>
                      {netVal >= 1000 ? `₹${(netVal / 1000).toFixed(1)}k` : `₹${Math.round(netVal)}`}
                    </Text>
                    <View style={styles.barTrack}>
                      <View style={[styles.barFill, { height: barH }]} />
                    </View>
                    <Text style={styles.barDateLabel} numberOfLines={1}>{dayLabel}</Text>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Payout & Order Ledger */}
        <View style={styles.card}>
          <View style={styles.chartHeaderRow}>
            <Text style={styles.cardTitle}>Payout History</Text>
            <Text style={styles.historyCountText}>{transactions.length} records</Text>
          </View>

          {transactions.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="receipt-outline" size={38} color={BrandColors.border} />
              <Text style={styles.emptyTitle}>No transactions yet</Text>
              <Text style={styles.emptySubText}>Completed orders will appear here.</Text>
            </View>
          ) : (
            transactions.map((tx: any, idx: number) => {
              const isPaid = Boolean(tx.is_paid_to_restaurant);
              const dateStr = new Date(tx.created_at).toLocaleDateString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
              });
              const shortRef = String(tx.id || '').split('-')[0].toUpperCase();
              return (
                <View
                  key={tx.id}
                  style={[styles.txItem, idx < transactions.length - 1 && styles.txItemBorder]}
                >
                  <View style={styles.txLeft}>
                    <Text style={styles.txMeta} numberOfLines={1}>
                      {dateStr} • Order #{shortRef}
                    </Text>
                    <View style={styles.txAmountRow}>
                      <Text style={styles.txEarnVal}>₹{Number(tx.earnings || 0).toFixed(2)}</Text>
                      <View style={[styles.statusPill, isPaid ? styles.statusPillPaid : styles.statusPillPending]}>
                        <Ionicons
                          name={isPaid ? 'checkmark-circle' : 'time-outline'}
                          size={12}
                          color={isPaid ? BrandColors.secondaryDark : BrandColors.primaryDark}
                        />
                        <Text style={[styles.statusPillText, isPaid ? styles.statusTextPaid : styles.statusTextPending]}>
                          {isPaid ? 'Settled' : 'Pending'}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.txRight}>
                    <Text style={styles.txCustomer} numberOfLines={1}>
                      {tx.customer_name || 'Guest'}
                    </Text>
                    <Text style={styles.txGross}>Order ₹{Number(tx.total_amount || 0).toFixed(0)}</Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Bottom Action Row */}
        <View style={styles.bottomActionsRow}>
          <TouchableOpacity
            style={styles.bottomActionTile}
            onPress={() => router.push('/(restaurant)/profile')}
            activeOpacity={0.8}
          >
            <Ionicons name="shield-checkmark-outline" size={18} color={BrandColors.primary} />
            <Text style={styles.bottomActionText} numberOfLines={2}>
              Bank & KYC Settings
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.bottomActionTile}
            onPress={() => router.push('/(restaurant)/analytics')}
            activeOpacity={0.8}
          >
            <Ionicons name="document-text-outline" size={18} color={BrandColors.primary} />
            <Text style={styles.bottomActionText} numberOfLines={2}>
              Sales & Tax Summary
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: BrandColors.background },
  errorText: { color: BrandColors.danger, fontSize: 15, fontWeight: '700', marginBottom: 12 },
  retryBtn: { backgroundColor: BrandColors.primary, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 12 },
  retryBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
    gap: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 19, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scroll: { padding: 14 },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: BrandColors.text, marginBottom: 12 },

  // Hero Settlement Card
  settlementTopRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 },
  mutedLabel: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  heroAmount: { fontSize: 26, fontWeight: '900', color: BrandColors.text, marginTop: 2 },
  heroSub: { fontSize: 12, fontWeight: '500', color: BrandColors.textMuted, marginTop: 3 },
  lastSettledBox: {
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    maxWidth: '46%',
  },
  lastSettledVal: { fontSize: 12.5, fontWeight: '800', color: BrandColors.text },
  lastSettledMeta: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  bankBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 8,
  },
  greenDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: BrandColors.secondary },
  bankBannerText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: BrandColors.text },

  // Breakdown Card
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 },
  breakdownDivider: { paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: BrandColors.backgroundMuted, marginBottom: 12 },
  breakdownLabel: { flex: 1, fontSize: 13, fontWeight: '500', color: BrandColors.textSecondary },
  breakdownVal: { fontSize: 13.5, fontWeight: '700', color: BrandColors.text },
  breakdownMinus: { fontSize: 13.5, fontWeight: '700', color: BrandColors.textSecondary },
  netRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: BrandColors.backgroundMuted },
  netLabel: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  netValue: { fontSize: 17, fontWeight: '900', color: BrandColors.primary },
  cardFooterLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 12 },
  cardFooterLinkText: { fontSize: 13, fontWeight: '800', color: BrandColors.primary },

  // Chart Card
  chartHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  chartTotalText: { fontSize: 12.5, fontWeight: '800', color: BrandColors.text },
  barChartRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 6, paddingTop: 8 },
  barCol: { flex: 1, alignItems: 'center' },
  barValLabel: { fontSize: 9.5, fontWeight: '700', color: BrandColors.textMuted, marginBottom: 4 },
  barTrack: { height: 80, justifyContent: 'flex-end', alignItems: 'center', width: '100%' },
  barFill: {
    width: '72%',
    minWidth: 18,
    maxWidth: 34,
    backgroundColor: BrandColors.primaryLight,
    borderColor: BrandColors.primary,
    borderWidth: 1,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  barDateLabel: { fontSize: 10, fontWeight: '600', color: BrandColors.textSecondary, marginTop: 6 },

  // Ledger List
  historyCountText: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  emptyBox: { alignItems: 'center', paddingVertical: 24, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  emptySubText: { fontSize: 12.5, color: BrandColors.textMuted, textAlign: 'center' },
  txItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 12, gap: 10 },
  txItemBorder: { borderBottomWidth: 1, borderBottomColor: BrandColors.backgroundMuted },
  txLeft: { flex: 1 },
  txMeta: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted, marginBottom: 4 },
  txAmountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  txEarnVal: { fontSize: 16, fontWeight: '900', color: BrandColors.text },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
  statusPillPaid: { backgroundColor: BrandColors.secondaryLight },
  statusPillPending: { backgroundColor: BrandColors.primaryLight },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  statusTextPaid: { color: BrandColors.secondaryDark },
  statusTextPending: { color: BrandColors.primaryDark },
  txRight: { alignItems: 'flex-end', maxWidth: '38%' },
  txCustomer: { fontSize: 12.5, fontWeight: '700', color: BrandColors.text },
  txGross: { fontSize: 11.5, color: BrandColors.textMuted, marginTop: 2 },

  // Bottom Action Row
  bottomActionsRow: { flexDirection: 'row', gap: 10 },
  bottomActionTile: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  bottomActionText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: BrandColors.text },
});
