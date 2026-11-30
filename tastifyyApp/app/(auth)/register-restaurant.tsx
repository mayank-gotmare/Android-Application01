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
import { useLocationStore } from '../../store/locationStore';
import { popup, toast } from '../../store/popupStore';

export default function RegisterRestaurantScreen() {
  const { setAuth } = useAuthStore();
  const { detectLiveLocation } = useLocationStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('');
  const [city, setCity] = useState('Sakoli');
  const [addressLine, setAddressLine] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [detectingGps, setDetectingGps] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleDetectGps = async () => {
    setDetectingGps(true);
    try {
      const ok = await detectLiveLocation(true);
      const loc = useLocationStore.getState();
      if (ok && loc.coords) {
        setCoords(loc.coords);
        if (loc.pincode) setPincode(loc.pincode);
        if (loc.city) setCity(loc.city);
        if (loc.fullAddress) setAddressLine(loc.fullAddress);
        toast.success('Location Detected 📍', loc.pincode ? `Pincode: ${loc.pincode}` : loc.city);
      } else {
        toast.warning('GPS Unavailable', 'Please enter your 6-digit Pincode manually.');
      }
    } finally {
      setDetectingGps(false);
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

      await setAuth(res.data.user, token);

      // 2. Create restaurant record with Pincode so nearby customers can discover it immediately
      await api.post('/onboarding/restaurant', {
        name: restaurantName.trim(),
        type: 'restaurant',
        owner_name: restaurantName.trim() + ' Admin',
        phone: phone.trim(),
        email: email.trim(),
        address_line: addressLine.trim() || `${city.trim() || 'Sakoli'} (${pincode.trim()})`,
        city: city.trim() || 'Sakoli',
        state: 'Maharashtra',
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
            <TouchableOpacity style={styles.gpsFillBtn} onPress={handleDetectGps} disabled={detectingGps}>
              {detectingGps ? (
                <ActivityIndicator size="small" color={BrandColors.primary} />
              ) : (
                <>
                  <Ionicons name="navigate" size={13} color={BrandColors.primary} />
                  <Text style={styles.gpsFillText}>Detect GPS</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.rowTwo}>
            <View style={{ flex: 1 }}>
              <TextInput
                style={styles.input}
                placeholder="Pincode (e.g. 441802)"
                placeholderTextColor={BrandColors.textMuted}
                value={pincode}
                onChangeText={setPincode}
                keyboardType="numeric"
                maxLength={6}
              />
            </View>
            <View style={{ flex: 1 }}>
              <TextInput
                style={styles.input}
                placeholder="City (e.g. Sakoli)"
                placeholderTextColor={BrandColors.textMuted}
                value={city}
                onChangeText={setCity}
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

          {/* Guest Browse */}
          <TouchableOpacity style={styles.ghostBtn} onPress={() => router.back()}>
            <Text style={styles.ghostBtnText}>← Back to Login</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <Text style={styles.footer}>
          By continuing, you agree to our Partner Terms of Service and Privacy Policy.
        </Text>

      </ScrollView>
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
  gpsFillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: BrandColors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    marginTop: 12,
  },
  gpsFillText: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primary,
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
