import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup } from '../../store/popupStore';

type Period = 'today' | 'yesterday' | '7d' | '30d' | 'custom';
type SortKey = 'units_sold' | 'gross_revenue' | 'net_revenue' | 'contribution_pct';
type TrendMetric = 'revenue' | 'orders';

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
  const insets = useSafeAreaInsets();
  const [period, setPeriod] = useState<Period>('7d');
  const [trendMetric, setTrendMetric] = useState<TrendMetric>('revenue');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [reviewsData, setReviewsData] = useState<{ ratings: any[]; avg: any; total: number } | null>(null);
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

        const [anaRes, profRes] = await Promise.allSettled([
          api.get('/analytics/restaurant', { params }),
          api.get('/profile'),
        ]);

        if (anaRes.status === 'fulfilled' && anaRes.value.data?.success) {
          setData(anaRes.value.data.data);
        } else if (anaRes.status === 'rejected') {
          popup.error(
            'Analytics Error',
            anaRes.reason?.response?.data?.error?.message || 'Unable to load analytics right now.'
          );
        }

        if (profRes.status === 'fulfilled' && profRes.value.data?.data) {
          const p = profRes.value.data.data;
          setProfile(p);
          if (p.id) {
            api
              .get(`/reviews/restaurant/${p.id}`)
              .then((revRes) => {
                if (revRes.data?.success) setReviewsData(revRes.data.data);
              })
              .catch(() => {});
          }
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
    void fetchAnalytics('custom', customFrom, customTo);
  };

  const kpis = data?.kpis;
  const chartData = data?.chartData || [];
  const maxChartVal = Math.max(
    ...chartData.map((d) => Number(trendMetric === 'revenue' ? d.revenue : d.orders) || 0),
    1
  );
  const peakEntry = chartData.reduce<{ val: number; date: string } | null>((best, d) => {
    const v = Number(trendMetric === 'revenue' ? d.revenue : d.orders) || 0;
    if (!best || v > best.val) return { val: v, date: d.date };
    return best;
  }, null);

  const sortedItems = useMemo(
    () =>
      [...(data?.menuItemEarnings || [])].sort(
        (a, b) => Number(b[sortKey] || 0) - Number(a[sortKey] || 0)
      ),
    [data?.menuItemEarnings, sortKey]
  );

  const starDistribution = useMemo(() => {
    const ratings = reviewsData?.ratings || [];
    const total = ratings.length;
    return [5, 4, 3, 2, 1].map((stars) => {
      const count = ratings.filter(
        (r) => Math.round(Number(r.restaurant_rating ?? r.food_rating ?? 0)) === stars
      ).length;
      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
      return { stars, count, pct };
    });
  }, [reviewsData]);

  const avgRatingVal = Number(
    reviewsData?.avg?.restaurant ?? reviewsData?.avg?.food ?? profile?.rating ?? 0
  );
  const totalReviewsCount = Number(reviewsData?.total ?? profile?.reviews_count ?? 0);
  const restaurantTitle = [profile?.name, profile?.city].filter(Boolean).join(' • ') || 'Real-time store & dish insights';

  const fmtCurrency = (val?: number) =>
    `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 6 }]}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.navigate('/(restaurant)/dashboard')}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={22} color={BrandColors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>Analytics & Insights</Text>
          <Text style={styles.subtitle} numberOfLines={1}>{restaurantTitle}</Text>
        </View>
        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => router.navigate('/(restaurant)/dashboard')}
            accessibilityLabel="Live Orders"
          >
            <Ionicons name="notifications-outline" size={19} color={BrandColors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => setPeriod('custom')}
            accessibilityLabel="Custom Date Range"
          >
            <Ionicons name="calendar-outline" size={19} color={BrandColors.text} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Period Filter Strip */}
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

        {data?.period?.from && data?.period?.to && period !== 'custom' && (
          <Text style={styles.rangeCaption}>
            Showing {data.period.from.slice(0, 10)} to {data.period.to.slice(0, 10)}
          </Text>
        )}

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
                void fetchAnalytics();
              }}
              colors={[BrandColors.primary]}
            />
          }
        >
          {/* 2x2 KPI Summary Grid */}
          <View style={styles.gridWrap}>
            <View style={styles.gridRow}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Total Revenue</Text>
                <Text style={styles.kpiValue}>{fmtCurrency(kpis?.range_revenue)}</Text>
                <View style={styles.greenBadge}>
                  <Text style={styles.greenBadgeText}>{kpis?.range_orders ?? 0} orders</Text>
                </View>
              </View>

              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Orders Completed</Text>
                <Text style={styles.kpiValue}>{kpis?.completed_orders ?? 0}</Text>
                <Text style={styles.kpiHint} numberOfLines={1}>
                  {kpis?.pending_orders ?? 0} active • {kpis?.cancelled_orders ?? 0} cancelled
                </Text>
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Avg. Order Value</Text>
                <Text style={styles.kpiValue}>{fmtCurrency(kpis?.range_aov)}</Text>
                <Text style={styles.kpiHint} numberOfLines={1}>
                  {kpis?.range_items_sold ?? 0} items sold
                </Text>
              </View>

              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Customer Rating</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}>
                  <Text style={[styles.kpiValue, { marginTop: 0 }]}>
                    {avgRatingVal > 0 ? avgRatingVal.toFixed(1) : 'New'}
                  </Text>
                  <Ionicons name="star" size={16} color="#F59E0B" />
                </View>
                <Text style={styles.kpiHint} numberOfLines={1}>
                  {totalReviewsCount} total reviews
                </Text>
              </View>
            </View>
          </View>

          {/* Sales Trend Chart Card */}
          <View style={styles.card}>
            <View style={styles.trendHeaderRow}>
              <Text style={styles.cardTitle}>
                Sales Trend ({trendMetric === 'revenue' ? 'Daily Revenue' : 'Daily Orders'})
              </Text>
              <View style={styles.trendSwitch}>
                <TouchableOpacity onPress={() => setTrendMetric('revenue')}>
                  <Text style={[styles.trendSwitchText, trendMetric === 'revenue' && styles.trendSwitchActive]}>
                    Revenue
                  </Text>
                </TouchableOpacity>
                <Text style={styles.trendPipe}>|</Text>
                <TouchableOpacity onPress={() => setTrendMetric('orders')}>
                  <Text style={[styles.trendSwitchText, trendMetric === 'orders' && styles.trendSwitchActive]}>
                    Orders
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {peakEntry && peakEntry.val > 0 && (
              <View style={styles.peakPill}>
                <Text style={styles.peakPillText}>
                  {trendMetric === 'revenue'
                    ? `₹${Math.round(peakEntry.val).toLocaleString('en-IN')} (Peak)`
                    : `${peakEntry.val} orders (Peak)`}
                </Text>
              </View>
            )}

            {chartData.length === 0 ? (
              <Text style={styles.emptyText}>No trend data recorded for this period.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.chartRow}>
                  {chartData.map((d) => {
                    const val = Number(trendMetric === 'revenue' ? d.revenue : d.orders) || 0;
                    const barHeight = Math.max(10, Math.round((val / maxChartVal) * 105));
                    const isPeak = peakEntry && d.date === peakEntry.date && val > 0;
                    const dateLabel = new Date(d.date).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                    });
                    return (
                      <View key={d.date} style={styles.barGroup}>
                        <Text style={styles.barTopVal}>
                          {trendMetric === 'revenue'
                            ? val >= 1000
                              ? `₹${(val / 1000).toFixed(1)}k`
                              : `₹${Math.round(val)}`
                            : `${val}`}
                        </Text>
                        <View style={styles.barTrack}>
                          <View
                            style={[
                              styles.barColumn,
                              { height: barHeight },
                              isPeak && styles.barColumnPeak,
                            ]}
                          />
                        </View>
                        <Text style={styles.barDate}>{dateLabel}</Text>
                      </View>
                    );
                  })}
                </View>
              </ScrollView>
            )}
          </View>

          {/* Top Selling Items */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Top Selling Items</Text>
              <TouchableOpacity onPress={() => router.push('/(restaurant)/menu')}>
                <Text style={styles.linkText}>View All ({sortedItems.length})</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.sortRow}>
              {SORT_OPTIONS.map((s) => (
                <TouchableOpacity
                  key={s.key}
                  style={[styles.sortChip, sortKey === s.key && styles.sortChipActive]}
                  onPress={() => setSortKey(s.key)}
                >
                  <Text style={[styles.sortText, sortKey === s.key && styles.sortTextActive]}>
                    {s.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {sortedItems.length === 0 ? (
              <Text style={styles.emptyText}>No completed item sales in this period.</Text>
            ) : (
              sortedItems.slice(0, 8).map((item, idx) => (
                <View
                  key={item.menu_item_id || `${item.name}-${idx}`}
                  style={[styles.itemRow, idx === Math.min(sortedItems.length, 8) - 1 && { borderBottomWidth: 0 }]}
                >
                  <View style={[styles.itemRank, idx === 0 && styles.itemRankGold]}>
                    <Text style={[styles.itemRankText, idx === 0 && styles.itemRankGoldText]}>
                      #{idx + 1}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.itemMeta}>
                      {item.units_sold} orders • {Number(item.contribution_pct || 0).toFixed(1)}% share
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

          {/* Customer Feedback / Breakdown */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Customer Feedback / Breakdown</Text>
              <TouchableOpacity onPress={() => router.push('/(restaurant)/reviews')}>
                <Text style={styles.linkText}>Reviews →</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.ratingBadgeRow}>
              <View style={styles.ratingPill}>
                <Text style={styles.ratingPillText}>
                  {avgRatingVal > 0 ? avgRatingVal.toFixed(1) : 'New'}
                </Text>
                <Ionicons name="star" size={14} color="#F59E0B" />
              </View>
              <Text style={styles.ratingTotalMeta}>
                Based on {totalReviewsCount} customer {totalReviewsCount === 1 ? 'review' : 'reviews'}
              </Text>
            </View>

            <View style={styles.barsWrap}>
              {starDistribution.map((row) => (
                <View key={row.stars} style={styles.distRow}>
                  <Text style={styles.distStarLabel}>{row.stars} ★</Text>
                  <View style={styles.distTrack}>
                    <View style={[styles.distFill, { width: `${row.pct}%` }]} />
                  </View>
                  <Text style={styles.distPctText}>{row.pct}%</Text>
                </View>
              ))}
            </View>
          </View>

          {/* Financial Breakdown */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Period Financial Breakdown</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Net Store Earnings</Text>
              <Text style={[styles.detailVal, { color: BrandColors.secondaryDark }]}>
                {fmtCurrency(kpis?.range_net_revenue)}
              </Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Discounts Shared</Text>
              <Text style={[styles.detailVal, { color: BrandColors.warning }]}>
                - {fmtCurrency(kpis?.range_discounts)}
              </Text>
            </View>
            <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
              <Text style={styles.detailLabel}>Platform Commission</Text>
              <Text style={[styles.detailVal, { color: BrandColors.danger }]}>
                - {fmtCurrency(kpis?.range_commission)}
              </Text>
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: BrandColors.background },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 12,
    backgroundColor: BrandColors.surface,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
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

  filterWrap: {
    backgroundColor: BrandColors.surface,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  periodScroll: { paddingHorizontal: 14, gap: 8 },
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
  rangeCaption: {
    fontSize: 11,
    color: BrandColors.textMuted,
    fontWeight: '600',
    paddingHorizontal: 16,
    marginTop: 6,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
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

  scroll: { padding: 14 },

  // 2x2 Grid
  gridWrap: { gap: 10, marginBottom: 14 },
  gridRow: { flexDirection: 'row', gap: 10 },
  kpiCard: {
    flex: 1,
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  kpiLabel: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  kpiValue: { fontSize: 20, fontWeight: '900', color: BrandColors.text, marginTop: 4 },
  kpiHint: { fontSize: 11, color: BrandColors.textMuted, marginTop: 4, fontWeight: '500' },
  greenBadge: {
    alignSelf: 'flex-start',
    backgroundColor: BrandColors.secondaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 6,
  },
  greenBadgeText: { fontSize: 11, fontWeight: '700', color: BrandColors.secondaryDark },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 14,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardTitle: { fontSize: 15.5, fontWeight: '800', color: BrandColors.text, marginBottom: 10 },
  linkText: { fontSize: 12.5, fontWeight: '800', color: BrandColors.primary },

  // Sales Trend
  trendHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    gap: 8,
  },
  trendSwitch: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trendSwitchText: { fontSize: 12, fontWeight: '600', color: BrandColors.textMuted },
  trendSwitchActive: { color: BrandColors.text, fontWeight: '800' },
  trendPipe: { fontSize: 12, color: BrandColors.border },
  peakPill: {
    alignSelf: 'flex-end',
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: BrandColors.primary,
    marginBottom: 6,
  },
  peakPillText: { fontSize: 11, fontWeight: '800', color: BrandColors.primaryDark },
  chartRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 14, paddingTop: 8, paddingBottom: 4 },
  barGroup: { alignItems: 'center', minWidth: 44 },
  barTopVal: { fontSize: 10, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 4 },
  barTrack: { height: 110, justifyContent: 'flex-end', alignItems: 'center' },
  barColumn: {
    width: 24,
    backgroundColor: BrandColors.primaryLight,
    borderWidth: 1,
    borderColor: BrandColors.primary,
    borderTopLeftRadius: 6,
    borderTopRightRadius: 6,
  },
  barColumnPeak: {
    backgroundColor: BrandColors.primary,
  },
  barDate: { fontSize: 10.5, fontWeight: '600', color: BrandColors.textSecondary, marginTop: 6 },

  // Top Selling Items
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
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
    borderBottomColor: BrandColors.backgroundMuted,
  },
  itemRank: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemRankGold: { backgroundColor: '#FEF3C7' },
  itemRankText: { fontSize: 12, fontWeight: '800', color: BrandColors.primary },
  itemRankGoldText: { color: '#B45309' },
  itemName: { fontSize: 14, fontWeight: '700', color: BrandColors.text },
  itemMeta: { fontSize: 11.5, color: BrandColors.textMuted, marginTop: 2 },
  itemRight: { alignItems: 'flex-end' },
  itemNet: { fontSize: 14, fontWeight: '900', color: BrandColors.secondaryDark },
  itemGross: { fontSize: 10.5, color: BrandColors.textMuted, marginTop: 1 },

  // Feedback Breakdown
  ratingBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  ratingPillText: { fontSize: 15, fontWeight: '900', color: BrandColors.text },
  ratingTotalMeta: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '500' },
  barsWrap: { gap: 7 },
  distRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  distStarLabel: { width: 28, fontSize: 12, fontWeight: '700', color: BrandColors.text },
  distTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: BrandColors.backgroundMuted,
    overflow: 'hidden',
  },
  distFill: { height: '100%', backgroundColor: BrandColors.primary, borderRadius: 4 },
  distPctText: { width: 34, textAlign: 'right', fontSize: 11.5, fontWeight: '600', color: BrandColors.textSecondary },

  // Financial Breakdown
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  detailLabel: { fontSize: 13, color: BrandColors.textSecondary, fontWeight: '600' },
  detailVal: { fontSize: 13.5, color: BrandColors.text, fontWeight: '800' },
  emptyText: { fontSize: 13, color: BrandColors.textMuted, textAlign: 'center', paddingVertical: 18 },
});
