import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, Alert
} from 'react-native';
import { router } from 'expo-router';
import api from '../../api/axios';
import { BrandColors } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { popup, toast } from '../../store/popupStore';

export default function RegisterRestaurantScreen() {
  const { setAuth } = useAuthStore();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!email.trim() || !password.trim() || !restaurantName.trim() || !phone.trim()) {
      toast.warning('Missing Fields', 'Please fill out all fields.');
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

      // 2. Seed initial restaurant record so dashboard loads cleanly
      try {
        await api.post('/onboarding/restaurant', {
          name: restaurantName.trim(),
          type: 'restaurant',
          owner_name: restaurantName.trim() + ' Admin',
          phone: phone.trim(),
          email: email.trim(),
        });
      } catch (_) {}

      toast.success('Partner Account Created! 🏪', 'Redirecting to your restaurant portal...');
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

          <Text style={styles.label}>Contact Number</Text>
          <TextInput
            style={styles.input}
            placeholder="+91 98765 43210"
            placeholderTextColor={BrandColors.textMuted}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>Admin Email Address</Text>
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
