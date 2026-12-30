import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  RefreshControl,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup } from '../../store/popupStore';

type Period = 'today' | 'yesterday' | '7d' | '30d' | 'custom';
type SortKey = 'units_sold' | 'gross_revenue' | 'net_revenue' | 'contribution_pct';

interface MenuItemEarning {
  menu_item_id: string;
  name: string;
  units_sold: number;
  gross_revenue: number;
  discount_share: number;
  net_revenue: number;
  contribution_pct: number;
}

interface AnalyticsData {
  period?: { from: string; to: string };
  kpis?: {
    range_revenue: number;
    range_orders: number;
    range_net_revenue: number;
    range_discounts: number;
    range_commission: number;
    range_aov: number;
    range_items_sold: number;
    today_revenue: number;
    today_orders: number;
    week_orders: number;
    month_revenue: number;
    month_orders: number;
    total_sales: number;
    total_orders: number;
    completed_orders: number;
    cancelled_orders: number;
    pending_orders: number;
  };
  chartData?: { date: string; revenue: number; net_revenue: number; orders: number }[];
  menuItemEarnings?: MenuItemEarning[];
}

const PERIOD_OPTIONS: { key: Period; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: '7d', label: '7 Days' },
  { key: '30d', label: '30 Days' },
  { key: 'custom', label: 'Custom' },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: 'net_revenue', label: 'Net' },
  { key: 'gross_revenue', label: 'Gross' },
  { key: 'units_sold', label: 'Units' },
  { key: 'contribution_pct', label: 'Share %' },
];

export default function RestaurantAnalytics() {
  const [period, setPeriod] = useState<Period>('7d');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('net_revenue');

  const fetchAnalytics = useCallback(
    async (targetPeriod = period, fromDate = customFrom, toDate = customTo) => {
      try {
        const params: Record<string, string> = { period: targetPeriod };
        if (targetPeriod === 'custom') {
          if (!fromDate.trim() || !toDate.trim()) {
            setLoading(false);
            setRefreshing(false);
            return;
          }
          params.from = fromDate.trim();
          params.to = toDate.trim();
        }
        const res = await api.get('/analytics/restaurant', { params });
        if (res.data?.success) {
          setData(res.data.data);
        }
      } catch (err: any) {
        popup.error(
          'Analytics Error',
          err?.response?.data?.error?.message || 'Unable to load analytics right now.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [period, customFrom, customTo]
  );

  useEffect(() => {
    if (period !== 'custom') {
      const timer = setTimeout(() => {
        setLoading(true);
        void fetchAnalytics(period);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [period, fetchAnalytics]);

  const applyCustomRange = () => {
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
    if (!dateRegex.test(customFrom.trim()) || !dateRegex.test(customTo.trim())) {
      popup.alert('Invalid Date Format', 'Please enter both dates in YYYY-MM-DD format.', 'warning');
      return;
    }
    setLoading(true);
    fetchAnalytics('custom', customFrom, customTo);
  };

  const onRefresh = () => {
    setRefreshing(true);
    fetchAnalytics();
  };

  const kpis = data?.kpis;
  const chartData = data?.chartData || [];
  const maxRevenue = Math.max(...chartData.map((d) => Number(d.revenue || 0)), 1);

  const sortedItems = [...(data?.menuItemEarnings || [])].sort(
    (a, b) => Number(b[sortKey] || 0) - Number(a[sortKey] || 0)
  );

  const fmtCurrency = (val?: number) => `₹${Number(val || 0).toFixed(2)}`;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Revenue & Analytics</Text>
          <Text style={styles.subtitle}>
            {data?.period?.from && data?.period?.to
              ? `${data.period.from.slice(0, 10)} → ${data.period.to.slice(0, 10)}`
              : 'Real-time store & dish performance'}
          </Text>
        </View>
      </View>

      {/* Period Filter Pills */}
      <View style={styles.filterWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.periodScroll}>
          {PERIOD_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.key}
              style={[styles.periodChip, period === opt.key && styles.periodChipActive]}
              onPress={() => setPeriod(opt.key)}
            >
              <Text style={[styles.periodText, period === opt.key && styles.periodTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {period === 'custom' ? (
          <View style={styles.customRow}>
            <TextInput
              style={styles.dateInput}
              value={customFrom}
              onChangeText={setCustomFrom}
              placeholder="From YYYY-MM-DD"
              placeholderTextColor={BrandColors.textMuted}
              maxLength={10}
            />
            <TextInput
              style={styles.dateInput}
              value={customTo}
              onChangeText={setCustomTo}
              placeholder="To YYYY-MM-DD"
              placeholderTextColor={BrandColors.textMuted}
              maxLength={10}
            />
            <TouchableOpacity style={styles.applyBtn} onPress={applyCustomRange}>
              <Text style={styles.applyBtnText}>Apply</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[BrandColors.primary]}
            />
          }
        >
          {/* KPI Summary Grid */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Net Earnings</Text>
              <Text style={[styles.kpiValue, { color: BrandColors.secondary }]}>
                {fmtCurrency(kpis?.range_net_revenue)}
              </Text>
              <Text style={styles.kpiHint}>After commission & discounts</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Gross Revenue</Text>
              <Text style={[styles.kpiValue, { color: BrandColors.primary }]}>
                {fmtCurrency(kpis?.range_revenue)}
              </Text>
              <Text style={styles.kpiHint}>{kpis?.range_orders ?? 0} orders in range</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Avg Order Value</Text>
              <Text style={styles.kpiValue}>{fmtCurrency(kpis?.range_aov)}</Text>
              <Text style={styles.kpiHint}>{kpis?.range_items_sold ?? 0} items sold</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Today&apos;s Revenue</Text>
              <Text style={styles.kpiValue}>{fmtCurrency(kpis?.today_revenue)}</Text>
              <Text style={styles.kpiHint}>{kpis?.today_orders ?? 0} orders today</Text>
            </View>
          </View>

          {/* Deductions & Order Health */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Period Financial Breakdown</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Discounts Shared</Text>
              <Text style={[styles.detailVal, { color: BrandColors.warning }]}>
                - {fmtCurrency(kpis?.range_discounts)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Platform Commission</Text>
              <Text style={[styles.detailVal, { color: BrandColors.danger }]}>
                - {fmtCurrency(kpis?.range_commission)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Lifetime Completed / Cancelled / Active</Text>
              <Text style={styles.detailVal}>
                {kpis?.completed_orders ?? 0} / {kpis?.cancelled_orders ?? 0} /{' '}
                {kpis?.pending_orders ?? 0}
              </Text>
            </View>
          </View>

          {/* Daily Revenue Chart */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Daily Revenue Trend</Text>
            {chartData.length === 0 ? (
              <Text style={styles.emptyText}>No revenue trend recorded for this range.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.chartRow}>
                  {chartData.map((d) => {
                    const grossPct = Math.max(8, Math.round((Number(d.revenue || 0) / maxRevenue) * 110));
                    const netPct = Math.max(
                      4,
                      Math.round((Number(d.net_revenue || 0) / maxRevenue) * 110)
                    );
                    const dateLabel = new Date(d.date).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    });
                    return (
                      <View key={d.date} style={styles.barGroup}>
                        <Text style={styles.barTopVal}>₹{Math.round(Number(d.revenue || 0))}</Text>
                        <View style={styles.barTrack}>
                          <View style={[styles.barGross, { height: grossPct }]} />
                          <View style={[styles.barNet, { height: netPct }]} />
                        </View>
                        <Text style={styles.barDate}>{dateLabel}</Text>
                        <Text style={styles.barOrders}>{d.orders} ord</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: BrandColors.primary }]} />
                <Text style={styles.legendText}>Gross</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: BrandColors.secondary }]} />
                <Text style={styles.legendText}>Net to Store</Text>
              </View>
            </View>
          </View>

          {/* Dish-level Breakdown */}
          <View style={styles.card}>
            <View style={styles.itemsHeader}>
              <Text style={styles.cardTitle}>Item Earnings Breakdown</Text>
              <View style={styles.sortRow}>
                {SORT_OPTIONS.map((s) => (
                  <TouchableOpacity
                    key={s.key}
                    style={[styles.sortChip, sortKey === s.key && styles.sortChipActive]}
                    onPress={() => setSortKey(s.key)}
                  >
                    <Text
                      style={[styles.sortText, sortKey === s.key && styles.sortTextActive]}
                    >
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {sortedItems.length === 0 ? (
              <Text style={styles.emptyText}>No completed item sales in this period.</Text>
            ) : (
              sortedItems.map((item, idx) => (
                <View key={item.menu_item_id || `${item.name}-${idx}`} style={styles.itemRow}>
                  <View style={styles.itemRank}>
                    <Text style={styles.itemRankText}>#{idx + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.itemMeta}>
                      {item.units_sold} sold • {Number(item.contribution_pct || 0).toFixed(1)}% share
                    </Text>
                  </View>
                  <View style={styles.itemRight}>
                    <Text style={styles.itemNet}>{fmtCurrency(item.net_revenue)}</Text>
                    <Text style={styles.itemGross}>Gross {fmtCurrency(item.gross_revenue)}</Text>
                  </View>
                </View>
              ))
            )}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 52,
    paddingBottom: 14,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  filterWrap: {
    backgroundColor: BrandColors.surface,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  periodScroll: { paddingHorizontal: 16, gap: 8 },
  periodChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  periodChipActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  periodText: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary },
  periodTextActive: { color: BrandColors.surface },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    marginTop: 10,
  },
  dateInput: {
    flex: 1,
    backgroundColor: BrandColors.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12,
    color: BrandColors.text,
  },
  applyBtn: {
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  applyBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.surface },
  scroll: { padding: 16, paddingBottom: 104 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  kpiCard: {
    width: '48.4%',
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textMuted,
    textTransform: 'uppercase',
  },
  kpiValue: { fontSize: 20, fontWeight: '900', color: BrandColors.text, marginTop: 4 },
  kpiHint: { fontSize: 11, color: BrandColors.textMuted, marginTop: 3 },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 14,
  },
  cardTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginBottom: 10 },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.background,
  },
  detailLabel: { fontSize: 13, color: BrandColors.textSecondary, fontWeight: '600' },
  detailVal: { fontSize: 13, color: BrandColors.text, fontWeight: '800' },
  emptyText: { fontSize: 13, color: BrandColors.textMuted, textAlign: 'center', paddingVertical: 18 },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingVertical: 8 },
  barGroup: { alignItems: 'center', minWidth: 52 },
  barTopVal: { fontSize: 10, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 4 },
  barTrack: {
    height: 115,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
  },
  barGross: { width: 12, backgroundColor: BrandColors.primary, borderRadius: 4 },
  barNet: { width: 12, backgroundColor: BrandColors.secondary, borderRadius: 4 },
  barDate: { fontSize: 10, fontWeight: '700', color: BrandColors.text, marginTop: 6 },
  barOrders: { fontSize: 9, color: BrandColors.textMuted },
  legendRow: { flexDirection: 'row', gap: 16, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendDot: { width: 10, height: 10, borderRadius: 3 },
  legendText: { fontSize: 12, color: BrandColors.textSecondary, fontWeight: '600' },
  itemsHeader: { marginBottom: 8 },
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  sortChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  sortChipActive: { backgroundColor: BrandColors.primaryLight, borderColor: BrandColors.primary },
  sortText: { fontSize: 11, fontWeight: '700', color: BrandColors.textSecondary },
  sortTextActive: { color: BrandColors.primaryDark },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.background,
  },
  itemRank: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemRankText: { fontSize: 12, fontWeight: '800', color: BrandColors.primary },
  itemName: { fontSize: 14, fontWeight: '700', color: BrandColors.text },
  itemMeta: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  itemRight: { alignItems: 'flex-end' },
  itemNet: { fontSize: 14, fontWeight: '900', color: BrandColors.secondary },
  itemGross: { fontSize: 10, color: BrandColors.textMuted, marginTop: 1 },
});
