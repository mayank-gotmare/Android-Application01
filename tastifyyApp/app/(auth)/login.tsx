import { useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet,
  ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, Image
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore, UserRole } from '../../store/authStore';
import * as ImagePicker from 'expo-image-picker';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { getGoogleSignin, signOutGoogleSafely } from '../../utils/googleAuth';
import { getHomeRouteForRole } from '../../components/RoleRouteGuard';

type AuthMode = 'login' | 'register' | 'google_phone';
type RegisterRole = 'customer' | 'restaurant_partner' | 'delivery_partner';

const PORTAL_CATEGORIES: { key: UserRole; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'customer', label: 'Customer', icon: 'fast-food-outline' },
  { key: 'restaurant_partner', label: 'Restaurant', icon: 'storefront-outline' },
  { key: 'delivery_partner', label: 'Delivery', icon: 'bicycle-outline' },
  { key: 'admin', label: 'Admin', icon: 'shield-checkmark-outline' },
];

const REGISTER_CATEGORIES = PORTAL_CATEGORIES.filter(
  (item): item is { key: RegisterRole; label: string; icon: keyof typeof Ionicons.glyphMap } =>
    item.key !== 'admin'
);

const PORTAL_CATEGORY_ROWS = [
  PORTAL_CATEGORIES.slice(0, 2),
  PORTAL_CATEGORIES.slice(2, 4),
];

interface GooglePendingProfile {
  credential: string;
  email?: string;
  name?: string;
  picture?: string;
}

export default function LoginScreen() {
  const [mode, setMode] = useState<AuthMode>('login');
  const [portalRole, setPortalRole] = useState<UserRole>('customer');
  const [registerRole, setRegisterRole] = useState<RegisterRole>('customer');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [profilePhoto, setProfilePhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [googlePending, setGooglePending] = useState<GooglePendingProfile | null>(null);
  const [googlePhone, setGooglePhone] = useState('');
  const [loading, setLoading] = useState(false);
  const { setAuth } = useAuthStore();

  const handleSelectPortalRole = (role: UserRole) => {
    setPortalRole(role);
    if (role !== 'admin') {
      setRegisterRole(role);
    } else if (mode === 'register') {
      setMode('login');
    }
  };

  const redirectForRole = (role: string, isNewRegistration = false) => {
    if (role === 'restaurant_partner' && isNewRegistration) {
      router.replace('/onboarding/restaurant');
      return;
    }
    if (role === 'delivery_partner' && isNewRegistration) {
      router.replace('/onboarding/delivery');
      return;
    }
    router.replace(getHomeRouteForRole(role) as any);
  };

  const handleSubmit = async () => {
    if (!email.trim() || !password.trim()) {
      toast.warning('Missing Fields', 'Please enter your email and password.');
      return;
    }
    if (mode === 'register' && (!name.trim() || !phone.trim())) {
      toast.warning('Missing Fields', 'Please enter your name and phone number.');
      return;
    }

    setLoading(true);
    try {
      let res;
      if (mode === 'register') {
        const formData = new FormData();
        formData.append('email', email.trim());
        formData.append('password', password);
        formData.append('name', name.trim());
        formData.append('phone', phone.trim());
        formData.append('role', registerRole);
        if (dob) formData.append('dob', dob);
        if (profilePhoto) {
          const fileExtension = profilePhoto.uri.split('.').pop();
          const mimeType = profilePhoto.type === 'image' || profilePhoto.mimeType ? profilePhoto.mimeType : `image/${fileExtension}`;

          formData.append('profile_photo', {
            uri: profilePhoto.uri,
            name: `profile.${fileExtension}`,
            type: mimeType || 'image/jpeg'
          } as any);
        }

        res = await api.post('/auth/register', formData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      } else {
        res = await api.post('/auth/login', {
          email: email.trim(),
          password,
          role: portalRole,
        });
      }

      const token = res.data.session?.access_token;
      if (!token || !res.data.user) throw new Error('Invalid server response');

      toast.success(mode === 'register' ? 'Account Created! 🎉' : 'Welcome Back! 👋', 'Redirecting to your workspace...');
      await setAuth(res.data.user, token);
      redirectForRole(res.data.user.role, mode === 'register');
    } catch (err: any) {
      const msg = err.response?.data?.error?.message
        || err.response?.data?.error
        || err.message
        || 'Authentication failed. Please check credentials.';
      popup.error('Authentication Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGuestBrowse = () => {
    // Customers can browse restaurants without logging in
    router.replace('/(customer)/home');
  };

  const pickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });

    if (!result.canceled && result.assets && result.assets.length > 0) {
      setProfilePhoto(result.assets[0]);
    }
  };

  const handleGoogleSignIn = async () => {
    if (portalRole === 'admin') {
      toast.info('Admin Login', 'Admin accounts sign in using Email and Password.');
      return;
    }

    const googleSignin = getGoogleSignin();
    if (!googleSignin) {
      popup.alert(
        'Google Sign-In in Expo Go',
        'Google Sign-In requires a custom native build (EAS Build). In Expo Go, please sign in with email/password or tap "Browse as Guest".',
        'info'
      );
      return;
    }

    setLoading(true);
    let idToken = '';
    let googleUserMeta: { email?: string; name?: string; photo?: string } = {};
    try {
      await googleSignin.hasPlayServices();
      // Clear prior cached Play Services account so Google account picker always opens cleanly
      await signOutGoogleSafely();
      const response = await googleSignin.signIn();
      idToken = response.data?.idToken || '';
      googleUserMeta = response.data?.user || {};

      if (!idToken) throw new Error('Google Sign-In failed to return an ID token');

      const res = await api.post('/auth/google', { credential: idToken, role: portalRole });
      const token = res.data.session?.access_token;
      if (!token || !res.data.user) throw new Error('Invalid server response');

      toast.success('Welcome Back! 👋', 'Signed in with Google');
      await setAuth(res.data.user, token);
      redirectForRole(res.data.user.role, false);
    } catch (err: any) {
      const errorCode = err.response?.data?.error?.code || err.response?.data?.code;
      const errMsg = String(err.response?.data?.error?.message || err.message || '');
      if (
        idToken &&
        (errorCode === 'GOOGLE_USER_NOT_REGISTERED' ||
          (err.response?.status === 404 && /not registered/i.test(errMsg)))
      ) {
        const payload = err.response?.data?.data || {};
        setRegisterRole(portalRole);
        setGooglePending({
          credential: idToken,
          email: payload.email || googleUserMeta.email || undefined,
          name: payload.name || googleUserMeta.name || undefined,
          picture: payload.picture || googleUserMeta.photo || undefined,
        });
        setGooglePhone('');
        setMode('google_phone');
        toast.info('One Last Step', 'Enter your mobile number to finish creating your account.');
        return;
      }

      if (errorCode === 'ROLE_MISMATCH') {
        await signOutGoogleSafely();
      }

      console.error(err);
      const msg = err.response?.data?.error?.message
        || err.response?.data?.error
        || err.message
        || 'Google Authentication failed. Please try again.';
      popup.error(errorCode === 'ROLE_MISMATCH' ? 'Wrong Account Category' : 'Google Sign-In Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGooglePhoneSubmit = async () => {
    if (!googlePending) return;
    const digits = googlePhone.replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      toast.warning('Invalid Mobile Number', 'Please enter a valid 10-digit mobile number.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.post('/auth/google', {
        credential: googlePending.credential,
        phone: `+91${digits}`,
        role: registerRole,
      });

      const token = res.data.session?.access_token;
      if (!token || !res.data.user) throw new Error('Invalid server response');

      toast.success('Account Created! 🎉', 'Signed in with Google');
      setGooglePending(null);
      setGooglePhone('');
      await setAuth(res.data.user, token);
      redirectForRole(res.data.user.role, true);
    } catch (err: any) {
      const msg = err.response?.data?.error?.message
        || err.response?.data?.error
        || err.message
        || 'Failed to complete Google signup. Please try again.';
      popup.error('Signup Error', msg);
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
          <View style={styles.logo}>
            <Image
              source={require('../../assets/images/splash-icon.png')}
              style={styles.logoImage}
              resizeMode="cover"
            />
          </View>
          <Text style={styles.tagline}>
            {mode === 'google_phone'
              ? `Welcome, ${googlePending?.name?.split(' ')[0] || 'there'}! Finish your profile`
              : mode === 'login'
              ? 'Welcome back! 👋'
              : 'Join thousands of food lovers'}
          </Text>
        </View>

        {mode === 'google_phone' ? (
          <View style={styles.form}>
            <TouchableOpacity
              style={styles.backRow}
              onPress={() => {
                setMode('login');
                setGooglePending(null);
                setGooglePhone('');
              }}
            >
              <Ionicons name="arrow-back" size={18} color={BrandColors.textSecondary} />
              <Text style={styles.backRowText}>Back to Sign In</Text>
            </TouchableOpacity>

            {googlePending && (
              <View style={styles.googleProfileCard}>
                {googlePending.picture ? (
                  <Image source={{ uri: googlePending.picture }} style={styles.googleAvatar} />
                ) : (
                  <View style={[styles.googleAvatar, styles.googleAvatarFallback]}>
                    <Text style={styles.googleAvatarLetter}>
                      {(googlePending.name || googlePending.email || 'U')[0].toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.googleProfileName} numberOfLines={1}>
                    {googlePending.name || 'Google Account'}
                  </Text>
                  <Text style={styles.googleProfileEmail} numberOfLines={1}>
                    {googlePending.email}
                  </Text>
                </View>
              </View>
            )}

            <Text style={styles.label}>Account Type</Text>
            <View style={styles.roleRow}>
              {REGISTER_CATEGORIES.map((opt) => {
                const active = registerRole === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.rolePill, active && styles.rolePillActive]}
                    onPress={() => setRegisterRole(opt.key)}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={15}
                      color={active ? BrandColors.primaryDark : BrandColors.textSecondary}
                    />
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[
                        styles.rolePillText,
                        active && styles.rolePillTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Mobile Number *</Text>
            <View style={styles.phoneInputRow}>
              <View style={styles.phonePrefixBox}>
                <Text style={styles.phonePrefixText}>+91</Text>
              </View>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="9876543210"
                placeholderTextColor={BrandColors.textMuted}
                value={googlePhone}
                onChangeText={(val) => setGooglePhone(val.replace(/\D/g, '').slice(0, 10))}
                keyboardType="phone-pad"
                maxLength={10}
              />
            </View>
            <Text style={styles.phoneHelperText}>
              Required for order updates and delivery OTP verification.
            </Text>

            <TouchableOpacity
              style={[styles.primaryBtn, loading && styles.primaryBtnDisabled]}
              onPress={handleGooglePhoneSubmit}
              disabled={loading}
            >
              {loading
                ? <ActivityIndicator color={BrandColors.surface} />
                : <Text style={styles.primaryBtnText}>Complete & Continue</Text>
              }
            </TouchableOpacity>
          </View>
        ) : (
          <>
        {/* Category / Portal Separation Selector */}
        <Text style={styles.portalCaption}>Select Account Category</Text>
        <View style={styles.categoryGrid}>
          {PORTAL_CATEGORY_ROWS.map((row, rowIndex) => (
            <View key={`portal-row-${rowIndex}`} style={styles.categoryRow}>
              {row.map((opt) => {
                const active = portalRole === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.categoryCard, active && styles.categoryCardActive]}
                    onPress={() => handleSelectPortalRole(opt.key)}
                    activeOpacity={0.85}
                  >
                    <View style={[styles.categoryIconBox, active && styles.categoryIconBoxActive]}>
                      <Ionicons
                        name={opt.icon}
                        size={16}
                        color={active ? BrandColors.surface : BrandColors.textSecondary}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[styles.categoryLabel, active && styles.categoryLabelActive]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        {/* Tab Switcher */}
        <View style={styles.tabs}>
          <TouchableOpacity
            style={[styles.tab, mode === 'login' && styles.tabActive]}
            onPress={() => setMode('login')}
          >
            <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Sign In</Text>
          </TouchableOpacity>
          {portalRole !== 'admin' && (
            <TouchableOpacity
              style={[styles.tab, mode === 'register' && styles.tabActive]}
              onPress={() => setMode('register')}
            >
              <Text style={[styles.tabText, mode === 'register' && styles.tabTextActive]}>Create Account</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Form */}
        <View style={styles.form}>
          {mode === 'register' && (
            <>

              <View style={styles.imagePickerContainer}>
                <TouchableOpacity style={styles.imagePicker} onPress={pickImage}>
                  {profilePhoto ? (
                    <Image source={{ uri: profilePhoto.uri }} style={styles.profileImage} />
                  ) : (
                    <Text style={styles.imagePickerText}>Add Photo</Text>
                  )}
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Full Name</Text>
              <TextInput
                style={styles.input}
                placeholder="John Doe"
                placeholderTextColor={BrandColors.textMuted}
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
              />
              <Text style={styles.label}>Phone Number</Text>
              <TextInput
                style={styles.input}
                placeholder="+91 98765 43210"
                placeholderTextColor={BrandColors.textMuted}
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
              />
              <Text style={styles.label}>Date of Birth</Text>
              <TextInput
                style={styles.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={BrandColors.textMuted}
                value={dob}
                onChangeText={setDob}
              />
            </>
          )}

          <Text style={styles.label}>Email Address</Text>
          <TextInput
            style={styles.input}
            placeholder="you@example.com"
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
              : <Text style={styles.primaryBtnText}>{mode === 'login' ? 'Sign In' : 'Create Account'}</Text>
            }
          </TouchableOpacity>

          {portalRole !== 'admin' && (
            <>
              {/* Divider */}
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Google Auth */}
              <TouchableOpacity
                style={styles.googleBtn}
                onPress={handleGoogleSignIn}
                disabled={loading}
              >
                <Text style={styles.googleBtnText}>
                  Continue with Google ({PORTAL_CATEGORIES.find((r) => r.key === portalRole)?.label || 'Customer'})
                </Text>
              </TouchableOpacity>

              {/* Guest Browse */}
              {portalRole === 'customer' && (
                <TouchableOpacity style={styles.ghostBtn} onPress={handleGuestBrowse}>
                  <Text style={styles.ghostBtnText}>Browse as Guest 🍕</Text>
                </TouchableOpacity>
              )}

              {/* Become a Partner link */}
              <TouchableOpacity style={styles.partnerLink} onPress={() => router.push('/(auth)/register-restaurant' as any)}>
                <Text style={styles.partnerLinkText}>
                  Want to list your restaurant?{' '}
                  <Text style={styles.partnerLinkHighlight}>Become a Partner →</Text>
                </Text>
              </TouchableOpacity>
            </>
          )}
        </View>
          </>
        )}

        {/* Footer */}
        <Text style={styles.footer}>
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </Text>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  scroll: { flexGrow: 1, padding: 24, paddingTop: 60 },
  header: { alignItems: 'center', marginBottom: 28 },
  logo: {
    width: 200, height: 72, borderRadius: 16,
    backgroundColor: BrandColors.background, overflow: 'hidden',
    shadowColor: BrandColors.primaryLight, shadowOpacity: 0.25,
    shadowRadius: 12, shadowOffset: { width: 0, height: 6 },
    elevation: 8, marginBottom: 12,
  },
  logoImage: { width: '100%', height: '100%' },
  tagline: { fontSize: 15, color: BrandColors.textMuted, fontWeight: '500' },

  tabs: {
    flexDirection: 'row', backgroundColor: BrandColors.border,
    borderRadius: 14, padding: 4, marginBottom: 28,
  },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  tabActive: { backgroundColor: BrandColors.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, elevation: 2 },
  tabText: { fontSize: 14, fontWeight: '600', color: BrandColors.textMuted },
  tabTextActive: { color: BrandColors.primary, fontWeight: '700' },

  form: { gap: 4 },
  label: { fontSize: 13, fontWeight: '600', color: BrandColors.text, marginBottom: 6, marginTop: 12 },
  input: {
    backgroundColor: BrandColors.surface, borderRadius: 12,
    paddingHorizontal: 16, paddingVertical: 14,
    fontSize: 15, color: BrandColors.text,
    borderWidth: 1.5, borderColor: BrandColors.border,
  },
  imagePickerContainer: {
    alignItems: 'center',
    marginVertical: 12,
  },
  imagePicker: {
    width: 90, height: 90,
    borderRadius: 45,
    backgroundColor: BrandColors.surface,
    borderWidth: 2, borderColor: BrandColors.border, borderStyle: 'dashed',
    alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden'
  },
  imagePickerText: {
    color: BrandColors.textMuted,
    fontSize: 12,
    fontWeight: '600'
  },
  profileImage: {
    width: '100%', height: '100%'
  },

  primaryBtn: {
    backgroundColor: BrandColors.primary, borderRadius: 14,
    paddingVertical: 16, alignItems: 'center', marginTop: 24,
    shadowColor: BrandColors.primary, shadowOpacity: 0.3,
    shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '700', letterSpacing: 0.3 },

  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: BrandColors.border },
  dividerText: { marginHorizontal: 16, color: BrandColors.textMuted, fontWeight: '600' },

  googleBtn: {
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  googleBtnText: {
    color: BrandColors.text,
    fontSize: 16,
    fontWeight: '800',
  },

  ghostBtn: { alignItems: 'center', paddingVertical: 16, marginBottom: 24 },
  ghostBtnText: { color: BrandColors.primary, fontSize: 16, fontWeight: '800' },

  partnerLink: { alignItems: 'center', paddingVertical: 16, borderTopWidth: 1, borderTopColor: BrandColors.border },
  partnerLinkText: { color: BrandColors.textSecondary, fontSize: 14, fontWeight: '600' },
  partnerLinkHighlight: { color: BrandColors.text, fontWeight: '800' },

  portalCaption: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 10,
  },
  categoryGrid: {
    gap: 10,
    marginBottom: 16,
  },
  categoryRow: {
    flexDirection: 'row',
    gap: 10,
  },
  categoryCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surface,
    overflow: 'hidden',
  },
  categoryCardActive: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.primaryLight,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.14,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  categoryIconBox: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  categoryIconBoxActive: {
    backgroundColor: BrandColors.primary,
  },
  categoryLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '700',
    color: BrandColors.text,
  },
  categoryLabelActive: {
    color: BrandColors.primaryDark,
    fontWeight: '800',
  },
  roleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  rolePill: {
    flexGrow: 1,
    flexBasis: '30%',
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  rolePillActive: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.primaryLight,
  },
  rolePillText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.textMuted,
  },
  rolePillTextActive: {
    color: BrandColors.primaryDark,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 16,
  },
  backRowText: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  googleProfileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: BrandColors.primaryLight,
    borderWidth: 1,
    borderColor: BrandColors.border,
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  googleAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  googleAvatarFallback: {
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleAvatarLetter: {
    color: BrandColors.surface,
    fontSize: 18,
    fontWeight: '800',
  },
  googleProfileName: {
    fontSize: 15,
    fontWeight: '700',
    color: BrandColors.text,
  },
  googleProfileEmail: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  phonePrefixBox: {
    backgroundColor: BrandColors.surface,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  phonePrefixText: {
    fontSize: 15,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  phoneHelperText: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 6,
  },

  footer: { textAlign: 'center', color: BrandColors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 'auto' }
});
