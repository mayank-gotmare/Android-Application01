import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, TextInput } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useAuthStore } from '../../store/authStore';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import LocationModal from '../../components/LocationModal';
import {
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';

export default function DeliveryProfile() {
  const { user, logout } = useAuthStore();
  const [stats, setStats] = useState<any>(null);
  const [profile, setProfile] = useState({
    name: '', phone: '', email: '', vehicle_type: '', vehicle_number: '', vehicle_model: '',
    bank_account_number: '', ifsc_code: '', upi_id: '',
  });
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [pincode, setPincode] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([api.get('/delivery/dashboard'), api.get('/delivery/profile')])
      .then(([dashboardRes, profileRes]) => {
        setStats(dashboardRes.data.data);
        const data = profileRes.data.data;
        setProfile({
          name: data.name || '', phone: data.phone || '', email: data.email || '',
          vehicle_type: data.vehicle_type || '', vehicle_number: data.vehicle_number || '', vehicle_model: data.vehicle_model || '',
          bank_account_number: data.bank_account_number || '', ifsc_code: data.ifsc_code || '', upi_id: data.upi_id || '',
        });
        const lat = Number(data.current_latitude);
        const lng = Number(data.current_longitude);
        if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
          setCoords({ latitude: lat, longitude: lng });
        }
      })
      .catch(err => popup.error('Error', err.response?.data?.error?.message || 'Failed to load profile'))
      .finally(() => setLoading(false));
  }, []);

  const updateField = (key: keyof typeof profile, value: string) => {
    setProfile(current => ({ ...current, [key]: value }));
  };

  const applySelectedLocation = (addr: DetectedAddress) => {
    setCoords({ latitude: addr.latitude, longitude: addr.longitude });
    if (addr.pincode) setPincode(addr.pincode);
    setLocationLabel(addr.displayName || addr.shortName || addr.city || '');
  };

  const handleQuickGps = async () => {
    setLocatingAction('gps');
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        applySelectedLocation(result.address);
        toast.success(
          'Live GPS Applied 📍',
          result.address.pincode
            ? `${result.address.shortName || result.address.city} • ${result.address.pincode}`
            : result.address.displayName
        );
      } else {
        popup.error('GPS Unavailable', result.error || 'Could not detect GPS location.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleApplyPincode = async () => {
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanPin)) {
      toast.warning('Invalid Pincode', 'Please enter a valid 6-digit Indian pincode.');
      return;
    }
    setLocatingAction('pincode');
    try {
      const result = await lookupAddressByPincode(cleanPin);
      if (result.ok && result.address) {
        applySelectedLocation(result.address);
        toast.success('Pincode Applied 📍', `${result.address.city} • ${cleanPin}`);
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const saveProfile = async () => {
    if (!profile.name.trim() || !profile.phone.trim()) {
      popup.alert('Missing Info', 'Name and phone are required.', 'warning');
      return;
    }
    setSaving(true);
    try {
      await api.put('/delivery/profile', {
        ...profile,
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
      });
      toast.success('Profile Saved', 'Delivery partner profile & service location updated.');
    } catch (err: any) {
      popup.error('Error', err.response?.data?.error?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/(auth)/login');
  };

  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={BrandColors.primary} /></View>;

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Rider Profile</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.avatar}><Text style={styles.avatarText}>{user?.name?.charAt(0) || 'R'}</Text></View>
          <Text style={styles.name}>{profile.name || user?.name}</Text>
          <Text style={styles.phone}>{profile.phone ? `+91 ${profile.phone}` : user?.phone}</Text>
          <View style={[styles.badge, stats?.status === 'approved' ? styles.badgeActive : styles.badgePending]}>
            <Text style={[styles.badgeText, stats?.status === 'approved' ? styles.badgeTextActive : styles.badgeTextPending]}>
              {stats?.status === 'approved' ? 'Verified Partner' : 'Verification Pending'}
            </Text>
          </View>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.formTitle}>Personal Details</Text>
          <Text style={styles.label}>Full Name</Text>
          <TextInput style={styles.input} value={profile.name} onChangeText={value => updateField('name', value)} />
          <Text style={styles.label}>Phone</Text>
          <TextInput style={styles.input} value={profile.phone} onChangeText={value => updateField('phone', value)} keyboardType="phone-pad" />
          <Text style={styles.label}>Email</Text>
          <TextInput style={styles.input} value={profile.email} onChangeText={value => updateField('email', value)} keyboardType="email-address" autoCapitalize="none" />

          <Text style={styles.formTitle}>Vehicle Details</Text>
          <Text style={styles.label}>Vehicle Type</Text>
          <TextInput style={styles.input} value={profile.vehicle_type} onChangeText={value => updateField('vehicle_type', value)} placeholder="Bike / Scooter" />
          <Text style={styles.label}>Vehicle Number</Text>
          <TextInput style={styles.input} value={profile.vehicle_number} onChangeText={value => updateField('vehicle_number', value.toUpperCase())} autoCapitalize="characters" />
          <Text style={styles.label}>Vehicle Model</Text>
          <TextInput style={styles.input} value={profile.vehicle_model} onChangeText={value => updateField('vehicle_model', value)} placeholder="Honda Activa" />

          <Text style={styles.formTitle}>Payout Details</Text>
          <Text style={styles.label}>Bank Account Number</Text>
          <TextInput style={styles.input} value={profile.bank_account_number} onChangeText={value => updateField('bank_account_number', value)} keyboardType="number-pad" />
          <Text style={styles.label}>IFSC Code</Text>
          <TextInput style={styles.input} value={profile.ifsc_code} onChangeText={value => updateField('ifsc_code', value.toUpperCase())} autoCapitalize="characters" />
          <Text style={styles.label}>UPI ID</Text>
          <TextInput style={styles.input} value={profile.upi_id} onChangeText={value => updateField('upi_id', value)} autoCapitalize="none" placeholder="name@bank" />

          <Text style={[styles.formTitle, { marginTop: 18 }]}>Service Location & Pincode</Text>
          <View style={styles.locationToolbar}>
            <TouchableOpacity
              style={styles.locationActionBtn}
              onPress={handleQuickGps}
              disabled={locatingAction !== null}
            >
              {locatingAction === 'gps' ? (
                <ActivityIndicator size="small" color={BrandColors.primary} />
              ) : (
                <Ionicons name="locate" size={15} color={BrandColors.primary} />
              )}
              <Text style={styles.locationActionText}>
                {locatingAction === 'gps' ? 'Detecting GPS...' : 'Grant GPS Location'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.locationPickerBtn}
              onPress={() => setLocationModalVisible(true)}
              disabled={locatingAction !== null}
            >
              <Ionicons name="map-outline" size={15} color={BrandColors.text} />
              <Text style={styles.locationPickerText}>Location Picker</Text>
            </TouchableOpacity>
          </View>

          {coords && (
            <View style={styles.coordsPill}>
              <Ionicons name="checkmark-circle" size={14} color={BrandColors.secondary} />
              <Text style={styles.coordsText} numberOfLines={2}>
                Pinned: {locationLabel ? `${locationLabel} • ` : ''}
                ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)})
              </Text>
            </View>
          )}

          <Text style={styles.label}>Service Pincode</Text>
          <View style={styles.pincodeApplyRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={pincode}
              onChangeText={t => setPincode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="Enter 6-digit pincode (e.g. 441802)"
              keyboardType="numeric"
              maxLength={6}
            />
            <TouchableOpacity
              style={[styles.applyPinBtn, locatingAction !== null && styles.disabled]}
              onPress={handleApplyPincode}
              disabled={locatingAction !== null}
            >
              {locatingAction === 'pincode' ? (
                <ActivityIndicator size="small" color={BrandColors.surface} />
              ) : (
                <Text style={styles.applyPinBtnText}>Apply Pin</Text>
              )}
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={[styles.saveBtn, saving && styles.disabled]} onPress={saveProfile} disabled={saving}>
            {saving ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.saveText}>Save Profile</Text>}
          </TouchableOpacity>
        </View>

        <View style={styles.statsCard}>
          <Text style={styles.statsTitle}>Today&apos;s Performance</Text>
          <View style={styles.statsRow}>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>{stats?.today_deliveries || 0}</Text>
              <Text style={styles.statLbl}>Deliveries</Text>
            </View>
            <View style={styles.statBox}>
              <Text style={styles.statVal}>₹{stats?.today_earnings || 0}</Text>
              <Text style={styles.statLbl}>Earnings</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Text style={styles.logoutText}>Log Out</Text>
        </TouchableOpacity>
      </ScrollView>

      <LocationModal
        isOpen={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
        title="Delivery Service Area"
        subtitle="Use GPS or apply a 6-digit pincode"
        currentAddress={locationLabel || (coords ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}` : null)}
        currentPincode={pincode}
        onSelectLocation={applySelectedLocation}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { padding: 24, paddingTop: 60, backgroundColor: BrandColors.surface, borderBottomWidth: 1, borderBottomColor: BrandColors.border },
  title: { fontSize: 28, fontWeight: '900', color: BrandColors.text },
  
  content: { padding: 24 },
  
  card: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 32, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.03, shadowRadius: 10, elevation: 2, marginBottom: 24 },
  avatar: { width: 80, height: 80, borderRadius: 40, backgroundColor: BrandColors.secondary, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  avatarText: { fontSize: 32, fontWeight: '900', color: BrandColors.surface },
  name: { fontSize: 24, fontWeight: '800', color: BrandColors.text, marginBottom: 4 },
  phone: { fontSize: 16, color: BrandColors.textMuted, marginBottom: 16 },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  badgeActive: { backgroundColor: BrandColors.secondaryLight },
  badgePending: { backgroundColor: BrandColors.primaryLight },
  badgeText: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase' },
  badgeTextActive: { color: BrandColors.secondary },
  badgeTextPending: { color: BrandColors.primaryDark },

  statsCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 24, shadowColor: '#000', shadowOpacity: 0.03, shadowRadius: 10, elevation: 2, marginBottom: 32 },
  formCard: { backgroundColor: BrandColors.surface, borderRadius: 24, padding: 24, shadowColor: '#000', shadowOpacity: 0.03, shadowRadius: 10, elevation: 2, marginBottom: 24 },
  formTitle: { fontSize: 17, fontWeight: '800', color: BrandColors.text, marginTop: 4, marginBottom: 12 },
  locationToolbar: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  locationActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.primaryLight,
    borderWidth: 1,
    borderColor: BrandColors.primary,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 10,
  },
  locationActionText: { fontSize: 12, fontWeight: '800', color: BrandColors.primaryDark },
  locationPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  locationPickerText: { fontSize: 12, fontWeight: '700', color: BrandColors.text },
  coordsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 4,
  },
  coordsText: { fontSize: 11, fontWeight: '700', color: '#047857', flex: 1 },
  pincodeApplyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  applyPinBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPinBtnText: { color: BrandColors.surface, fontSize: 12, fontWeight: '800' },
  label: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary, marginTop: 10, marginBottom: 6 },
  input: { backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15, color: BrandColors.text },
  saveBtn: { backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 15, alignItems: 'center', marginTop: 22 },
  saveText: { color: BrandColors.surface, fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  statsTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text, marginBottom: 16 },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  statBox: { flex: 1, backgroundColor: BrandColors.background, borderRadius: 16, padding: 16, alignItems: 'center', marginHorizontal: 4 },
  statVal: { fontSize: 24, fontWeight: '900', color: BrandColors.primary, marginBottom: 4 },
  statLbl: { fontSize: 13, color: BrandColors.textSecondary, fontWeight: '600' },

  logoutBtn: { backgroundColor: BrandColors.primaryLight, borderRadius: 16, paddingVertical: 18, alignItems: 'center' },
  logoutText: { color: BrandColors.primaryDark, fontSize: 16, fontWeight: '800' },
});
