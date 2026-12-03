import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';

interface ConfigEntry {
  key: string;
  value: string;
  description?: string;
}

const DEFAULT_CONFIG_KEYS: ConfigEntry[] = [
  {
    key: 'PLATFORM_FEE',
    value: '5',
    description: 'Platform service fee per order in INR (0 - 1000)',
  },
  {
    key: 'DELIVERY_BASE_FEE',
    value: '20',
    description: 'Base delivery fee in INR (0 - 1000)',
  },
  {
    key: 'DELIVERY_PER_KM_FEE',
    value: '5',
    description: 'Distance fee per km in INR (0 - 1000)',
  },
  {
    key: 'ORDER_ACCEPT_TIMEOUT_MINS',
    value: '10',
    description: 'Minutes before unaccepted order times out',
  },
  {
    key: 'ONLINE_PAYMENT_ENABLED',
    value: 'false',
    description: 'Enable online Razorpay checkout globally',
  },
  {
    key: 'FREE_DELIVERY_ENABLED',
    value: 'true',
    description: 'Enable free customer delivery promotion',
  },
  {
    key: 'LAUNCH_DAY_END_DATE',
    value: '2026-12-31',
    description: 'Launch-day mode end date (YYYY-MM-DD)',
  },
];

const BOOLEAN_KEYS = new Set(['ONLINE_PAYMENT_ENABLED', 'FREE_DELIVERY_ENABLED']);
const ALLOWED_ADMIN_KEYS = new Set([
  'PLATFORM_FEE',
  'DELIVERY_BASE_FEE',
  'DELIVERY_PER_KM_FEE',
  'ORDER_ACCEPT_TIMEOUT_MINS',
  'ONLINE_PAYMENT_ENABLED',
  'FREE_DELIVERY_ENABLED',
  'LAUNCH_DAY_END_DATE',
  'WHATSAPP_ALERT_RECIPIENTS',
]);

export function AdminConfigTab() {
  const [configs, setConfigs] = useState<ConfigEntry[]>(DEFAULT_CONFIG_KEYS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/admin/config')
      .then((res) => {
        const fetched: any[] = Array.isArray(res.data?.data) ? res.data.data : [];
        const merged = DEFAULT_CONFIG_KEYS.map((dk) => {
          const match = fetched.find((f) => f.key === dk.key);
          return match ? { key: match.key, value: String(match.value ?? ''), description: match.description || dk.description } : dk;
        });
        fetched.forEach((f) => {
          if (f?.key && ALLOWED_ADMIN_KEYS.has(f.key) && !merged.some((m) => m.key === f.key)) {
            merged.push({ key: f.key, value: String(f.value ?? ''), description: f.description });
          }
        });
        setConfigs(merged);
      })
      .catch(() => popup.error('Error', 'Failed to load platform configuration'))
      .finally(() => setLoading(false));
  }, []);

  const updateKey = (key: string, value: string) => {
    setConfigs((prev) => prev.map((c) => (c.key === key ? { ...c, value } : c)));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payloadConfigs = configs.filter(
        (c) => ALLOWED_ADMIN_KEYS.has(c.key) && (c.key !== 'WHATSAPP_ALERT_RECIPIENTS' || String(c.value).trim() !== '')
      );
      await api.put('/admin/config', { configs: payloadConfigs });
      toast.success('Config Saved', 'Platform settings updated live');
    } catch (err: any) {
      popup.error(
        'Validation / Save Error',
        err?.response?.data?.error?.message || 'Failed to save configuration'
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 40 }} />;
  }

  return (
    <View>
      <View style={styles.card}>
        <Text style={styles.title}>Platform Configuration</Text>
        <Text style={styles.subtitle}>
          Whitelisted live switches for launch day, commissions, and delivery rules
        </Text>

        {configs.map((cfg) => {
          const isBool = BOOLEAN_KEYS.has(cfg.key);
          const boolVal = ['true', '1', 'on'].includes(String(cfg.value).toLowerCase());
          return (
            <View key={cfg.key} style={styles.cfgRow}>
              <View style={isBool ? styles.cfgBoolHeader : undefined}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cfgKey}>{cfg.key}</Text>
                  {cfg.description ? (
                    <Text style={styles.cfgDesc}>{cfg.description}</Text>
                  ) : null}
                </View>
                {isBool ? (
                  <Switch
                    value={boolVal}
                    onValueChange={(next) => updateKey(cfg.key, next ? 'true' : 'false')}
                    trackColor={{ false: '#D1D5DB', true: BrandColors.secondaryLight }}
                    thumbColor={boolVal ? BrandColors.secondary : '#9CA3AF'}
                  />
                ) : null}
              </View>
              {!isBool ? (
                <TextInput
                  style={styles.input}
                  value={cfg.value}
                  onChangeText={(val) => updateKey(cfg.key, val)}
                  placeholder="Enter value"
                />
              ) : null}
            </View>
          );
        })}

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={BrandColors.surface} />
          ) : (
            <Text style={styles.saveBtnText}>Save Platform Config</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function AdminProfileTab() {
  const { user, logout, updateUser } = useAuthStore();
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/admin/profile')
      .then((res) => {
        const d = res.data?.data;
        if (d) {
          setName(d.name || '');
          setEmail(d.email || '');
          setPhone(d.phone || '');
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    if (!name.trim()) {
      popup.alert('Required', 'Admin name is required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      const res = await api.put('/admin/profile', {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
      });
      if (res.data?.data) {
        updateUser({ name: res.data.data.name, email: res.data.data.email });
      }
      toast.success('Profile Updated', 'Admin account saved');
    } catch (err: any) {
      popup.error('Error', err?.response?.data?.error?.message || 'Failed to update admin profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => {
    popup.confirm({
      title: 'Admin Logout',
      message: 'Sign out of Super Admin Console?',
      confirmText: 'Sign Out',
      destructive: true,
      onConfirm: async () => {
        await logout();
        router.replace('/(auth)/login');
      },
    });
  };

  if (loading) {
    return <ActivityIndicator size="large" color={BrandColors.primary} style={{ marginTop: 40 }} />;
  }

  return (
    <View>
      <View style={styles.card}>
        <Text style={styles.title}>Admin Account</Text>
        <Text style={styles.subtitle}>Manage administrator identity & contact details</Text>

        <Text style={styles.fieldLabel}>Full Name</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Admin Name" />

        <Text style={styles.fieldLabel}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          placeholder="admin@tastifyy.in"
        />

        <Text style={styles.fieldLabel}>Phone</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+91 9876543210"
        />

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
        >
          <Text style={styles.saveBtnText}>{saving ? 'Saving...' : 'Save Admin Profile'}</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={styles.logoutCardBtn} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={18} color={BrandColors.danger} />
        <Text style={styles.logoutText}>Sign Out from Super Admin Console</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 14,
  },
  title: { fontSize: 17, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2, marginBottom: 12 },
  cfgRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.background,
  },
  cfgBoolHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cfgKey: { fontSize: 12, fontWeight: '800', color: BrandColors.text },
  cfgDesc: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2, marginBottom: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: BrandColors.textSecondary, marginTop: 10, marginBottom: 5 },
  input: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
    color: BrandColors.text,
  },
  saveBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 16,
  },
  saveBtnText: { fontSize: 14, fontWeight: '800', color: BrandColors.surface },
  logoutCardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: BrandColors.dangerLight,
    borderWidth: 1,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 14,
  },
  logoutText: { fontSize: 14, fontWeight: '800', color: BrandColors.danger },
});
