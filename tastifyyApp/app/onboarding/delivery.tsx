import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import LocationModal from '../../components/LocationModal';
import {
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';

export default function DeliveryOnboarding() {
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [pincode, setPincode] = useState('');
  const [locationLabel, setLocationLabel] = useState('');
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [formData, setFormData] = useState({
    vehicle_type: 'bike',
    vehicle_number: '',
    vehicle_model: '',
    license_number: '',
    bank_account_number: '',
    ifsc_code: '',
    upi_id: '',
    availability_type: 'full_time',
  });

  const handleChange = (key: string, value: string) => {
    setFormData({ ...formData, [key]: value });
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

  const handleNext = async () => {
    if (!formData.vehicle_number || !formData.license_number) {
      popup.alert('Missing Info', 'Vehicle and License details are required.', 'warning');
      return;
    }
    setLoading(true);
    try {
      await api.post('/onboarding/delivery', {
        ...formData,
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        onboarding_step: step + 1,
      });
      setStep(step + 1);
    } catch (err: any) {
      popup.error('Error', err.response?.data?.error?.message || 'Failed to save progress');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!formData.bank_account_number || !formData.ifsc_code) {
      popup.alert('Missing Info', 'Bank details are required for payouts.', 'warning');
      return;
    }
    setLoading(true);
    try {
      await api.post('/onboarding/delivery', {
        ...formData,
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        onboarding_step: 'complete',
      });
      await api.post('/onboarding/delivery/submit');
      router.replace('/onboarding/status');
    } catch (err: any) {
      popup.error('Error', err.response?.data?.error?.message || 'Failed to submit application');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Partner Onboarding</Text>
          <Text style={styles.subtitle}>Step {step} of 2</Text>
        </View>
        <View style={styles.iconWrap}><Text style={styles.icon}>🛵</Text></View>
      </View>

      {step === 1 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Vehicle & License Details</Text>

          <Text style={styles.label}>Vehicle Type</Text>
          <View style={styles.tabs}>
            {['bike', 'scooter', 'bicycle'].map((type) => (
              <TouchableOpacity
                key={type}
                style={[styles.tab, formData.vehicle_type === type && styles.tabActive]}
                onPress={() => handleChange('vehicle_type', type)}
              >
                <Text style={[styles.tabText, formData.vehicle_type === type && styles.tabTextActive]}>
                  {type.charAt(0).toUpperCase() + type.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          
          <Text style={styles.label}>Vehicle Model</Text>
          <TextInput
            style={styles.input}
            placeholder="Honda Activa"
            value={formData.vehicle_model}
            onChangeText={(val) => handleChange('vehicle_model', val)}
          />

          <Text style={styles.label}>Vehicle Number</Text>
          <TextInput
            style={styles.input}
            placeholder="MH 12 AB 1234"
            autoCapitalize="characters"
            value={formData.vehicle_number}
            onChangeText={(val) => handleChange('vehicle_number', val)}
          />

          <Text style={styles.label}>Driving License No.</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter DL Number"
            autoCapitalize="characters"
            value={formData.license_number}
            onChangeText={(val) => handleChange('license_number', val)}
          />

          <TouchableOpacity style={[styles.btn, loading && styles.btnDisabled]} onPress={handleNext} disabled={loading}>
            {loading ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.btnText}>Next Step →</Text>}
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Location, Payout & Preferences</Text>

          <Text style={styles.label}>Preferred Delivery Area (GPS / Pincode)</Text>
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
                {locationLabel ? `${locationLabel} • ` : ''}
                ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)})
              </Text>
            </View>
          )}

          <View style={styles.pincodeApplyRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="6-digit Pincode (e.g. 441802)"
              keyboardType="number-pad"
              maxLength={6}
              value={pincode}
              onChangeText={(val) => setPincode(val.replace(/\D/g, '').slice(0, 6))}
            />
            <TouchableOpacity
              style={[styles.applyPinBtn, locatingAction !== null && styles.btnDisabled]}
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

          <Text style={styles.label}>Work Type</Text>
          <View style={styles.tabs}>
            <TouchableOpacity style={[styles.tab, formData.availability_type === 'full_time' && styles.tabActive]} onPress={() => handleChange('availability_type', 'full_time')}>
              <Text style={[styles.tabText, formData.availability_type === 'full_time' && styles.tabTextActive]}>Full-Time</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.tab, formData.availability_type === 'part_time' && styles.tabActive]} onPress={() => handleChange('availability_type', 'part_time')}>
              <Text style={[styles.tabText, formData.availability_type === 'part_time' && styles.tabTextActive]}>Part-Time</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Bank Account Number</Text>
          <TextInput
            style={styles.input}
            placeholder="Account Number"
            keyboardType="number-pad"
            value={formData.bank_account_number}
            onChangeText={(val) => handleChange('bank_account_number', val)}
          />

          <Text style={styles.label}>IFSC Code</Text>
          <TextInput
            style={styles.input}
            placeholder="Bank IFSC Code"
            autoCapitalize="characters"
            value={formData.ifsc_code}
            onChangeText={(val) => handleChange('ifsc_code', val)}
          />

          <Text style={styles.label}>UPI ID (Optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="name@bank"
            autoCapitalize="none"
            value={formData.upi_id}
            onChangeText={(val) => handleChange('upi_id', val)}
          />

          <View style={[styles.row, { marginTop: 12 }]}>
            <TouchableOpacity style={styles.backBtn} onPress={() => setStep(1)}>
              <Text style={styles.backBtnText}>← Back</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.submitBtn, loading && styles.btnDisabled]} onPress={handleSubmit} disabled={loading}>
              {loading ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.btnText}>Submit Application</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}
    </ScrollView>

    <LocationModal
      isOpen={locationModalVisible}
      onClose={() => setLocationModalVisible(false)}
      title="Preferred Delivery Area"
      subtitle="Use GPS or apply your 6-digit pincode"
      currentAddress={locationLabel || (coords ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}` : null)}
      currentPincode={pincode}
      onSelectLocation={applySelectedLocation}
    />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  content: { padding: 24, paddingTop: 60, paddingBottom: 40 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  title: { fontSize: 28, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 16, color: BrandColors.textMuted, marginTop: 4 },
  iconWrap: { width: 56, height: 56, borderRadius: 16, backgroundColor: BrandColors.secondaryLight, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 28 },
  section: { backgroundColor: BrandColors.surface, padding: 20, borderRadius: 20, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, elevation: 3 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: BrandColors.text, marginBottom: 16 },
  locationToolbar: { flexDirection: 'row', gap: 10, marginBottom: 8 },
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
    marginBottom: 8,
  },
  coordsText: { fontSize: 11, fontWeight: '700', color: '#047857', flex: 1 },
  pincodeApplyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  applyPinBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPinBtnText: { color: BrandColors.surface, fontSize: 12, fontWeight: '800' },
  label: { fontSize: 13, fontWeight: '600', color: BrandColors.text, marginBottom: 6, marginTop: 12 },
  input: { backgroundColor: BrandColors.background, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, color: BrandColors.text, borderWidth: 1, borderColor: BrandColors.border },
  tabs: { flexDirection: 'row', backgroundColor: BrandColors.border, borderRadius: 12, padding: 4, marginBottom: 8 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  tabActive: { backgroundColor: BrandColors.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  tabText: { fontSize: 14, fontWeight: '600', color: BrandColors.textMuted },
  tabTextActive: { color: BrandColors.primary, fontWeight: '700' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  btn: { backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 24, shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '700' },
  backBtn: { width: '30%', backgroundColor: BrandColors.border, borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  backBtnText: { color: BrandColors.textSecondary, fontSize: 15, fontWeight: '700' },
  submitBtn: { width: '65%', backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 16, alignItems: 'center', shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 12, elevation: 8 },
});
