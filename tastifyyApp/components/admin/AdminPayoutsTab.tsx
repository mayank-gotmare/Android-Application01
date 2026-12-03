import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

const PAYOUT_STATUSES = ['pending', 'processing', 'success', 'failed', 'reversed', 'all'];

export default function AdminPayoutsTab() {
  const [statusFilter, setStatusFilter] = useState('pending');
  const [payouts, setPayouts] = useState<any[]>([]);
  const [failedRefunds, setFailedRefunds] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [payRes, refundRes] = await Promise.all([
        api.get(`/admin/payouts?status=${statusFilter === 'all' ? '' : statusFilter}`),
        api.get('/admin/refunds/failed').catch(() => ({ data: { data: [] } })),
      ]);
      setPayouts(Array.isArray(payRes.data?.data) ? payRes.data.data : []);
      setFailedRefunds(Array.isArray(refundRes.data?.data) ? refundRes.data.data : []);
    } catch {
      popup.error('Error', 'Failed to load payouts & refunds');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchAll();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAll]);

  const handleTriggerPayout = (item: any) => {
    const isFailed = item.payout_status === 'failed';
    popup.confirm({
      title: isFailed ? 'Retry Partner Payout?' : 'Trigger Partner Payout?',
      message: `${isFailed ? 'Retry failed' : 'Initiate'} ₹${Number(item.payout_amount || item.delivery_fee || 0).toFixed(2)} payout?`,
      confirmText: isFailed ? 'Retry Payout' : 'Pay Now',
      onConfirm: async () => {
        setBusyId(item.id);
        try {
          if (isFailed) {
            await api.post(`/admin/payouts/${item.id}/retry`);
          } else {
            await api.post('/payments/payout', { assignment_id: item.id });
          }
          toast.success('Payout Processed', 'Partner settlement request queued');
          await fetchAll();
        } catch (err: any) {
          popup.error(
            'Payout Failed',
            err?.response?.data?.error?.message ||
              (typeof err?.response?.data?.error === 'string' ? err.response.data.error : null) ||
              'Failed to process payout'
          );
          fetchAll();
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleRetryRefund = (orderId: string) => {
    popup.confirm({
      title: 'Retry Customer Refund?',
      message: 'Re-queue Razorpay refund for this order?',
      confirmText: 'Queue Refund',
      onConfirm: async () => {
        setBusyId(orderId);
        try {
          await api.post(`/admin/refunds/${orderId}/retry`);
          toast.success('Refund Queued', 'Razorpay refund retry triggered');
          await fetchAll();
        } catch (err: any) {
          popup.error(
            'Refund Failed',
            err?.response?.data?.error?.message || 'Unable to queue refund'
          );
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {PAYOUT_STATUSES.map((st) => (
          <TouchableOpacity
            key={st}
            style={[styles.filterPill, statusFilter === st && styles.filterPillActive]}
            onPress={() => setStatusFilter(st)}
          >
            <Text style={[styles.filterText, statusFilter === st && styles.filterTextActive]}>
              {st.toUpperCase()}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {loading ? (
        <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
          <Text style={styles.sectionTitle}>Delivery Partner Payouts ({payouts.length})</Text>
          {payouts.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>{`No payouts match "${statusFilter}".`}</Text>
            </View>
          ) : (
            payouts.map((item) => {
              const partnerName = item.partner?.name || item.delivery_partner?.name || 'Delivery Partner';
              const amount = Number(item.payout_amount || item.delivery_fee || 0).toFixed(2);
              const canAct = item.payout_status === 'pending' || item.payout_status === 'failed';
              return (
                <View key={item.id} style={styles.card}>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.title}>{partnerName}</Text>
                      <Text style={styles.sub}>
                        Order #{String(item.order_id || item.id).slice(0, 8).toUpperCase()} • ₹{amount}
                      </Text>
                    </View>
                    <View style={styles.statusPill}>
                      <Text style={styles.statusText}>
                        {String(item.payout_status || 'pending').toUpperCase()}
                      </Text>
                    </View>
                  </View>

                  {canAct ? (
                    <TouchableOpacity
                      style={[styles.actionBtn, busyId === item.id && { opacity: 0.6 }]}
                      onPress={() => handleTriggerPayout(item)}
                      disabled={busyId === item.id}
                    >
                      <Ionicons name="cash-outline" size={16} color={BrandColors.surface} />
                      <Text style={styles.actionBtnText}>
                        {item.payout_status === 'failed' ? 'Retry Payout' : 'Trigger Payout'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })
          )}

          <Text style={[styles.sectionTitle, { marginTop: 18 }]}>
            Failed Customer Refunds ({failedRefunds.length})
          </Text>
          {failedRefunds.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyText}>All customer refunds are healthy.</Text>
            </View>
          ) : (
            failedRefunds.map((ord) => (
              <View key={ord.id} style={styles.card}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title}>
                      Order #{String(ord.id).slice(0, 8).toUpperCase()}
                    </Text>
                    <Text style={styles.sub}>
                      ₹{Number(ord.total_amount || 0).toFixed(2)} •{' '}
                      {ord.refund_error || 'Refund failed'}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={[styles.retryBtn, busyId === ord.id && { opacity: 0.6 }]}
                  onPress={() => handleRetryRefund(ord.id)}
                  disabled={busyId === ord.id}
                >
                  <Ionicons name="refresh" size={15} color={BrandColors.danger} />
                  <Text style={styles.retryBtnText}>Retry Razorpay Refund</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  filterRow: { gap: 8, paddingBottom: 12 },
  filterPill: {
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterPillActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  filterText: { fontSize: 11, fontWeight: '800', color: BrandColors.textSecondary },
  filterTextActive: { color: BrandColors.surface },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text, marginBottom: 10 },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyText: { fontSize: 13, color: BrandColors.textMuted, fontWeight: '600' },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 10,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  title: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  sub: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  statusPill: {
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  statusText: { fontSize: 10, fontWeight: '800', color: BrandColors.primaryDark },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.secondary,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 10,
  },
  actionBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.dangerLight,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: 10,
  },
  retryBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.danger },
});
