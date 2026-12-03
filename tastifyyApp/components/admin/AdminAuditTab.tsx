import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

export default function AdminAuditTab() {
  const [subTab, setSubTab] = useState<'audit' | 'whatsapp'>('audit');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [whatsappAlerts, setWhatsappAlerts] = useState<any[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [recipientsInput, setRecipientsInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingRecipients, setSavingRecipients] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [auditRes, waRes, cfgRes] = await Promise.all([
        api.get(
          `/admin/audit-logs?page=1&limit=40${
            actionFilter.trim() ? `&action=${encodeURIComponent(actionFilter.trim())}` : ''
          }`
        ),
        api.get('/admin/whatsapp-alerts?limit=40').catch(() => ({ data: { data: [] } })),
        api.get('/admin/config').catch(() => ({ data: { data: [] } })),
      ]);
      setAuditLogs(Array.isArray(auditRes.data?.data) ? auditRes.data.data : []);
      setWhatsappAlerts(Array.isArray(waRes.data?.data) ? waRes.data.data : []);
      const cfgList = Array.isArray(cfgRes.data?.data) ? cfgRes.data.data : [];
      const waCfg = cfgList.find((c: any) => c.key === 'WHATSAPP_ALERT_RECIPIENTS');
      if (waCfg?.value) {
        setRecipientsInput(String(waCfg.value));
      }
    } catch {
      popup.error('Error', 'Failed to load audit logs and alerts');
    } finally {
      setLoading(false);
    }
  }, [actionFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const handleSaveRecipients = async () => {
    const list = recipientsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length === 0 || list.some((p) => !/^\+?\d{10,15}$/.test(p))) {
      popup.alert(
        'Invalid Numbers',
        'Enter comma-separated 10 to 15 digit mobile numbers (e.g. +919876543210).',
        'warning'
      );
      return;
    }
    setSavingRecipients(true);
    try {
      await api.put('/admin/whatsapp-alerts/recipients', { recipients: list });
      toast.success('Recipients Updated', 'WhatsApp alert recipients saved');
    } catch (err: any) {
      popup.error(
        'Save Failed',
        err?.response?.data?.error?.message || 'Unable to update recipients'
      );
    } finally {
      setSavingRecipients(false);
    }
  };

  return (
    <View>
      <View style={styles.switchBar}>
        <TouchableOpacity
          style={[styles.switchBtn, subTab === 'audit' && styles.switchBtnActive]}
          onPress={() => setSubTab('audit')}
        >
          <Text style={[styles.switchText, subTab === 'audit' && styles.switchTextActive]}>
            Audit Logs ({auditLogs.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.switchBtn, subTab === 'whatsapp' && styles.switchBtnActive]}
          onPress={() => setSubTab('whatsapp')}
        >
          <Text style={[styles.switchText, subTab === 'whatsapp' && styles.switchTextActive]}>
            WhatsApp Alerts ({whatsappAlerts.length})
          </Text>
        </TouchableOpacity>
      </View>

      {subTab === 'audit' ? (
        <View style={styles.filterRow}>
          <TextInput
            style={styles.filterInput}
            placeholder="Filter by action (e.g. APPROVE_RESTAURANT)..."
            placeholderTextColor={BrandColors.textMuted}
            value={actionFilter}
            onChangeText={setActionFilter}
            onSubmitEditing={loadData}
          />
          <TouchableOpacity style={styles.filterBtn} onPress={loadData}>
            <Ionicons name="search" size={16} color={BrandColors.surface} />
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.waConfigCard}>
          <Text style={styles.waTitle}>Backup Alert Recipients</Text>
          <Text style={styles.waSub}>Comma-separated numbers receiving new-order alerts</Text>
          <TextInput
            style={styles.waInput}
            placeholder="+919876543210, +919811112222"
            placeholderTextColor={BrandColors.textMuted}
            value={recipientsInput}
            onChangeText={setRecipientsInput}
          />
          <TouchableOpacity
            style={[styles.waSaveBtn, savingRecipients && { opacity: 0.6 }]}
            onPress={handleSaveRecipients}
            disabled={savingRecipients}
          >
            <Text style={styles.waSaveText}>
              {savingRecipients ? 'Saving...' : 'Update Recipients'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 32 }} />
      ) : subTab === 'audit' ? (
        auditLogs.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No admin audit entries recorded yet.</Text>
          </View>
        ) : (
          auditLogs.map((log) => (
            <View key={log.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.actionBadge}>{log.action}</Text>
                <Text style={styles.dateText}>
                  {new Date(log.created_at).toLocaleString()}
                </Text>
              </View>
              <Text style={styles.metaLine}>
                Target: {log.target_type} #{String(log.target_id || '').slice(0, 8)}
              </Text>
              {log.admin?.name || log.admin?.phone ? (
                <Text style={styles.adminLine}>
                  By: {log.admin?.name || log.admin?.phone}
                </Text>
              ) : null}
            </View>
          ))
        )
      ) : whatsappAlerts.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>No WhatsApp alert logs recorded yet.</Text>
        </View>
      ) : (
        whatsappAlerts.map((alert) => {
          const isSent = alert.status === 'sent';
          return (
            <View key={alert.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.actionBadge}>
                  Order #{String(alert.order_id || '').slice(0, 8).toUpperCase()}
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: isSent ? BrandColors.secondaryLight : BrandColors.dangerLight },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      { color: isSent ? BrandColors.secondaryDark : BrandColors.danger },
                    ]}
                  >
                    {String(alert.status || '').toUpperCase()} ({alert.attempts || 1})
                  </Text>
                </View>
              </View>
              <Text style={styles.metaLine}>
                {alert.order?.restaurant?.name || 'Restaurant'} • {alert.recipient_phone}
              </Text>
              {alert.last_error ? (
                <Text style={styles.errText}>{alert.last_error}</Text>
              ) : null}
            </View>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  switchBar: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  switchBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    alignItems: 'center',
  },
  switchBtnActive: { backgroundColor: BrandColors.primary, borderColor: BrandColors.primary },
  switchText: { fontSize: 12, fontWeight: '800', color: BrandColors.textSecondary },
  switchTextActive: { color: BrandColors.surface },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  filterInput: {
    flex: 1,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: BrandColors.text,
  },
  filterBtn: {
    width: 42,
    borderRadius: 12,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waConfigCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 12,
  },
  waTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.text },
  waSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2, marginBottom: 8 },
  waInput: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: BrandColors.text,
  },
  waSaveBtn: {
    marginTop: 10,
    backgroundColor: BrandColors.secondary,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  waSaveText: { fontSize: 12, fontWeight: '800', color: BrandColors.surface },
  emptyCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  emptyText: { fontSize: 13, color: BrandColors.textMuted, fontWeight: '600' },
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    padding: 13,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  actionBadge: { fontSize: 12, fontWeight: '900', color: BrandColors.primaryDark },
  dateText: { fontSize: 10, color: BrandColors.textMuted },
  metaLine: { fontSize: 12, color: BrandColors.text, fontWeight: '600', marginTop: 4 },
  adminLine: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusText: { fontSize: 10, fontWeight: '800' },
  errText: { fontSize: 11, color: BrandColors.danger, marginTop: 4 },
});
