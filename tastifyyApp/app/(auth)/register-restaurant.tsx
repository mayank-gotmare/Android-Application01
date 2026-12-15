import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import {
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';
import LocationModal from '../../components/LocationModal';
import { popup, toast } from '../../store/popupStore';

export default function RegisterRestaurantScreen() {
  const { setAuth } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('');
  const [city, setCity] = useState('Sakoli');
  const [stateName, setStateName] = useState('Maharashtra');
  const [addressLine, setAddressLine] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [applyingPin, setApplyingPin] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  const applySelectedAddress = (addr: DetectedAddress) => {
    setCoords({ latitude: addr.latitude, longitude: addr.longitude });
    if (addr.pincode) setPincode(addr.pincode);
    if (addr.city) setCity(addr.city);
    if (addr.state) setStateName(addr.state);
    if (addr.displayName) setAddressLine(addr.displayName);
  };

  const handleDetectGps = async () => {
    setDetectingGps(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        applySelectedAddress(result.address);
        toast.success(
          'Location Detected 📍',
          result.address.pincode ? `Pincode: ${result.address.pincode}` : result.address.city
        );
      } else {
        toast.warning('GPS Unavailable', result.error || 'Please enter your 6-digit Pincode or use the Location Picker.');
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleApplyPincode = async () => {
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanPin)) {
      toast.warning('Invalid Pincode', 'Please enter a valid 6-digit Indian pincode.');
      return;
    }
    setApplyingPin(true);
    try {
      const result = await lookupAddressByPincode(cleanPin);
      if (result.ok && result.address) {
        applySelectedAddress(result.address);
        toast.success('Pincode Applied 📍', `${result.address.city} • ${cleanPin}`);
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve pincode.');
      }
    } finally {
      setApplyingPin(false);
    }
  };

  const handleSubmit = async () => {
    if (!email.trim() || !password.trim() || !restaurantName.trim() || !phone.trim() || !/^\d{6}$/.test(pincode.trim())) {
      toast.warning('Required Fields', 'Please fill Restaurant Name, Phone, Email, Password, and a valid 6-digit Pincode.');
      return;
    }

    setLoading(true);
    try {
      // 1. Create a user account with role 'restaurant_partner'
      const res = await api.post('/auth/register', {
        email: email.trim(),
        password,
        name: restaurantName.trim() + ' Admin',
        phone: phone.trim(),
        role: 'restaurant_partner'
      });

      const token = res.data.session?.access_token;
      if (!res.data.user || !token) throw new Error('Registration failed');

      await setAuth(res.data.user, token, res.data.session?.refresh_token);

      // 2. Create restaurant record with Pincode so nearby customers can discover it immediately
      await api.post('/onboarding/restaurant', {
        name: restaurantName.trim(),
        type: 'restaurant',
        owner_name: restaurantName.trim() + ' Admin',
        phone: phone.trim(),
        email: email.trim(),
        address_line: addressLine.trim() || `${city.trim() || 'Sakoli'} (${pincode.trim()})`,
        city: city.trim() || 'Sakoli',
        state: stateName.trim() || 'Maharashtra',
        pincode: pincode.trim(),
        latitude: coords?.latitude || 21.0827,
        longitude: coords?.longitude || 79.9839,
        service_radius_km: 5,
      });

      toast.success('Partner Store Live! 🏪', `Customers near ${pincode.trim()} can now discover you.`);
      router.replace('/(restaurant)/dashboard');
    } catch (err: any) {
      const msg = err.response?.data?.error?.message
        || err.response?.data?.error
        || err.message
        || 'Authentication failed. Please try again.';
      popup.error('Registration Error', msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">

        {/* Header / Brand */}
        <View style={styles.header}>
          <Text style={styles.brand}>Partner with Tastifyy</Text>
          <Text style={styles.tagline}>
            Reach more customers and grow your business today.
          </Text>
        </View>

        {/* Form */}
        <View style={styles.form}>
          <Text style={styles.label}>Restaurant Name</Text>
          <TextInput
            style={styles.input}
            placeholder="Tastifyy Pizzeria"
            placeholderTextColor={BrandColors.textMuted}
            value={restaurantName}
            onChangeText={setRestaurantName}
            autoCapitalize="words"
          />

          <Text style={styles.label}>Contact Number *</Text>
          <TextInput
            style={styles.input}
            placeholder="+91 98765 43210"
            placeholderTextColor={BrandColors.textMuted}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />

          <View style={styles.gpsHeaderRow}>
            <Text style={[styles.label, { marginTop: 12 }]}>Store Location & Pincode *</Text>
            <View style={styles.gpsBtnGroup}>
              <TouchableOpacity
                style={styles.gpsFillBtn}
                onPress={handleDetectGps}
                disabled={detectingGps || applyingPin}
              >
                {detectingGps ? (
                  <ActivityIndicator size="small" color={BrandColors.primary} />
                ) : (
                  <>
                    <Ionicons name="navigate" size={13} color={BrandColors.primary} />
                    <Text style={styles.gpsFillText}>Grant GPS</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.pickerOutlineBtn}
                onPress={() => setLocationModalVisible(true)}
                disabled={detectingGps || applyingPin}
              >
                <Ionicons name="map-outline" size={13} color={BrandColors.text} />
                <Text style={styles.pickerOutlineText}>Picker</Text>
              </TouchableOpacity>
            </View>
          </View>

          {coords && (
            <View style={styles.coordsPill}>
              <Ionicons name="checkmark-circle" size={14} color={BrandColors.success} />
              <Text style={styles.coordsText}>
                GPS Pinned ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)})
              </Text>
            </View>
          )}

          <View style={styles.pincodeApplyRow}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Pincode (e.g. 441802)"
              placeholderTextColor={BrandColors.textMuted}
              value={pincode}
              onChangeText={(t) => setPincode(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="numeric"
              maxLength={6}
            />
            <TouchableOpacity
              style={[styles.applyPinBtn, applyingPin && { opacity: 0.65 }]}
              onPress={handleApplyPincode}
              disabled={applyingPin || detectingGps}
            >
              {applyingPin ? (
                <ActivityIndicator size="small" color={BrandColors.surface} />
              ) : (
                <Text style={styles.applyPinBtnText}>Apply Pin</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.rowTwo}>
            <View style={{ flex: 1 }}>
              <TextInput
                style={styles.input}
                placeholder="City (e.g. Sakoli)"
                placeholderTextColor={BrandColors.textMuted}
                value={city}
                onChangeText={setCity}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextInput
                style={styles.input}
                placeholder="State (e.g. Maharashtra)"
                placeholderTextColor={BrandColors.textMuted}
                value={stateName}
                onChangeText={setStateName}
              />
            </View>
          </View>

          <Text style={styles.label}>Street / Area Address</Text>
          <TextInput
            style={styles.input}
            placeholder="Main Road, Near Bus Stand..."
            placeholderTextColor={BrandColors.textMuted}
            value={addressLine}
            onChangeText={setAddressLine}
          />

          <Text style={styles.label}>Admin Email Address *</Text>
          <TextInput
            style={styles.input}
            placeholder="admin@restaurant.com"
            placeholderTextColor={BrandColors.textMuted}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="••••••••"
            placeholderTextColor={BrandColors.textMuted}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
          />

          <TouchableOpacity
            style={[styles.primaryBtn, loading && styles.primaryBtnDisabled]}
            onPress={handleSubmit}
            disabled={loading}
          >
            {loading
              ? <ActivityIndicator color={BrandColors.surface} />
              : <Text style={styles.primaryBtnText}>Create Partner Account</Text>
            }
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.ghostBtn}
            onPress={() => router.replace('/(auth)/restaurant-login' as any)}
          >
            <Text style={styles.ghostBtnText}>Already registered? Partner Sign In →</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.ghostBtn} onPress={() => router.back()}>
            <Text style={styles.ghostBtnText}>← Back to Login</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <Text style={styles.footer}>
          By continuing, you agree to our Partner Terms of Service and Privacy Policy.
        </Text>

      </ScrollView>

      <LocationModal
        isOpen={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
        title="Select Restaurant Location"
        subtitle="Use GPS or choose a pincode / service zone"
        currentAddress={addressLine || city}
        currentPincode={pincode}
        onSelectLocation={applySelectedAddress}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  scroll: { flexGrow: 1, padding: 24, paddingTop: 60 },
  header: { alignItems: 'center', marginBottom: 36, marginTop: 20 },
  brand: { fontSize: 26, fontWeight: '900', color: BrandColors.text, letterSpacing: -0.5, marginBottom: 6, textAlign: 'center' },
  tagline: { fontSize: 15, color: BrandColors.textMuted, fontWeight: '500', textAlign: 'center' },

  form: { gap: 4 },
  label: { fontSize: 13, fontWeight: '600', color: BrandColors.text, marginBottom: 6, marginTop: 12 },
  input: {
    backgroundColor: BrandColors.surface, borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 14,
    fontSize: 15, color: BrandColors.text,
    borderWidth: 1.5, borderColor: BrandColors.border,
  },
  gpsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  gpsBtnGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  gpsFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  gpsFillText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primary,
  },
  pickerOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
  },
  pickerOutlineText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.text,
  },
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
    marginBottom: 8,
  },
  coordsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
  },
  pincodeApplyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  applyPinBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPinBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.surface,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: 10,
  },

  primaryBtn: {
    backgroundColor: BrandColors.primary, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', marginTop: 32,
    shadowColor: BrandColors.primary, shadowOpacity: 0.3,
    shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },

  ghostBtn: {
    marginTop: 16,
    paddingVertical: 14, alignItems: 'center',
  },
  ghostBtnText: { color: BrandColors.textMuted, fontSize: 15, fontWeight: '600' },

  footer: { marginTop: 40, textAlign: 'center', fontSize: 11, color: BrandColors.textMuted, lineHeight: 16 },
});
