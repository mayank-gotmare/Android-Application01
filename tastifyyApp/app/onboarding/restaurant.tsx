import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import LocationModal from '../../components/LocationModal';
import {
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';

export default function RestaurantOnboarding() {
  const { user } = useAuthStore();
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationModalVisible, setLocationModalVisible] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    type: 'restaurant',
    address_line: '',
    city: '',
    state: '',
    pincode: '',
    service_radius_km: '5',
    avg_preparation_time_mins: '30',
    is_pure_veg: false,
    description: '',
    email: user?.email || '',
    business_type: 'proprietorship',
    pan_number: '',
    bank_account_number: '',
    ifsc_code: '',
    bank_beneficiary_name: '',
  });

  const handleChange = (key: string, value: string | boolean) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const applySelectedAddress = (addr: DetectedAddress) => {
    setFormData((prev) => ({
      ...prev,
      address_line: addr.displayName || prev.address_line,
      city: addr.city || prev.city,
      state: addr.state || prev.state || 'Maharashtra',
      pincode: addr.pincode || prev.pincode,
    }));
    setCoords({ latitude: addr.latitude, longitude: addr.longitude });
  };

  const handleQuickGps = async () => {
    setLocatingAction('gps');
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        applySelectedAddress(result.address);
        toast.success(
          'Live GPS Applied 📍',
          result.address.pincode
            ? `${result.address.shortName || result.address.city} • ${result.address.pincode}`
            : result.address.city
        );
      } else {
        popup.error('GPS Unavailable', result.error || 'Unable to detect GPS location.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleQuickPincode = async () => {
    const cleanPin = formData.pincode.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanPin)) {
      toast.warning('Invalid Pincode', 'Please enter a valid 6-digit Indian pincode.');
      return;
    }
    setLocatingAction('pincode');
    try {
      const result = await lookupAddressByPincode(cleanPin);
      if (result.ok && result.address) {
        applySelectedAddress(result.address);
        toast.success('Pincode Applied 📍', `${result.address.city} • ${cleanPin}`);
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleNext = async () => {
    if (step === 1 && !formData.name.trim()) {
      popup.alert('Missing Info', 'Restaurant name is required.', 'warning');
      return;
    }
    if (step === 2 && (!formData.address_line.trim() || !formData.city.trim() || !formData.state.trim() || !formData.pincode.trim())) {
      popup.alert('Missing Info', 'Please enter your complete restaurant address.', 'warning');
      return;
    }
    setLoading(true);
    try {
      await api.post('/onboarding/restaurant', {
        ...formData,
        pincode: formData.pincode.trim(),
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        service_radius_km: parseInt(formData.service_radius_km, 10) || 5,
        avg_preparation_time_mins: parseInt(formData.avg_preparation_time_mins, 10) || 30,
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
    const pan = formData.pan_number.trim().toUpperCase();
    const ifsc = formData.ifsc_code.trim().toUpperCase();
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      popup.alert('Invalid PAN', 'Please enter a valid 10-character PAN (e.g., ABCDE1234F).', 'warning');
      return;
    }
    if (!formData.bank_beneficiary_name.trim() || !formData.bank_account_number.trim() || ifsc.length < 11) {
      popup.alert('Missing Info', 'Bank account holder name, account number, and 11-character IFSC code are required.', 'warning');
      return;
    }

    setLoading(true);
    let onboardingStatus: string | null = null;
    try {
      await api.post('/onboarding/restaurant', {
        ...formData,
        pan_number: pan,
        ifsc_code: ifsc,
        pincode: formData.pincode.trim(),
        latitude: coords?.latitude ?? 21.0827,
        longitude: coords?.longitude ?? 79.9839,
        service_radius_km: parseInt(formData.service_radius_km, 10) || 5,
        avg_preparation_time_mins: parseInt(formData.avg_preparation_time_mins, 10) || 30,
        onboarding_step: 'complete',
      });
      const subRes = await api.post('/onboarding/restaurant/submit');
      onboardingStatus = subRes.data?.data?.status || null;
    } catch (err: any) {
      setLoading(false);
      popup.error('Error', err.response?.data?.error?.message || 'Failed to submit application');
      return;
    }

    const goNextScreen = () => {
      if (onboardingStatus === 'active') {
        router.replace('/(restaurant)/dashboard');
      } else {
        router.replace('/onboarding/status');
      }
    };

    try {
      const contactEmail = formData.email.trim() || user?.email || '';
      await api.post('/payments/linked-account', {
        name: formData.name.trim(),
        email: contactEmail,
        business_type: formData.business_type,
        pan_number: pan,
      });
      await api.post('/payments/stakeholder', {
        name: formData.bank_beneficiary_name.trim() || formData.name.trim(),
        email: contactEmail,
        phone: user?.phone || '',
        relationship: formData.business_type === 'private_limited' ? 'director' : 'proprietor',
        ownership_percentage: 100,
      });
      await api.post('/payments/product-config', {
        account_number: formData.bank_account_number.trim(),
        ifsc_code: ifsc,
        beneficiary_name: formData.bank_beneficiary_name.trim(),
      });
      toast.success('Application Submitted', 'Restaurant & Razorpay Route account configured!');
      goNextScreen();
    } catch (routeErr: any) {
      const routeMsg =
        routeErr?.response?.data?.error?.message ||
        (typeof routeErr?.response?.data?.error === 'string' ? routeErr.response.data.error : null) ||
        'Application was submitted, but Razorpay Route KYC setup can be completed from Profile.';
      popup.confirm({
        title: 'Route Setup Attention',
        message: `${routeMsg}\n\nContinue to your partner status now and finish Route setup anytime in Profile?`,
        confirmText: 'Continue',
        cancelText: 'Stay & Retry',
        type: 'warning',
        onConfirm: goNextScreen,
      });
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
          <Text style={styles.subtitle}>Step {step} of 3</Text>
        </View>
        <View style={styles.iconWrap}><Text style={styles.icon}>🏪</Text></View>
      </View>

      {step === 1 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Basic Information</Text>

          <Text style={styles.label}>Restaurant Name</Text>
          <TextInput
            style={styles.input}
            placeholder="The Spice Grill"
            value={formData.name}
            onChangeText={(val) => handleChange('name', val)}
          />

          <Text style={styles.label}>Description</Text>
          <TextInput
            style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
            placeholder="Tell us about your restaurant..."
            multiline
            value={formData.description}
            onChangeText={(val) => handleChange('description', val)}
          />

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Pure Vegetarian</Text>
            <Switch
              value={formData.is_pure_veg}
              onValueChange={(val) => handleChange('is_pure_veg', val)}
              trackColor={{ false: BrandColors.border, true: BrandColors.primary }}
            />
          </View>

          <TouchableOpacity style={[styles.btn, loading && styles.btnDisabled]} onPress={handleNext} disabled={loading}>
            {loading ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.btnText}>Next Step →</Text>}
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Location & Operations</Text>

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
              <Ionicons name="checkmark-circle" size={14} color={BrandColors.success} />
              <Text style={styles.coordsText}>
                GPS Pinned ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)})
              </Text>
            </View>
          )}

          <Text style={styles.label}>Street Address</Text>
          <TextInput
            style={styles.input}
            placeholder="123 Main St"
            value={formData.address_line}
            onChangeText={(val) => handleChange('address_line', val)}
          />

          <View style={styles.row}>
            <View style={styles.half}><Text style={styles.label}>City</Text><TextInput style={styles.input} value={formData.city} onChangeText={(val) => handleChange('city', val)} /></View>
            <View style={styles.half}><Text style={styles.label}>State</Text><TextInput style={styles.input} value={formData.state} onChangeText={(val) => handleChange('state', val)} /></View>
          </View>

          <Text style={styles.label}>Pincode</Text>
          <View style={styles.pincodeApplyRow}>
            <TextInput
              style={[styles.input, styles.pincodeInputFlex]}
              value={formData.pincode}
              onChangeText={(val) => handleChange('pincode', val.replace(/\D/g, '').slice(0, 6))}
              placeholder="441802"
              keyboardType="number-pad"
              maxLength={6}
            />
            <TouchableOpacity
              style={[styles.applyPinBtn, locatingAction !== null && styles.btnDisabled]}
              onPress={handleQuickPincode}
              disabled={locatingAction !== null}
            >
              {locatingAction === 'pincode' ? (
                <ActivityIndicator size="small" color={BrandColors.surface} />
              ) : (
                <Text style={styles.applyPinBtnText}>Apply</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.row}>
            <View style={styles.half}>
              <Text style={styles.label}>Delivery Radius (km)</Text>
              <TextInput style={styles.input} value={formData.service_radius_km} onChangeText={(val) => handleChange('service_radius_km', val)} keyboardType="number-pad" />
            </View>
            <View style={styles.half}>
              <Text style={styles.label}>Prep Time (mins)</Text>
              <TextInput style={styles.input} value={formData.avg_preparation_time_mins} onChangeText={(val) => handleChange('avg_preparation_time_mins', val)} keyboardType="number-pad" />
            </View>
          </View>

          <View style={[styles.row, { marginTop: 12 }]}>
            <TouchableOpacity style={styles.backBtn} onPress={() => setStep(1)}>
              <Text style={styles.backBtnText}>← Back</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.submitBtn, loading && styles.btnDisabled]} onPress={handleNext} disabled={loading}>
              {loading ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.btnText}>Next Step →</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      {step === 3 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Payment & Razorpay Route Setup</Text>
          <Text style={{ fontSize: 13, color: BrandColors.textMuted, marginBottom: 8 }}>
            Provide your PAN and bank details to activate merchant payouts via Razorpay Route.
          </Text>

          <Text style={styles.label}>Settlement Contact Email *</Text>
          <TextInput
            style={styles.input}
            placeholder="partner@restaurant.com"
            keyboardType="email-address"
            autoCapitalize="none"
            value={formData.email}
            onChangeText={(val) => handleChange('email', val)}
          />

          <Text style={styles.label}>Business PAN Number *</Text>
          <TextInput
            style={styles.input}
            placeholder="ABCDE1234F"
            autoCapitalize="characters"
            maxLength={10}
            value={formData.pan_number}
            onChangeText={(val) => handleChange('pan_number', val.toUpperCase())}
          />

          <Text style={styles.label}>Bank Beneficiary Name *</Text>
          <TextInput
            style={styles.input}
            placeholder="Name as per bank records"
            value={formData.bank_beneficiary_name}
            onChangeText={(val) => handleChange('bank_beneficiary_name', val)}
          />

          <Text style={styles.label}>Bank Account Number *</Text>
          <TextInput
            style={styles.input}
            placeholder="Account Number"
            keyboardType="number-pad"
            value={formData.bank_account_number}
            onChangeText={(val) => handleChange('bank_account_number', val)}
          />

          <Text style={styles.label}>IFSC Code *</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. HDFC0001234"
            autoCapitalize="characters"
            maxLength={11}
            value={formData.ifsc_code}
            onChangeText={(val) => handleChange('ifsc_code', val.toUpperCase())}
          />

          <View style={[styles.row, { marginTop: 14 }]}>
            <TouchableOpacity style={styles.backBtn} onPress={() => setStep(2)}>
              <Text style={styles.backBtnText}>← Back</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.submitBtn, loading && styles.btnDisabled]} onPress={handleSubmit} disabled={loading}>
              {loading ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.btnText}>Submit & Setup Payouts</Text>}
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </ScrollView>

    <LocationModal
      isOpen={locationModalVisible}
      onClose={() => setLocationModalVisible(false)}
      title="Select Restaurant Location"
      subtitle="Use GPS or choose a pincode / service zone"
      currentAddress={formData.address_line || formData.city}
      currentPincode={formData.pincode}
      onSelectLocation={applySelectedAddress}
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
  iconWrap: { width: 56, height: 56, borderRadius: 16, backgroundColor: BrandColors.primaryAlpha12, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 28 },
  section: { backgroundColor: BrandColors.surface, padding: 20, borderRadius: 20, shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 10, elevation: 3 },
  sectionTitle: { fontSize: 18, fontWeight: '800', color: BrandColors.text, marginBottom: 16 },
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
    paddingVertical: 7,
    marginBottom: 4,
  },
  coordsText: { fontSize: 11, fontWeight: '700', color: '#047857', flex: 1 },
  pincodeApplyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pincodeInputFlex: { flex: 1 },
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
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  half: { width: '48%' },
  third: { width: '31%' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 12, backgroundColor: BrandColors.background, padding: 12, borderRadius: 12 },
  switchLabel: { fontSize: 15, fontWeight: '600', color: BrandColors.text },
  btn: { backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 16, alignItems: 'center', marginTop: 24, shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
  btnDisabled: { opacity: 0.6 },
  btnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '700' },
  backBtn: { width: '30%', backgroundColor: BrandColors.border, borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  backBtnText: { color: BrandColors.textSecondary, fontSize: 15, fontWeight: '700' },
  submitBtn: { width: '65%', backgroundColor: BrandColors.primary, borderRadius: 14, paddingVertical: 16, alignItems: 'center', shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 12, elevation: 8 },
});
