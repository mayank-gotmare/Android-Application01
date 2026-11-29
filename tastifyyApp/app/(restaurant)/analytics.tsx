import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';

export default function RestaurantAnalyticsScreen() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const fetchAnalytics = async () => {
    try {
      const res = await api.get('/analytics/restaurant?period=30d');
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch {
      // If endpoint returns error or empty, fallback gracefully
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchAnalytics();
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    fetchAnalytics();
  };

  const kpis = data?.kpis || {};

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Analytics & Insights</Text>
        <Text style={styles.subtitle}>Past 30 days performance</Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={BrandColors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[BrandColors.primary]}
            />
          }
        >
          {/* KPI Grid */}
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCard}>
              <View style={[styles.kpiIcon, { backgroundColor: BrandColors.primaryLight }]}>
                <Ionicons name="cash" size={20} color={BrandColors.primaryDark} />
              </View>
              <Text style={styles.kpiValue}>
                ₹{Number(kpis.month_revenue || kpis.range_revenue || 0).toFixed(0)}
              </Text>
              <Text style={styles.kpiLabel}>Revenue (30d)</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={[styles.kpiIcon, { backgroundColor: BrandColors.secondaryLight }]}>
                <Ionicons name="bag-check" size={20} color={BrandColors.secondaryDark} />
              </View>
              <Text style={styles.kpiValue}>
                {kpis.month_orders || kpis.range_orders || 0}
              </Text>
              <Text style={styles.kpiLabel}>Orders Placed</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={[styles.kpiIcon, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="trending-up" size={20} color={BrandColors.info} />
              </View>
              <Text style={styles.kpiValue}>
                ₹{Number(kpis.range_aov || 0).toFixed(0)}
              </Text>
              <Text style={styles.kpiLabel}>Average Order Value</Text>
            </View>

            <View style={styles.kpiCard}>
              <View style={[styles.kpiIcon, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="fast-food" size={20} color={BrandColors.warning} />
              </View>
              <Text style={styles.kpiValue}>
                {kpis.range_items_sold || 0}
              </Text>
              <Text style={styles.kpiLabel}>Items Sold</Text>
            </View>
          </View>

          {/* Today Summary */}
          <View style={styles.summaryCard}>
            <Text style={styles.cardTitle}>Today's Snapshot</Text>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Today's Orders</Text>
              <Text style={styles.summaryValue}>{kpis.today_orders || 0}</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Today's Revenue</Text>
              <Text style={styles.summaryValue}>₹{Number(kpis.today_revenue || 0).toFixed(2)}</Text>
            </View>
          </View>

          {/* Top Selling Items */}
          {Array.isArray(data?.menuItemEarnings) && data.menuItemEarnings.length > 0 && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Top Menu Items</Text>
              {data.menuItemEarnings.slice(0, 5).map((item: any, idx: number) => (
                <View key={item.menu_item_id || idx} style={styles.itemRow}>
                  <Text style={styles.itemRank}>#{idx + 1}</Text>
                  <View style={{ flex: 1, marginHorizontal: 10 }}>
                    <Text style={styles.itemName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.itemSold}>{item.units_sold} units sold</Text>
                  </View>
                  <Text style={styles.itemRevenue}>₹{Number(item.gross_revenue).toFixed(0)}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600', marginTop: 2 },
  scroll: { padding: 16, paddingBottom: 60 },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginBottom: 16,
  },
  kpiCard: {
    width: '48%',
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  kpiIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  kpiValue: { fontSize: 20, fontWeight: '900', color: BrandColors.text },
  kpiLabel: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600', marginTop: 2 },

  summaryCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 14 },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  summaryLabel: { fontSize: 14, color: BrandColors.textSecondary, fontWeight: '600' },
  summaryValue: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  itemRank: { fontSize: 14, fontWeight: '900', color: BrandColors.primary },
  itemName: { fontSize: 14, fontWeight: '700', color: BrandColors.text },
  itemSold: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  itemRevenue: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
});
