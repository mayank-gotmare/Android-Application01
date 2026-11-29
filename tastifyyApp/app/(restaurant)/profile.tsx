import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Switch,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { router } from 'expo-router';
import { BrandColors } from '../../constants/theme';

export default function RestaurantProfileScreen() {
  const { logout } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [pincode, setPincode] = useState('');
  const [cuisineTags, setCuisineTags] = useState('');
  const [prepTime, setPrepTime] = useState('');
  const [serviceRadius, setServiceRadius] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isPureVeg, setIsPureVeg] = useState(false);

  const fetchProfile = async () => {
    try {
      const res = await api.get('/profile');
      if (res.data?.success) {
        const r = res.data.data;
        setName(r.name || '');
        setPhone(r.phone || '');
        setEmail(r.email || '');
        setAddressLine(r.address_line || '');
        setCity(r.city || '');
        setPincode(r.pincode || '');
        setCuisineTags((r.cuisine_tags || []).join(', '));
        setPrepTime(r.avg_preparation_time_mins?.toString() || '');
        setServiceRadius(r.service_radius_km?.toString() || '');
        setIsOpen(r.is_open || false);
        setIsPureVeg(r.is_pure_veg || false);
      }
    } catch (err) {
      console.error('Failed to fetch restaurant profile', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleToggleAcceptingOrders = async (newVal: boolean) => {
    setIsOpen(newVal);
    try {
      await api.patch('/profile/accepting-orders', { is_open: newVal });
    } catch {
      setIsOpen(!newVal);
      Alert.alert('Error', 'Failed to update store status');
    }
  };

  const handleSaveProfile = async () => {
    if (!name.trim()) {
      Alert.alert('Required', 'Please enter restaurant name.');
      return;
    }

    setSaving(true);
    try {
      const tags = cuisineTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address_line: addressLine.trim(),
        city: city.trim(),
        pincode: pincode.trim(),
        cuisine_tags: tags,
        avg_preparation_time_mins: prepTime ? parseInt(prepTime, 10) : undefined,
        service_radius_km: serviceRadius ? parseFloat(serviceRadius) : undefined,
        is_pure_veg: isPureVeg,
      };

      await api.put('/profile', payload);
      Alert.alert('Success', 'Restaurant profile updated successfully!');
    } catch (err: any) {
      Alert.alert('Error', err.response?.data?.error?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert('Sign Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Restaurant Profile</Text>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
          <Ionicons name="log-out-outline" size={20} color={BrandColors.danger} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Store Open/Closed Card */}
        <View style={styles.statusCard}>
          <View style={styles.statusLeft}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isOpen ? BrandColors.secondary : BrandColors.danger },
              ]}
            />
            <View>
              <Text style={styles.statusTitle}>
                {isOpen ? 'Store is Open' : 'Store is Closed'}
              </Text>
              <Text style={styles.statusSub}>
                {isOpen ? 'Accepting customer orders' : 'Not accepting orders right now'}
              </Text>
            </View>
          </View>
          <Switch
            value={isOpen}
            onValueChange={handleToggleAcceptingOrders}
            trackColor={{ false: BrandColors.border, true: BrandColors.secondaryLight }}
            thumbColor={isOpen ? BrandColors.secondaryDark : BrandColors.textMuted}
          />
        </View>

        {/* Quick Tools */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Tools & Insights</Text>
          <View style={styles.toolsGrid}>
            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => router.push('/(restaurant)/analytics')}
              activeOpacity={0.7}
            >
              <View style={[styles.toolIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="bar-chart" size={20} color="#2563EB" />
              </View>
              <Text style={styles.toolLabel}>Analytics</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => router.push('/(restaurant)/reviews')}
              activeOpacity={0.7}
            >
              <View style={[styles.toolIconBox, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="star" size={20} color="#D97706" />
              </View>
              <Text style={styles.toolLabel}>Reviews</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => router.push('/(restaurant)/coupons')}
              activeOpacity={0.7}
            >
              <View style={[styles.toolIconBox, { backgroundColor: BrandColors.backgroundMuted }]}>
                <Ionicons name="pricetag" size={20} color={BrandColors.primary} />
              </View>
              <Text style={styles.toolLabel}>Coupons</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolBtn}
              onPress={() => router.push('/(restaurant)/transactions')}
              activeOpacity={0.7}
            >
              <View style={[styles.toolIconBox, { backgroundColor: BrandColors.secondaryLight }]}>
                <Ionicons name="wallet" size={20} color={BrandColors.secondary} />
              </View>
              <Text style={styles.toolLabel}>Earnings</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Basic Information */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Basic Information</Text>

          <Text style={styles.label}>Restaurant Name *</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="e.g. Royal Taste"
            placeholderTextColor={BrandColors.textMuted}
          />

          <Text style={styles.label}>Phone Number</Text>
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 98765 43210"
            placeholderTextColor={BrandColors.textMuted}
            keyboardType="phone-pad"
          />

          <Text style={styles.label}>Email Address</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder="restaurant@example.com"
            placeholderTextColor={BrandColors.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <View style={styles.pureVegRow}>
            <Text style={styles.label}>Pure Vegetarian Restaurant</Text>
            <Switch
              value={isPureVeg}
              onValueChange={setIsPureVeg}
              trackColor={{ false: BrandColors.border, true: BrandColors.secondaryLight }}
              thumbColor={isPureVeg ? BrandColors.secondaryDark : BrandColors.textMuted}
            />
          </View>
        </View>

        {/* Location & Delivery */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Location & Service</Text>

          <Text style={styles.label}>Address Line</Text>
          <TextInput
            style={styles.input}
            value={addressLine}
            onChangeText={setAddressLine}
            placeholder="Main Road, Near Chowk"
            placeholderTextColor={BrandColors.textMuted}
          />

          <View style={styles.twoCol}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.label}>City</Text>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={setCity}
                placeholder="Sakoli"
                placeholderTextColor={BrandColors.textMuted}
              />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={styles.label}>Pincode</Text>
              <TextInput
                style={styles.input}
                value={pincode}
                onChangeText={setPincode}
                placeholder="441802"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="numeric"
              />
            </View>
          </View>

          <Text style={styles.label}>Cuisine Tags (comma separated)</Text>
          <TextInput
            style={styles.input}
            value={cuisineTags}
            onChangeText={setCuisineTags}
            placeholder="North Indian, Chinese, Fast Food"
            placeholderTextColor={BrandColors.textMuted}
          />

          <View style={styles.twoCol}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.label}>Prep Time (mins)</Text>
              <TextInput
                style={styles.input}
                value={prepTime}
                onChangeText={setPrepTime}
                placeholder="25"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={styles.label}>Service Radius (km)</Text>
              <TextInput
                style={styles.input}
                value={serviceRadius}
                onChangeText={setServiceRadius}
                placeholder="7"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="numeric"
              />
            </View>
          </View>
        </View>

        {/* Save Button */}
        <TouchableOpacity
          style={[styles.saveBtn, saving && styles.saveBtnDisabled]}
          onPress={handleSaveProfile}
          disabled={saving}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color={BrandColors.surface} />
          ) : (
            <Text style={styles.saveBtnText}>Save Profile Changes</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  logoutBtn: {
    padding: 8,
    borderRadius: 12,
    backgroundColor: BrandColors.dangerLight,
  },
  scroll: { padding: 16, paddingBottom: 60 },
  statusCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  statusDot: { width: 12, height: 12, borderRadius: 6, marginRight: 12 },
  statusTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  statusSub: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  cardTitle: { fontSize: 17, fontWeight: '800', color: BrandColors.text, marginBottom: 12 },
  toolsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  toolBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
  },
  toolIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  toolLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  label: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 6, marginTop: 10 },
  input: {
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: BrandColors.text,
  },
  twoCol: { flexDirection: 'row', alignItems: 'center' },
  pureVegRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: BrandColors.backgroundMuted,
  },
  saveBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 16,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 10,
    marginBottom: 20,
    shadowColor: BrandColors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveBtnDisabled: { opacity: 0.7 },
  saveBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '800' },
});
