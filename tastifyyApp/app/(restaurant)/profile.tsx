import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Switch,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import api from '../../api/axios';
import { useAuthStore } from '../../store/authStore';
import { router } from 'expo-router';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import RestaurantBrandingCard from '../../components/restaurant/RestaurantBrandingCard';
import OperatingHoursModal, { OperatingHourItem } from '../../components/restaurant/OperatingHoursModal';
import PayoutSettlementCard from '../../components/restaurant/PayoutSettlementCard';
import RouteOnboardingModal from '../../components/restaurant/RouteOnboardingModal';
import LocationModal from '../../components/LocationModal';
import {
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';

export default function RestaurantProfileScreen() {
  const { logout } = useAuthStore();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locatingAction, setLocatingAction] = useState<'gps' | 'pincode' | null>(null);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [cuisineTags, setCuisineTags] = useState('');
  const [prepTime, setPrepTime] = useState('');
  const [serviceRadius, setServiceRadius] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [isPureVeg, setIsPureVeg] = useState(false);

  const [rawProfile, setRawProfile] = useState<any>(null);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [panNumber, setPanNumber] = useState('');
  const [bankBeneficiaryName, setBankBeneficiaryName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [operatingHours, setOperatingHours] = useState<any[]>([]);
  const [hoursModalVisible, setHoursModalVisible] = useState(false);
  const [routeModalVisible, setRouteModalVisible] = useState(false);

  const fetchProfile = async () => {
    try {
      const res = await api.get('/profile');
      if (res.data?.success) {
        const r = res.data.data;
        setRawProfile(r);
        setName(r.name || '');
        setPhone(r.phone || '');
        setEmail(r.email || '');
        setAddressLine(r.address_line || '');
        setCity(r.city || '');
        setStateName(r.state || '');
        setPincode(r.pincode || '');
        const parsedLat = Number(r.latitude);
        const parsedLng = Number(r.longitude);
        setCoords(
          Number.isFinite(parsedLat) && Number.isFinite(parsedLng) && (parsedLat !== 0 || parsedLng !== 0)
            ? { latitude: parsedLat, longitude: parsedLng }
            : null
        );
        setCuisineTags((r.cuisine_tags || []).join(', '));
        setPrepTime(r.avg_preparation_time_mins?.toString() || '');
        setServiceRadius(r.service_radius_km?.toString() || '');
        setIsOpen(r.is_open || false);
        setIsPureVeg(r.is_pure_veg || false);
        setLogoUrl(r.logo_url || null);
        setCoverUrl(r.cover_image_url || null);
        setPanNumber(r.pan_number ? '••••••••••' : '');
        setBankBeneficiaryName(r.bank_beneficiary_name || '');
        setBankAccountNumber('');
        setIfscCode('');
        setOperatingHours(Array.isArray(r.operating_hours) ? r.operating_hours : []);
      }
    } catch (err) {
      console.error('Failed to fetch restaurant profile', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchProfile();
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  const handleToggleAcceptingOrders = async (newVal: boolean) => {
    setIsOpen(newVal);
    try {
      await api.patch('/profile/accepting-orders', { is_open: newVal });
      toast.success(
        newVal ? 'Store Opened 🟢' : 'Store Closed 🔴',
        newVal ? 'Your kitchen is now receiving orders' : 'Orders temporarily paused'
      );
    } catch {
      setIsOpen(!newVal);
      popup.error('Update Failed', 'Failed to update store availability status.');
    }
  };

  const applySelectedAddress = (addr: DetectedAddress) => {
    setAddressLine(addr.displayName || '');
    if (addr.city) setCity(addr.city);
    if (addr.state) setStateName(addr.state);
    if (addr.pincode) setPincode(addr.pincode);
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
            : result.address.displayName
        );
      } else {
        popup.error('Location Error', result.error || 'Unable to detect GPS location.');
      }
    } finally {
      setLocatingAction(null);
    }
  };

  const handleQuickPincode = async () => {
    const cleanPin = pincode.replace(/\D/g, '').slice(0, 6);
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

  const handleSaveProfile = async () => {
    if (!name.trim()) {
      popup.alert('Required Field', 'Please enter your Restaurant Name before saving.');
      return;
    }

    setSaving(true);
    try {
      const tags = cuisineTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const cleanedPan = panNumber.trim().toUpperCase();
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        address_line: addressLine.trim(),
        city: city.trim(),
        state: stateName.trim() || undefined,
        pincode: pincode.trim(),
        ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        cuisine_tags: tags,
        avg_preparation_time_mins: prepTime ? parseInt(prepTime, 10) : undefined,
        service_radius_km: serviceRadius ? parseFloat(serviceRadius) : undefined,
        is_pure_veg: isPureVeg,
        pan_number: cleanedPan && !cleanedPan.includes('•') ? cleanedPan : undefined,
        bank_beneficiary_name: bankBeneficiaryName.trim() || undefined,
        bank_account_number: bankAccountNumber.trim() || undefined,
        ifsc_code: ifscCode.trim().toUpperCase() || undefined,
      };

      await api.put('/profile', payload);
      await fetchProfile();
      toast.success('Profile Saved! ✨', 'Your restaurant profile has been updated.');
    } catch (err: any) {
      popup.error('Save Failed', err.response?.data?.error?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = async () => {
    popup.confirm({
      title: 'Sign Out?',
      message: 'Are you sure you want to sign out of your Restaurant Partner account?',
      confirmText: 'Sign Out',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        await logout();
        toast.info('Signed Out', 'You have been signed out safely.');
        router.replace('/(auth)/login');
      },
    });
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={BrandColors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" backgroundColor={BrandColors.surface} />
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Restaurant Profile</Text>
          <Text style={styles.subtitle}>Store details, service area & partner tools</Text>
        </View>
        <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
          <Ionicons name="log-out-outline" size={20} color={BrandColors.danger} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <RestaurantBrandingCard
          name={name}
          logoUrl={logoUrl}
          coverUrl={coverUrl}
          onLogoChange={setLogoUrl}
          onCoverChange={setCoverUrl}
        />

        {/* Restaurant Hero + Open/Closed Status Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={styles.heroAvatar}>
              <Ionicons name="storefront" size={26} color={BrandColors.surface} />
            </View>
            <View style={styles.heroInfo}>
              <Text style={styles.heroName} numberOfLines={1}>
                {name.trim() || 'Partner Kitchen'}
              </Text>
              <View style={styles.heroMetaRow}>
                {(city.trim() || pincode.trim()) ? (
                  <View style={styles.heroBadge}>
                    <Ionicons name="location-outline" size={12} color={BrandColors.primaryDark} />
                    <Text style={styles.heroBadgeText}>
                      {[city.trim(), pincode.trim()].filter(Boolean).join(' • ')}
                    </Text>
                  </View>
                ) : null}
                {isPureVeg && (
                  <View style={[styles.heroBadge, { backgroundColor: BrandColors.secondaryLight }]}>
                    <View style={[styles.vegDot, { backgroundColor: BrandColors.secondary }]} />
                    <Text style={[styles.heroBadgeText, { color: BrandColors.secondaryDark }]}>
                      Pure Veg
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          <View
            style={[
              styles.statusStrip,
              {
                backgroundColor: isOpen ? BrandColors.secondaryLight : BrandColors.dangerLight,
                borderColor: isOpen ? '#A7F3D0' : '#FECACA',
              },
            ]}
          >
            <View style={styles.statusLeft}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isOpen ? BrandColors.secondary : BrandColors.danger },
                ]}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={[
                    styles.statusTitle,
                    { color: isOpen ? BrandColors.secondaryDark : BrandColors.danger },
                  ]}
                >
                  {isOpen ? 'Store is Live & Open' : 'Store is Currently Closed'}
                </Text>
                <Text style={styles.statusSub}>
                  {isOpen ? 'Customers nearby can place orders' : 'Toggle switch to accept orders'}
                </Text>
              </View>
            </View>
            <Switch
              value={isOpen}
              onValueChange={handleToggleAcceptingOrders}
              trackColor={{ false: '#FCA5A5', true: '#86EFAC' }}
              thumbColor={isOpen ? BrandColors.secondaryDark : BrandColors.danger}
            />
          </View>
        </View>

        {/* Quick Tools 2x2 Grid */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.sectionIconBadge}>
              <Ionicons name="apps-outline" size={16} color={BrandColors.primary} />
            </View>
            <Text style={styles.cardTitle}>Partner Tools & Insights</Text>
          </View>
          <View style={styles.toolsGrid}>
            <TouchableOpacity
              style={styles.toolTile}
              onPress={() => router.push('/(restaurant)/analytics')}
              activeOpacity={0.75}
            >
              <View style={[styles.toolIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Ionicons name="bar-chart" size={20} color="#2563EB" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolLabel}>Analytics</Text>
                <Text style={styles.toolSub}>Sales & trends</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={BrandColors.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolTile}
              onPress={() => router.push('/(restaurant)/reviews')}
              activeOpacity={0.75}
            >
              <View style={[styles.toolIconBox, { backgroundColor: '#FEF3C7' }]}>
                <Ionicons name="star" size={20} color="#D97706" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolLabel}>Reviews</Text>
                <Text style={styles.toolSub}>Customer ratings</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={BrandColors.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolTile}
              onPress={() => router.push('/(restaurant)/coupons')}
              activeOpacity={0.75}
            >
              <View style={[styles.toolIconBox, { backgroundColor: BrandColors.backgroundMuted }]}>
                <Ionicons name="pricetag" size={20} color={BrandColors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolLabel}>Coupons</Text>
                <Text style={styles.toolSub}>Offers & codes</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={BrandColors.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.toolTile}
              onPress={() => router.push('/(restaurant)/transactions')}
              activeOpacity={0.75}
            >
              <View style={[styles.toolIconBox, { backgroundColor: BrandColors.secondaryLight }]}>
                <Ionicons name="wallet" size={20} color={BrandColors.secondary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.toolLabel}>Earnings</Text>
                <Text style={styles.toolSub}>Payout ledger</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={BrandColors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Basic Information */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.sectionIconBadge}>
              <Ionicons name="information-circle-outline" size={16} color={BrandColors.primary} />
            </View>
            <Text style={styles.cardTitle}>Basic Information</Text>
          </View>

          <Text style={styles.label}>Restaurant Name *</Text>
          <TextInput
            style={styles.input}
            value={name}
            onChangeText={setName}
            placeholder="e.g. Royal Taste"
            placeholderTextColor={BrandColors.textMuted}
          />

          <View style={styles.twoCol}>
            <View style={styles.colHalf}>
              <Text style={styles.label}>Phone Number</Text>
              <TextInput
                style={styles.input}
                value={phone}
                onChangeText={setPhone}
                placeholder="+91 98765 43210"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="phone-pad"
              />
            </View>
            <View style={styles.colHalf}>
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
          </View>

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
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={styles.vegToggleTitle}>Pure Vegetarian Kitchen</Text>
              <Text style={styles.vegToggleSub}>Shows a green Pure Veg badge on discovery cards</Text>
            </View>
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
          <View style={styles.cardHeaderRow}>
            <View style={styles.sectionIconBadge}>
              <Ionicons name="location-outline" size={16} color={BrandColors.primary} />
            </View>
            <Text style={styles.cardTitle}>Location & Delivery Service</Text>
          </View>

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
                GPS Pinned ({coords.latitude.toFixed(4)}, {coords.longitude.toFixed(4)}) — ready for nearby discovery
              </Text>
            </View>
          )}

          <Text style={styles.label}>Street / Area Address</Text>
          <TextInput
            style={styles.input}
            value={addressLine}
            onChangeText={setAddressLine}
            placeholder="Main Road, Near Chowk"
            placeholderTextColor={BrandColors.textMuted}
          />

          <View style={styles.twoCol}>
            <View style={styles.colHalf}>
              <Text style={styles.label}>City</Text>
              <TextInput
                style={styles.input}
                value={city}
                onChangeText={setCity}
                placeholder="Sakoli"
                placeholderTextColor={BrandColors.textMuted}
              />
            </View>
            <View style={styles.colHalf}>
              <Text style={styles.label}>State</Text>
              <TextInput
                style={styles.input}
                value={stateName}
                onChangeText={setStateName}
                placeholder="Maharashtra"
                placeholderTextColor={BrandColors.textMuted}
              />
            </View>
          </View>

          <Text style={styles.label}>Pincode</Text>
          <View style={styles.pincodeApplyRow}>
            <TextInput
              style={[styles.input, styles.pincodeInputFlex]}
              value={pincode}
              onChangeText={(t) => setPincode(t.replace(/\D/g, '').slice(0, 6))}
              placeholder="441802"
              placeholderTextColor={BrandColors.textMuted}
              keyboardType="numeric"
              maxLength={6}
            />
            <TouchableOpacity
              style={[styles.applyPinBtn, locatingAction !== null && { opacity: 0.65 }]}
              onPress={handleQuickPincode}
              disabled={locatingAction !== null}
            >
              {locatingAction === 'pincode' ? (
                <ActivityIndicator size="small" color={BrandColors.surface} />
              ) : (
                <Text style={styles.applyPinBtnText}>Apply Pincode</Text>
              )}
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Service Radius (km)</Text>
          <TextInput
            style={styles.input}
            value={serviceRadius}
            onChangeText={setServiceRadius}
            placeholder="7"
            placeholderTextColor={BrandColors.textMuted}
            keyboardType="numeric"
          />

          <Text style={styles.label}>Cuisine Tags (comma separated)</Text>
          <TextInput
            style={styles.input}
            value={cuisineTags}
            onChangeText={setCuisineTags}
            placeholder="North Indian, Chinese, Fast Food"
            placeholderTextColor={BrandColors.textMuted}
          />
        </View>

        {/* Operating Hours Card */}
        <TouchableOpacity
          style={styles.hoursBanner}
          onPress={() => setHoursModalVisible(true)}
          activeOpacity={0.8}
        >
          <View style={styles.sectionIconBadge}>
            <Ionicons name="time-outline" size={18} color={BrandColors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.hoursBannerTitle}>Operating Hours Schedule</Text>
            <Text style={styles.hoursBannerSub}>
              {operatingHours.length > 0
                ? `${operatingHours.filter((h: any) => !h.is_closed).length} open days configured`
                : 'Configure daily opening and closing timings'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={BrandColors.primary} />
        </TouchableOpacity>

        {/* Payout & Route Settlement */}
        <PayoutSettlementCard
          routeStatus={rawProfile?.route_account_status}
          razorpayAccountId={rawProfile?.razorpay_account_id}
          panNumber={panNumber}
          onChangePan={setPanNumber}
          beneficiaryName={bankBeneficiaryName}
          onChangeBeneficiary={setBankBeneficiaryName}
          bankAccountNumber={bankAccountNumber}
          onChangeBankAccount={setBankAccountNumber}
          maskedBankAccount={rawProfile?.bank_account_number}
          ifscCode={ifscCode}
          onChangeIfsc={setIfscCode}
          maskedIfsc={rawProfile?.ifsc_code}
          onOpenRouteSetup={() => setRouteModalVisible(true)}
        />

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
            <>
              <Ionicons name="checkmark-circle" size={20} color={BrandColors.surface} />
              <Text style={styles.saveBtnText}>Save Profile Changes</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>

      <OperatingHoursModal
        visible={hoursModalVisible}
        initialHours={operatingHours}
        onClose={() => setHoursModalVisible(false)}
        onSaved={(updated: OperatingHourItem[]) => setOperatingHours(updated)}
      />

      <RouteOnboardingModal
        visible={routeModalVisible}
        profile={rawProfile}
        onClose={() => setRouteModalVisible(false)}
        onUpdated={fetchProfile}
      />

      <LocationModal
        isOpen={locationModalVisible}
        onClose={() => setLocationModalVisible(false)}
        title="Set Restaurant Location"
        subtitle="Use GPS or enter your 6-digit pincode"
        currentAddress={addressLine || city}
        currentPincode={pincode}
        onSelectLocation={applySelectedAddress}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  hoursBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.surface,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 12,
    marginBottom: 16,
  },
  hoursBannerTitle: { fontSize: 15, fontWeight: '800', color: BrandColors.text },
  hoursBannerSub: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    backgroundColor: BrandColors.surface,
    paddingHorizontal: 20,
    paddingTop: 56,
    paddingBottom: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.border,
  },
  title: { fontSize: 22, fontWeight: '900', color: BrandColors.text },
  subtitle: { fontSize: 12, color: BrandColors.textMuted, fontWeight: '600', marginTop: 2 },
  logoutBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: BrandColors.dangerLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: 16, paddingBottom: 92 },

  heroCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 14,
  },
  heroAvatar: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 3,
  },
  heroInfo: { flex: 1 },
  heroName: { fontSize: 18, fontWeight: '900', color: BrandColors.text },
  heroMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    gap: 4,
  },
  heroBadgeText: { fontSize: 11, fontWeight: '700', color: BrandColors.primaryDark },
  vegDot: { width: 6, height: 6, borderRadius: 3 },

  statusStrip: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 10 },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
  statusTitle: { fontSize: 14, fontWeight: '800' },
  statusSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 1 },

  card: {
    backgroundColor: BrandColors.surface,
    borderRadius: 20,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  sectionIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  toolsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 6,
  },
  toolTile: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    padding: 10,
    gap: 10,
  },
  toolIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: { fontSize: 13, fontWeight: '800', color: BrandColors.text },
  toolSub: { fontSize: 10, color: BrandColors.textMuted, fontWeight: '600', marginTop: 1 },

  label: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: BrandColors.text,
  },
  twoCol: { flexDirection: 'row', gap: 12 },
  colHalf: { flex: 1 },
  locationToolbar: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
    marginBottom: 8,
  },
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
  locationActionText: {
    fontSize: 12,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },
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
  locationPickerText: {
    fontSize: 12,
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
    marginBottom: 4,
  },
  coordsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#047857',
    flex: 1,
  },
  pincodeApplyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pincodeInputFlex: {
    flex: 1,
  },
  applyPinBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyPinBtnText: {
    color: BrandColors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
  pureVegRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    padding: 12,
    borderRadius: 14,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  vegToggleTitle: { fontSize: 13, fontWeight: '800', color: BrandColors.text },
  vegToggleSub: { fontSize: 11, color: BrandColors.textMuted, marginTop: 2 },
  saveBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 16,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
    marginBottom: 12,
    shadowColor: BrandColors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  saveBtnDisabled: { opacity: 0.7 },
  saveBtnText: { color: BrandColors.surface, fontSize: 15, fontWeight: '800' },
});
