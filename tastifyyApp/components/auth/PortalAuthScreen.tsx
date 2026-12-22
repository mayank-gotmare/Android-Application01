import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  Modal,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import api from '../../api/axios';
import { useAuthStore, UserRole } from '../../store/authStore';
import * as ImagePicker from 'expo-image-picker';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { getGoogleSignin, signOutGoogleSafely } from '../../utils/googleAuth';
import { getHomeRouteForRole } from '../RoleRouteGuard';

type AuthMode = 'login' | 'register' | 'google_phone';

interface PortalAuthScreenProps {
  portalRole: UserRole;
}

interface GooglePendingProfile {
  credential: string;
  email?: string;
  name?: string;
  picture?: string;
}

interface PortalMeta {
  badge?: string;
  loginTagline: string;
  registerTagline: string;
  allowRegister: boolean;
  allowGoogle: boolean;
  allowGuest: boolean;
  accentColor: string;
  emailPlaceholder: string;
  deepLink: string;
}

const PORTAL_META: Record<UserRole, PortalMeta> = {
  customer: {
    loginTagline: 'Welcome back! 👋',
    registerTagline: 'Join thousands of food lovers',
    allowRegister: true,
    allowGoogle: true,
    allowGuest: true,
    accentColor: BrandColors.primary,
    emailPlaceholder: 'you@example.com',
    deepLink: 'tastifyyapp://login',
  },
  restaurant_partner: {
    badge: 'RESTAURANT PARTNER PORTAL',
    loginTagline: 'Sign in to manage your restaurant',
    registerTagline: 'Create your partner store account',
    allowRegister: true,
    allowGoogle: true,
    allowGuest: false,
    accentColor: BrandColors.primaryDark,
    emailPlaceholder: 'partner@restaurant.com',
    deepLink: 'tastifyyapp://restaurant-login',
  },
  delivery_partner: {
    badge: 'DELIVERY PARTNER PORTAL',
    loginTagline: 'Sign in to start delivering',
    registerTagline: 'Join the Tastifyy delivery fleet',
    allowRegister: true,
    allowGoogle: true,
    allowGuest: false,
    accentColor: BrandColors.secondary,
    emailPlaceholder: 'rider@example.com',
    deepLink: 'tastifyyapp://delivery-login',
  },
  admin: {
    badge: 'RESTRICTED ADMIN CONSOLE',
    loginTagline: 'Authorized administrator access only',
    registerTagline: 'Authorized administrator access only',
    allowRegister: false,
    allowGoogle: false,
    allowGuest: false,
    accentColor: BrandColors.text,
    emailPlaceholder: 'admin@tastifyy.in',
    deepLink: 'tastifyyapp://admin-login',
  },
};

const HIDDEN_PORTALS: {
  role: Exclude<UserRole, 'customer'>;
  title: string;
  subtitle: string;
  route: string;
  deepLink: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: string;
}[] = [
  {
    role: 'restaurant_partner',
    title: 'Restaurant Partner',
    subtitle: 'Manage orders, menus & store timings',
    route: '/(auth)/restaurant-login',
    deepLink: 'tastifyyapp://restaurant-login',
    icon: 'storefront-outline',
    tint: BrandColors.primary,
  },
  {
    role: 'delivery_partner',
    title: 'Delivery Partner',
    subtitle: 'Accept deliveries & track earnings',
    route: '/(auth)/delivery-login',
    deepLink: 'tastifyyapp://delivery-login',
    icon: 'bicycle-outline',
    tint: BrandColors.secondary,
  },
  {
    role: 'admin',
    title: 'Admin Console',
    subtitle: 'Platform operations & approvals',
    route: '/(auth)/admin-login',
    deepLink: 'tastifyyapp://admin-login',
    icon: 'shield-checkmark-outline',
    tint: BrandColors.text,
  },
];

/**
 * Shared authentication view parameterized by portalRole.
 * Keeps Customer login simple while isolating Restaurant, Delivery, and Admin
 * sign-in onto dedicated routes with a hidden in-app logo long-press gateway.
 */
export default function PortalAuthScreen({ portalRole }: PortalAuthScreenProps) {
  const meta = PORTAL_META[portalRole];
  const isCustomer = portalRole === 'customer';
  const [mode, setMode] = useState<AuthMode>('login');
  const [portalModalVisible, setPortalModalVisible] = useState(false);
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

  const effectiveMode: AuthMode =
    mode === 'register' && !meta.allowRegister ? 'login' : mode;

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

  const handleOpenHiddenGateway = () => {
    if (!isCustomer) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setPortalModalVisible(true);
  };

  const handleNavigatePortal = (route: string) => {
    setPortalModalVisible(false);
    router.push(route as any);
  };

  const handleSubmit = async () => {
    if (!email.trim() || !password.trim()) {
      toast.warning('Missing Fields', 'Please enter your email and password.');
      return;
    }
    if (effectiveMode === 'register' && (!name.trim() || !phone.trim())) {
      toast.warning('Missing Fields', 'Please enter your name and phone number.');
      return;
    }

    setLoading(true);
    try {
      let res;
      if (effectiveMode === 'register' && meta.allowRegister) {
        const formData = new FormData();
        formData.append('email', email.trim());
        formData.append('password', password);
        formData.append('name', name.trim());
        formData.append('phone', phone.trim());
        formData.append('role', portalRole);
        if (dob) formData.append('dob', dob);
        if (profilePhoto) {
          const fileExtension = profilePhoto.uri.split('.').pop();
          const mimeType =
            profilePhoto.type === 'image' || profilePhoto.mimeType
              ? profilePhoto.mimeType
              : `image/${fileExtension}`;

          formData.append('profile_photo', {
            uri: profilePhoto.uri,
            name: `profile.${fileExtension}`,
            type: mimeType || 'image/jpeg',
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

      toast.success(
        effectiveMode === 'register' ? 'Account Created! 🎉' : 'Welcome Back! 👋',
        'Redirecting to your workspace...'
      );
      await setAuth(res.data.user, token, res.data.session?.refresh_token);
      redirectForRole(res.data.user.role, effectiveMode === 'register');
    } catch (err: any) {
      const msg =
        err.response?.data?.error?.message ||
        err.response?.data?.error ||
        err.message ||
        'Authentication failed. Please check credentials.';
      popup.error('Authentication Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleGuestBrowse = () => {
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
    if (!meta.allowGoogle) {
      toast.info('Restricted Access', 'Use authorized credentials to sign in.');
      return;
    }

    const googleSignin = getGoogleSignin();
    if (!googleSignin) {
      popup.alert(
        'Google Sign-In in Expo Go',
        'Google Sign-In requires a custom native build (EAS Build). In Expo Go, please sign in with email and password.',
        'info'
      );
      return;
    }

    setLoading(true);
    let idToken = '';
    let googleUserMeta: { email?: string; name?: string; photo?: string } = {};
    try {
      await googleSignin.hasPlayServices();
      await signOutGoogleSafely();
      const response = await googleSignin.signIn();
      idToken = response.data?.idToken || '';
      googleUserMeta = response.data?.user || {};

      if (!idToken) throw new Error('Google Sign-In failed to return an ID token');

      const res = await api.post('/auth/google', { credential: idToken, role: portalRole });
      const token = res.data.session?.access_token;
      if (!token || !res.data.user) throw new Error('Invalid server response');

      toast.success('Welcome Back! 👋', 'Signed in with Google');
      await setAuth(res.data.user, token, res.data.session?.refresh_token);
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

      const msg =
        err.response?.data?.error?.message ||
        err.response?.data?.error ||
        err.message ||
        'Google Authentication failed. Please try again.';
      popup.error(
        errorCode === 'ROLE_MISMATCH' ? 'Wrong Account Category' : 'Google Sign-In Error',
        msg
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGooglePhoneSubmit = async () => {
    if (!googlePending || portalRole === 'admin') return;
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
        role: portalRole,
      });

      const token = res.data.session?.access_token;
      if (!token || !res.data.user) throw new Error('Invalid server response');

      toast.success('Account Created! 🎉', 'Signed in with Google');
      setGooglePending(null);
      setGooglePhone('');
      await setAuth(res.data.user, token, res.data.session?.refresh_token);
      redirectForRole(res.data.user.role, true);
    } catch (err: any) {
      const msg =
        err.response?.data?.error?.message ||
        err.response?.data?.error ||
        err.message ||
        'Failed to complete Google signup. Please try again.';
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
        {!isCustomer && (
          <TouchableOpacity
            style={styles.portalBackLink}
            onPress={() => router.replace('/(auth)/login')}
          >
            <Ionicons name="arrow-back" size={16} color={BrandColors.textSecondary} />
            <Text style={styles.portalBackLinkText}>Customer Login</Text>
          </TouchableOpacity>
        )}

        {/* Header / Brand (Long-press opens hidden Authorized Portal Access on Customer login) */}
        <View style={styles.header}>
          <Pressable
            onLongPress={handleOpenHiddenGateway}
            delayLongPress={750}
            style={styles.logo}
          >
            <Image
              source={require('../../assets/images/splash-icon.png')}
              style={styles.logoImage}
              resizeMode="cover"
            />
          </Pressable>

          {meta.badge ? (
            <View style={[styles.portalBadge, { borderColor: meta.accentColor }]}>
              <Text style={[styles.portalBadgeText, { color: meta.accentColor }]}>
                {meta.badge}
              </Text>
            </View>
          ) : null}

          <Text style={styles.tagline}>
            {effectiveMode === 'google_phone'
              ? `Welcome, ${googlePending?.name?.split(' ')[0] || 'there'}! Finish your profile`
              : effectiveMode === 'login'
              ? meta.loginTagline
              : meta.registerTagline}
          </Text>
        </View>

        {effectiveMode === 'google_phone' ? (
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
              {loading ? (
                <ActivityIndicator color={BrandColors.surface} />
              ) : (
                <Text style={styles.primaryBtnText}>Complete & Continue</Text>
              )}
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {meta.allowRegister && (
              <View style={styles.tabs}>
                <TouchableOpacity
                  style={[styles.tab, effectiveMode === 'login' && styles.tabActive]}
                  onPress={() => setMode('login')}
                >
                  <Text style={[styles.tabText, effectiveMode === 'login' && styles.tabTextActive]}>
                    Sign In
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tab, effectiveMode === 'register' && styles.tabActive]}
                  onPress={() => setMode('register')}
                >
                  <Text
                    style={[styles.tabText, effectiveMode === 'register' && styles.tabTextActive]}
                  >
                    Create Account
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.form}>
              {effectiveMode === 'register' && (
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
                  {isCustomer && (
                    <>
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
                </>
              )}

              <Text style={styles.label}>Email Address</Text>
              <TextInput
                style={styles.input}
                placeholder={meta.emailPlaceholder}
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
                {loading ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {effectiveMode === 'login' ? 'Sign In' : 'Create Account'}
                  </Text>
                )}
              </TouchableOpacity>

              {meta.allowGoogle && (
                <>
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or</Text>
                    <View style={styles.dividerLine} />
                  </View>

                  <TouchableOpacity
                    style={styles.googleBtn}
                    onPress={handleGoogleSignIn}
                    disabled={loading}
                  >
                    <Text style={styles.googleBtnText}>Continue with Google</Text>
                  </TouchableOpacity>
                </>
              )}

              {meta.allowGuest && (
                <TouchableOpacity style={styles.ghostBtn} onPress={handleGuestBrowse}>
                  <Text style={styles.ghostBtnText}>Browse as Guest 🍕</Text>
                </TouchableOpacity>
              )}

              {isCustomer && (
                <TouchableOpacity
                  style={styles.partnerLink}
                  onPress={() => router.push('/(auth)/register-restaurant' as any)}
                >
                  <Text style={styles.partnerLinkText}>
                    Want to list your restaurant?{' '}
                    <Text style={styles.partnerLinkHighlight}>Become a Partner →</Text>
                  </Text>
                </TouchableOpacity>
              )}

              {portalRole === 'restaurant_partner' && (
                <TouchableOpacity
                  style={styles.partnerLink}
                  onPress={() => router.push('/(auth)/register-restaurant' as any)}
                >
                  <Text style={styles.partnerLinkText}>
                    New restaurant setup?{' '}
                    <Text style={styles.partnerLinkHighlight}>Quick Store Registration →</Text>
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}

        <Text style={styles.footer}>
          By continuing, you agree to our Terms of Service and Privacy Policy.
        </Text>
      </ScrollView>

      {/* Hidden In-App Authorized Portal Access Modal (triggered only via logo long-press) */}
      <Modal
        visible={portalModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPortalModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.modalShieldBadge}>
                <Ionicons name="lock-closed-outline" size={18} color={BrandColors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Authorized Portal Access</Text>
                <Text style={styles.modalSubtitle}>
                  Select a dedicated partner or operations login
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setPortalModalVisible(false)}
                style={styles.modalCloseBtn}
              >
                <Ionicons name="close" size={20} color={BrandColors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalList}>
              {HIDDEN_PORTALS.map((portal) => (
                <TouchableOpacity
                  key={portal.role}
                  style={styles.portalOptionCard}
                  onPress={() => handleNavigatePortal(portal.route)}
                  activeOpacity={0.85}
                >
                  <View style={[styles.portalOptionIcon, { borderColor: portal.tint }]}>
                    <Ionicons name={portal.icon} size={20} color={portal.tint} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.portalOptionTitle}>{portal.title}</Text>
                    <Text style={styles.portalOptionSubtitle}>{portal.subtitle}</Text>
                    <Text style={styles.portalOptionLink}>{portal.deepLink}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={BrandColors.textMuted} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  scroll: { flexGrow: 1, padding: 24, paddingTop: 56 },
  portalBackLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: 8,
    paddingVertical: 4,
  },
  portalBackLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  header: { alignItems: 'center', marginBottom: 28 },
  logo: {
    width: 200,
    height: 72,
    borderRadius: 16,
    backgroundColor: BrandColors.background,
    overflow: 'hidden',
    shadowColor: BrandColors.primaryLight,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
    marginBottom: 12,
  },
  logoImage: { width: '100%', height: '100%' },
  portalBadge: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    backgroundColor: BrandColors.surface,
    marginBottom: 8,
  },
  portalBadgeText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  tagline: { fontSize: 15, color: BrandColors.textMuted, fontWeight: '500', textAlign: 'center' },

  tabs: {
    flexDirection: 'row',
    backgroundColor: BrandColors.border,
    borderRadius: 14,
    padding: 4,
    marginBottom: 24,
  },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 11, alignItems: 'center' },
  tabActive: {
    backgroundColor: BrandColors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  tabText: { fontSize: 14, fontWeight: '600', color: BrandColors.textMuted },
  tabTextActive: { color: BrandColors.primary, fontWeight: '700' },

  form: { gap: 4 },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: BrandColors.text,
    marginBottom: 6,
    marginTop: 12,
  },
  input: {
    backgroundColor: BrandColors.surface,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: BrandColors.text,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
  },
  imagePickerContainer: { alignItems: 'center', marginVertical: 12 },
  imagePicker: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: BrandColors.surface,
    borderWidth: 2,
    borderColor: BrandColors.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  imagePickerText: { color: BrandColors.textMuted, fontSize: 12, fontWeight: '600' },
  profileImage: { width: '100%', height: '100%' },

  primaryBtn: {
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 24,
    shadowColor: BrandColors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: {
    color: BrandColors.surface,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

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
  googleBtnText: { color: BrandColors.text, fontSize: 16, fontWeight: '800' },

  ghostBtn: { alignItems: 'center', paddingVertical: 14, marginBottom: 16 },
  ghostBtnText: { color: BrandColors.primary, fontSize: 16, fontWeight: '800' },

  partnerLink: {
    alignItems: 'center',
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: BrandColors.border,
    marginTop: 8,
  },
  partnerLinkText: { color: BrandColors.textSecondary, fontSize: 14, fontWeight: '600' },
  partnerLinkHighlight: { color: BrandColors.text, fontWeight: '800' },

  backRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 16 },
  backRowText: { fontSize: 14, fontWeight: '700', color: BrandColors.textSecondary },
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
  googleAvatar: { width: 44, height: 44, borderRadius: 22 },
  googleAvatarFallback: {
    backgroundColor: BrandColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleAvatarLetter: { color: BrandColors.surface, fontSize: 18, fontWeight: '800' },
  googleProfileName: { fontSize: 15, fontWeight: '700', color: BrandColors.text },
  googleProfileEmail: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  phoneInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  phonePrefixBox: {
    backgroundColor: BrandColors.surface,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: BrandColors.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  phonePrefixText: { fontSize: 15, fontWeight: '700', color: BrandColors.textSecondary },
  phoneHelperText: { fontSize: 12, color: BrandColors.textMuted, marginTop: 6 },

  footer: {
    textAlign: 'center',
    color: BrandColors.textMuted,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 'auto',
    paddingTop: 16,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(23, 23, 23, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: BrandColors.surface,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  modalShieldBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: BrandColors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: BrandColors.text },
  modalSubtitle: { fontSize: 12, color: BrandColors.textMuted, marginTop: 2 },
  modalCloseBtn: { padding: 4 },
  modalList: { gap: 10 },
  portalOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: BrandColors.backgroundMuted,
  },
  portalOptionIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  portalOptionTitle: { fontSize: 14, fontWeight: '800', color: BrandColors.text },
  portalOptionSubtitle: { fontSize: 12, color: BrandColors.textSecondary, marginTop: 1 },
  portalOptionLink: { fontSize: 11, color: BrandColors.textMuted, marginTop: 3 },
});
