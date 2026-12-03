import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Switch,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { toast } from '../../store/popupStore';

export interface OperatingHourItem {
  day_of_week: string;
  open_time: string;
  close_time: string;
  is_closed: boolean;
}

const DAYS: { key: string; label: string; short: string }[] = [
  { key: 'mon', label: 'Monday', short: 'MON' },
  { key: 'tue', label: 'Tuesday', short: 'TUE' },
  { key: 'wed', label: 'Wednesday', short: 'WED' },
  { key: 'thu', label: 'Thursday', short: 'THU' },
  { key: 'fri', label: 'Friday', short: 'FRI' },
  { key: 'sat', label: 'Saturday', short: 'SAT' },
  { key: 'sun', label: 'Sunday', short: 'SUN' },
];

export function formatOperatingTime(raw: string | null | undefined, fallback = '10:00'): string {
  if (!raw) return fallback;
  const trimmed = String(raw).trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  try {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      const hh = String(parsed.getUTCHours()).padStart(2, '0');
      const mm = String(parsed.getUTCMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
    }
  } catch {
    // Fallback below
  }
  return fallback;
}

export function buildNormalizedHours(existingHours?: any[]): OperatingHourItem[] {
  return DAYS.map((day) => {
    const match = Array.isArray(existingHours)
      ? existingHours.find((h: any) => h?.day_of_week === day.key)
      : undefined;
    return {
      day_of_week: day.key,
      open_time: formatOperatingTime(match?.open_time, '10:00'),
      close_time: formatOperatingTime(match?.close_time, '23:00'),
      is_closed: Boolean(match?.is_closed),
    };
  });
}

interface Props {
  visible: boolean;
  initialHours?: any[];
  onClose: () => void;
  onSaved: (updated: OperatingHourItem[]) => void;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function OperatingHoursModal({ visible, initialHours, onClose, onSaved }: Props) {
  const [hours, setHours] = useState<OperatingHourItem[]>(() => buildNormalizedHours(initialHours));
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      setHours(buildNormalizedHours(initialHours));
      setErrorMsg(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, initialHours]);

  const updateDay = (index: number, patch: Partial<OperatingHourItem>) => {
    setHours((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  };

  const applyMondayToAll = () => {
    const monday = hours[0];
    if (!monday) return;
    setHours((prev) =>
      prev.map((item) => ({
        ...item,
        open_time: monday.open_time,
        close_time: monday.close_time,
        is_closed: monday.is_closed,
      }))
    );
    toast.info('Copied Monday Schedule', 'Applied Monday timings to all 7 days.');
  };

  const handleSave = async () => {
    setErrorMsg(null);
    for (let i = 0; i < hours.length; i += 1) {
      const h = hours[i];
      if (!h.is_closed && (!TIME_PATTERN.test(h.open_time.trim()) || !TIME_PATTERN.test(h.close_time.trim()))) {
        setErrorMsg(`Invalid time format on ${DAYS[i].label}. Use HH:MM in 24-hour format (e.g. 10:00, 23:00).`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = hours.map((h) => ({
        day_of_week: h.day_of_week,
        open_time: h.open_time.trim(),
        close_time: h.close_time.trim(),
        is_closed: h.is_closed,
      }));
      const res = await api.put('/profile/hours', { hours: payload });
      if (res.data?.success) {
        toast.success('Hours Updated', 'Operating schedule saved successfully.');
        onSaved(payload);
        onClose();
      } else {
        setErrorMsg(res.data?.error?.message || 'Failed to save operating hours.');
      }
    } catch (err: any) {
      setErrorMsg(err.response?.data?.error?.message || 'Failed to save operating hours.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Operating Hours</Text>
              <Text style={styles.subtitle}>24-hour format (HH:MM), e.g. 09:00 to 23:00</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={BrandColors.text} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.copyBtn} onPress={applyMondayToAll} activeOpacity={0.75}>
            <Ionicons name="copy-outline" size={16} color={BrandColors.primary} />
            <Text style={styles.copyBtnText}>Copy Monday Hours to All Days</Text>
          </TouchableOpacity>

          {errorMsg ? (
            <View style={styles.errorBanner}>
              <Ionicons name="alert-circle" size={16} color={BrandColors.danger} />
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {DAYS.map((day, idx) => {
              const row = hours[idx];
              return (
                <View key={day.key} style={styles.dayRow}>
                  <View style={styles.dayTop}>
                    <View style={styles.dayBadgeRow}>
                      <View style={styles.dayBadge}>
                        <Text style={styles.dayBadgeText}>{day.short}</Text>
                      </View>
                      <Text style={styles.dayLabel}>{day.label}</Text>
                    </View>
                    <View style={styles.switchRow}>
                      <Text style={[styles.switchLabel, row?.is_closed && { color: BrandColors.danger }]}>
                        {row?.is_closed ? 'Closed' : 'Open'}
                      </Text>
                      <Switch
                        value={!row?.is_closed}
                        onValueChange={(val) => updateDay(idx, { is_closed: !val })}
                        trackColor={{ false: '#D1D5DB', true: BrandColors.secondaryLight }}
                        thumbColor={!row?.is_closed ? BrandColors.secondary : '#F3F4F6'}
                      />
                    </View>
                  </View>

                  {!row?.is_closed ? (
                    <View style={styles.timeRow}>
                      <View style={styles.timeCol}>
                        <Text style={styles.timeCaption}>Opens At</Text>
                        <TextInput
                          style={styles.timeInput}
                          value={row?.open_time || '10:00'}
                          onChangeText={(val) => updateDay(idx, { open_time: val })}
                          placeholder="10:00"
                          maxLength={5}
                          keyboardType="numbers-and-punctuation"
                        />
                      </View>
                      <Text style={styles.dash}>—</Text>
                      <View style={styles.timeCol}>
                        <Text style={styles.timeCaption}>Closes At</Text>
                        <TextInput
                          style={styles.timeInput}
                          value={row?.close_time || '23:00'}
                          onChangeText={(val) => updateDay(idx, { close_time: val })}
                          placeholder="23:00"
                          maxLength={5}
                          keyboardType="numbers-and-punctuation"
                        />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={saving}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.saveBtn, saving && styles.disabled]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={BrandColors.surface} />
              ) : (
                <Text style={styles.saveText}>Save Schedule</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    maxHeight: '88%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  title: { fontSize: 20, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.primaryLight,
    marginBottom: 12,
  },
  copyBtnText: { fontSize: 13, fontWeight: '700', color: BrandColors.primary },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BrandColors.dangerLight,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  errorText: { flex: 1, fontSize: 12, fontWeight: '600', color: BrandColors.danger },
  list: { maxHeight: 420 },
  dayRow: {
    backgroundColor: BrandColors.background,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  dayTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dayBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayBadge: {
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  dayBadgeText: { fontSize: 11, fontWeight: '800', color: BrandColors.primaryDark },
  dayLabel: { fontSize: 15, fontWeight: '700', color: BrandColors.text },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  switchLabel: { fontSize: 12, fontWeight: '700', color: BrandColors.secondary },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  timeCol: { flex: 1 },
  timeCaption: { fontSize: 11, fontWeight: '600', color: BrandColors.textMuted, marginBottom: 4 },
  timeInput: {
    backgroundColor: BrandColors.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.text,
    textAlign: 'center',
  },
  dash: { marginTop: 14, fontWeight: '800', color: BrandColors.textMuted },
  footer: { flexDirection: 'row', gap: 12, marginTop: 14 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: BrandColors.background,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  cancelText: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
  saveBtn: {
    flex: 2,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
  },
  saveText: { fontSize: 14, fontWeight: '800', color: BrandColors.surface },
  disabled: { opacity: 0.6 },
});
