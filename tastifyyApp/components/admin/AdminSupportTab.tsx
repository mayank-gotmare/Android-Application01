import React, { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

const STATUS_FILTERS = ['open', 'resolved', 'all'];

export default function AdminSupportTab() {
  const [statusFilter, setStatusFilter] = useState('open');
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingTicket, setResolvingTicket] = useState<any | null>(null);
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [issueRefund, setIssueRefund] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/admin/support?status=${statusFilter === 'all' ? '' : statusFilter}`);
      setTickets(Array.isArray(res.data?.data) ? res.data.data : []);
    } catch {
      popup.error('Error', 'Failed to load support tickets');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchTickets();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchTickets]);

  const openResolve = (ticket: any) => {
    setResolvingTicket(ticket);
    setResolutionNotes('');
    setIssueRefund(false);
  };

  const handleResolveSubmit = async () => {
    if (!resolvingTicket) return;
    setSubmitting(true);
    try {
      await api.patch(`/admin/support/${resolvingTicket.id}/resolve`, {
        resolution_notes: resolutionNotes.trim() || 'Resolved by admin',
        issue_refund: resolvingTicket.order_id ? issueRefund : false,
      });
      toast.success('Ticket Resolved', 'Customer support ticket closed cleanly');
      setResolvingTicket(null);
      await fetchTickets();
    } catch (err: any) {
      popup.error(
        'Resolution Failed',
        err?.response?.data?.error?.message || 'Unable to resolve ticket'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View>
      <View style={styles.filterRow}>
        {STATUS_FILTERS.map((st) => (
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
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 40 }} />
      ) : tickets.length === 0 ? (
        <View style={styles.emptyCard}>
          <Ionicons name="chatbubble-ellipses-outline" size={38} color={BrandColors.border} />
          <Text style={styles.emptyTitle}>No Tickets Found</Text>
          <Text style={styles.emptySub}>{`No support tickets with status "${statusFilter}".`}</Text>
        </View>
      ) : (
        tickets.map((t) => {
          const isResolved = t.status === 'resolved';
          return (
            <View key={t.id} style={styles.card}>
              <View style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.category}>
                    {String(t.category || 'support').replace(/_/g, ' ').toUpperCase()}
                  </Text>
                  <Text style={styles.customerName}>
                    {t.user?.name || t.customer?.name || 'Customer'}{' '}
                    {t.order_id ? `• Order #${String(t.order_id).slice(0, 8).toUpperCase()}` : ''}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: isResolved ? BrandColors.secondaryLight : '#FEF3C7' },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: isResolved ? BrandColors.secondaryDark : BrandColors.warning },
                    ]}
                  >
                    {String(t.status || 'open').toUpperCase()}
                  </Text>
                </View>
              </View>

              <Text style={styles.description}>{t.description}</Text>

              {t.resolution_notes ? (
                <Text style={styles.resolutionNote}>Resolution: {t.resolution_notes}</Text>
              ) : null}

              {!isResolved ? (
                <TouchableOpacity style={styles.resolveBtn} onPress={() => openResolve(t)}>
                  <Ionicons name="checkmark-done-outline" size={16} color={BrandColors.surface} />
                  <Text style={styles.resolveBtnText}>Resolve Ticket</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })
      )}

      <Modal
        visible={Boolean(resolvingTicket)}
        transparent
        animationType="slide"
        onRequestClose={() => setResolvingTicket(null)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Resolve Support Ticket</Text>
              <TouchableOpacity onPress={() => setResolvingTicket(null)}>
                <Ionicons name="close" size={22} color={BrandColors.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalLabel}>Resolution Notes</Text>
            <TextInput
              style={styles.textArea}
              value={resolutionNotes}
              onChangeText={setResolutionNotes}
              placeholder="Explain resolution action taken..."
              placeholderTextColor={BrandColors.textMuted}
              multiline
            />

            {resolvingTicket?.order_id ? (
              <View style={styles.refundRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.refundTitle}>Issue Refund for Order</Text>
                  <Text style={styles.refundSub}>
                    Queue Razorpay refund for Order #{String(resolvingTicket.order_id).slice(0, 8).toUpperCase()}
                  </Text>
                </View>
                <Switch
                  value={issueRefund}
                  onValueChange={setIssueRefund}
                  trackColor={{ false: '#D1D5DB', true: BrandColors.primaryLight }}
                  thumbColor={issueRefund ? BrandColors.primary : '#9CA3AF'}
                />
              </View>
            ) : null}

            <TouchableOpacity
              style={[styles.confirmBtn, submitting && { opacity: 0.6 }]}
              onPress={handleResolveSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color={BrandColors.surface} />
              ) : (
                <Text style={styles.confirmBtnText}>Confirm & Close Ticket</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  filterPill: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
  },
  filterPillActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  filterText: { fontSize: 11, fontWeight: '800', color: BrandColors.textSecondary },
  filterTextActive: { color: BrandColors.surface },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginTop: 10 },
  emptySub: { fontSize: 12, color: BrandColors.textMuted, marginTop: 4 },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 10,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  category: { fontSize: 11, fontWeight: '900', color: BrandColors.primaryDark },
  customerName: { fontSize: 14, fontWeight: '800', color: BrandColors.text, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '800' },
  description: { fontSize: 13, color: BrandColors.textSecondary, marginTop: 8, lineHeight: 18 },
  resolutionNote: {
    fontSize: 12,
    color: BrandColors.secondaryDark,
    fontWeight: '700',
    marginTop: 8,
    backgroundColor: BrandColors.secondaryLight,
    padding: 8,
    borderRadius: 8,
  },
  resolveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.primary,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 10,
  },
  resolveBtnText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
  modalLabel: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 6 },
  textArea: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    padding: 12,
    minHeight: 88,
    textAlignVertical: 'top',
    fontSize: 14,
    color: BrandColors.text,
  },
  refundRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: BrandColors.background,
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  refundTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.text },
  refundSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  confirmBtn: {
    backgroundColor: BrandColors.secondary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 16,
  },
  confirmBtnText: { fontSize: 14, fontWeight: '800', color: BrandColors.surface },
});
