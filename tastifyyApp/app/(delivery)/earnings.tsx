import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';

interface EarningsData {
  today: { earnings: number; deliveries: number };
  week: { earnings: number; deliveries: number };
  month: { earnings: number; deliveries: number };
  allTime: { earnings: number; deliveries: number };
  chartData: { date: string; earnings: number; deliveries: number }[];
}

interface Assignment {
  id: string;
  earning_amount: number;
  payout_status: string;
  updated_at: string;
  order: {
    id: string;
    restaurant: { name: string; city: string };
    delivery_address: { address_line: string; city: string };
  };
}

export default function DeliveryEarningsScreen() {
  const [earnings, setEarnings] = useState<EarningsData | null>(null);
  const [history, setHistory] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchEarningsData = async () => {
    try {
      const [earningsRes, historyRes] = await Promise.allSettled([
        api.get('/delivery/earnings'),
        api.get('/delivery/orders/history?page=1'),
      ]);

      if (earningsRes.status === 'fulfilled' && earningsRes.value.data?.success) {
        setEarnings(earningsRes.value.data.data);
      }

      if (historyRes.status === 'fulfilled' && historyRes.value.data?.success) {
        setHistory(historyRes.value.data.data);
      }
    } catch (err) {
      console.error('Failed to fetch delivery earnings', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchEarningsData();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchEarningsData();
  };

  const getPayoutBadgeStyle = (status: string) => {
    switch (status) {
      case 'success':
      case 'paid':
        return { bg: BrandColors.secondaryLight, text: BrandColors.secondary, label: 'Paid' };
      case 'processing':
        return { bg: '#EFF6FF', text: '#2563EB', label: 'Processing' };
      case 'failed':
        return { bg: BrandColors.dangerLight, text: BrandColors.danger, label: 'Failed' };
      case 'pending':
      default:
        return { bg: '#FEF3C7', text: '#D97706', label: 'Pending' };
    }
  };

  const maxChartVal = earnings?.chartData?.length
    ? Math.max(...earnings.chartData.map((d) => d.earnings), 1)
    : 1;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />

      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>My Earnings</Text>
          <Text style={styles.subtitle}>Payouts & completed delivery history</Text>
        </View>
        <View style={styles.walletIconBox}>
          <Ionicons name="wallet" size={24} color={BrandColors.primary} />
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
          <Text style={styles.loadingText}>Loading earnings...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[BrandColors.primary]} />}
          showsVerticalScrollIndicator={false}
        >
          {/* KPI Cards Grid */}
          <View style={styles.kpiGrid}>
            {/* Today */}
            <View style={styles.kpiCard}>
              <View style={[styles.kpiIconBox, { backgroundColor: BrandColors.secondaryLight }]}>
                <Ionicons name="today" size={20} color={BrandColors.secondary} />
              </View>
              <Text style={styles.kpiValue}>
                ₹{earnings?.today?.earnings ? earnings.today.earnings.toFixed(0) : '0'}
              </Text>
              <Text style={styles.kpiLabel}>Today's Earnings</Text>
              <Text style={styles.kpiSub}>
                {earnings?.today?.deliveries || 0} deliveries
              </Text>
            </View>

            {/* Week */}
            <View style={styles.kpiCard}>
              <View style={[styles.kpiIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="trending-up" size={20} color="#2563EB" />
              </View>
              <Text style={styles.kpiValue}>
                ₹{earnings?.week?.earnings ? earnings.week.earnings.toFixed(0) : '0'}
              </Text>
              <Text style={styles.kpiLabel}>This Week</Text>
              <Text style={styles.kpiSub}>
                {earnings?.week?.deliveries || 0} deliveries
              </Text>
            </View>

            {/* Month */}
            <View style={styles.kpiCard}>
              <View style={[styles.kpiIconBox, { backgroundColor: '#F3E8FF' }]}>
                <Ionicons name="calendar" size={20} color="#9333EA" />
              </View>
              <Text style={styles.kpiValue}>
                ₹{earnings?.month?.earnings ? earnings.month.earnings.toFixed(0) : '0'}
              </Text>
              <Text style={styles.kpiLabel}>This Month</Text>
              <Text style={styles.kpiSub}>
                {earnings?.month?.deliveries || 0} deliveries
              </Text>
            </View>

            {/* All Time */}
            <View style={styles.kpiCard}>
              <View style={[styles.kpiIconBox, { backgroundColor: BrandColors.backgroundMuted }]}>
                <Ionicons name="star" size={20} color={BrandColors.primary} />
              </View>
              <Text style={styles.kpiValue}>
                ₹{earnings?.allTime?.earnings ? earnings.allTime.earnings.toFixed(0) : '0'}
              </Text>
              <Text style={styles.kpiLabel}>All Time</Text>
              <Text style={styles.kpiSub}>
                {earnings?.allTime?.deliveries || 0} total trips
              </Text>
            </View>
          </View>

          {/* 7-Day Mini Chart */}
          {earnings?.chartData && earnings.chartData.length > 0 && (
            <View style={styles.chartCard}>
              <Text style={styles.chartTitle}>7-Day Earnings Trend</Text>
              <Text style={styles.chartSubtitle}>Daily breakdown of your payouts</Text>

              <View style={styles.barChartContainer}>
                {earnings.chartData.map((d, i) => {
                  const barHeight = Math.max(6, (d.earnings / maxChartVal) * 80);
                  const isPositive = d.earnings > 0;
                  return (
                    <View key={i} style={styles.barCol}>
                      <View style={styles.barTrack}>
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: barHeight,
                              backgroundColor: isPositive ? BrandColors.primary : BrandColors.border,
                            },
                          ]}
                        />
                      </View>
                      <Text style={styles.barLabel}>
                        {new Date(d.date).toLocaleDateString('en', { weekday: 'narrow' })}
                      </Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {/* Delivery History */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Delivery History</Text>
            <Text style={styles.historyBadge}>{history.length} completed</Text>
          </View>

          {history.length === 0 ? (
            <View style={styles.emptyContainer}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="bicycle-outline" size={38} color={BrandColors.textMuted} />
              </View>
              <Text style={styles.emptyTitle}>No Deliveries Yet</Text>
              <Text style={styles.emptySubtitle}>
                Complete customer orders to earn delivery fees. Your completed deliveries will appear here.
              </Text>
            </View>
          ) : (
            history.map((item) => {
              const badge = getPayoutBadgeStyle(item.payout_status);
              return (
                <View key={item.id} style={styles.historyCard}>
                  <View style={styles.historyTop}>
                    <View style={styles.historyOrderInfo}>
                      <Text style={styles.restaurantName}>
                        {item.order?.restaurant?.name || 'Restaurant'}
                      </Text>
                      <Text style={styles.historyDate}>
                        {new Date(item.updated_at).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>

                    <View style={styles.earningAmountCol}>
                      <Text style={styles.earningAmountText}>+₹{item.earning_amount}</Text>
                      <View style={[styles.payoutBadge, { backgroundColor: badge.bg }]}>
                        <Text style={[styles.payoutBadgeText, { color: badge.text }]}>
                          {badge.label}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.addressLine}>
                    <Ionicons name="location-outline" size={14} color={BrandColors.textMuted} />
                    <Text style={styles.addressText} numberOfLines={1}>
                      Drop: {item.order?.delivery_address?.address_line || item.order?.delivery_address?.city || 'Customer location'}
                    </Text>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BrandColors.background,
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
  title: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  subtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  walletIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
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
  scroll: {
    padding: 16,
    paddingBottom: 40,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  kpiCard: {
    flex: 1,
    minWidth: '46%',
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  kpiIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '900',
    color: BrandColors.text,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginTop: 2,
  },
  kpiSub: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  chartCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  chartTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: BrandColors.text,
  },
  chartSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
    marginBottom: 16,
  },
  barChartContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 100,
    paddingHorizontal: 8,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  barTrack: {
    width: 14,
    height: 80,
    justifyContent: 'flex-end',
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 7,
    overflow: 'hidden',
  },
  barFill: {
    width: '100%',
    borderRadius: 7,
  },
  barLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.textMuted,
    marginTop: 6,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  historyBadge: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.primary,
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  historyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  historyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
  },
  historyOrderInfo: {
    flex: 1,
    marginRight: 10,
  },
  restaurantName: {
    fontSize: 15,
    fontWeight: '800',
    color: BrandColors.text,
  },
  historyDate: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  earningAmountCol: {
    alignItems: 'flex-end',
  },
  earningAmountText: {
    fontSize: 17,
    fontWeight: '900',
    color: BrandColors.secondary,
  },
  payoutBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginTop: 4,
  },
  payoutBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  addressLine: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  addressText: {
    fontSize: 12,
    color: BrandColors.textSecondary,
    marginLeft: 6,
    flex: 1,
  },
  emptyContainer: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginTop: 10,
  },
  emptyIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontSize: 13,
    color: BrandColors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 260,
  },
});
