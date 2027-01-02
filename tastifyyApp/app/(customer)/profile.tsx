import React, { useEffect, useState, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Modal, TextInput, ActivityIndicator, StatusBar, ImageBackground, Image, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { useAuthStore } from '../../store/authStore';
import { router } from 'expo-router';
import api, { uploadMultipartWithXhr } from '../../api/axios';
import { resolveImageFilePart } from '../../utils/mediaUpload';
import { Ionicons } from '@expo/vector-icons';
import { BrandColors } from '../../constants/theme';
import { popup, toast } from '../../store/popupStore';
import { ToastBanner } from '../../components/ui/PopUpMessage';
import {
  useLocationStore,
  SAKOLI_COORDS,
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../../store/locationStore';
import LocationModal from '../../components/LocationModal';

export default function ProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, updateUser, logout } = useAuthStore();
  const [addresses, setAddresses] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const {
    shortName: locShortName,
    fullAddress: locFullAddress,
    city: locCity,
    stateName: locState,
    pincode: locPincode,
    coords: locCoords,
    selectedZone: locZone,
    setDetectedAddress,
  } = useLocationStore();

  // Address Modal State
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [deliveryPickerVisible, setDeliveryPickerVisible] = useState(false);
  const [addressFormPickerVisible, setAddressFormPickerVisible] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);
  const [applyingPin, setApplyingPin] = useState(false);
  const [newAddress, setNewAddress] = useState({
    label: 'Home',
    address_line: '',
    city: '',
    state: '',
    pincode: '',
    latitude: 0,
    longitude: 0,
  });
  const [submitting, setSubmitting] = useState(false);

  // Edit Profile Modal State
  const [isEditProfileVisible, setIsEditProfileVisible] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', phone: '', email: '', dob: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const hasLoadedRef = useRef(false);

  const userId = user?.id;
  const userRole = user?.role;

  useEffect(() => {
    if (userId && userRole === 'customer') {
      if (!hasLoadedRef.current) {
        hasLoadedRef.current = true;
        fetchAddresses();
        fetchProfileData();
      }
    } else {
      hasLoadedRef.current = false;
      setAddresses([]);
      setLoading(false);
    }
  }, [userId, userRole]);

  const fetchProfileData = async () => {
    if (!user || user.role !== 'customer') return;
    try {
      const res = await api.get('/customer/profile');
      if (res.data?.data) {
        const d = res.data.data;
        if (
          (d.name && d.name !== user.name) ||
          (d.email && d.email !== user.email) ||
          (d.phone && d.phone !== user.phone) ||
          (d.profile_photo_url && d.profile_photo_url !== user.profile_photo_url)
        ) {
          updateUser({
            name: d.name || user.name,
            email: d.email || user.email,
            phone: d.phone || user.phone,
            profile_photo_url: d.profile_photo_url || user.profile_photo_url,
          });
        }
        setEditForm({
          name: d.name || user.name || '',
          phone: d.phone || user.phone || '',
          email: d.email || user.email || '',
          dob: d.dob ? new Date(d.dob).toISOString().split('T')[0] : '',
        });
      }
    } catch (_) {}
  };

  const fetchAddresses = async () => {
    if (!user || user.role !== 'customer') return;
    try {
      const res = await api.get('/customer/addresses');
      setAddresses(res.data.data || []);
    } catch (err: any) {
      if (err?.response?.status !== 401 && err?.response?.status !== 403) {
        console.warn('Failed to fetch addresses', err);
      }
    } finally {
      setLoading(false);
    }
  };

  const handlePickPhoto = async () => {
    if (!user) {
      router.push('/(auth)/login');
      return;
    }

    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        popup.alert('Permission Required', 'Camera roll permissions are needed to select and upload a profile photo.', 'warning');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        setUploadingPhoto(true);

        const formData = new FormData();
        formData.append('image', resolveImageFilePart(asset, 'profile') as any);

        const resJson = await uploadMultipartWithXhr('/customer/profile/photo', 'POST', formData);

        if (resJson?.data?.profile_photo_url) {
          updateUser({ profile_photo_url: resJson.data.profile_photo_url });
          toast.success('Photo Updated! 📸', 'Your profile photo has been refreshed.');
        }
      }
    } catch (err: any) {
      popup.error('Upload Failed', err?.response?.data?.error?.message || err?.message || 'Failed to upload photo');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async () => {
    if (!user?.profile_photo_url) return;
    popup.confirm({
      title: 'Remove Photo?',
      message: 'Are you sure you want to remove your profile photo and reset to default?',
      confirmText: 'Remove Photo',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        try {
          setUploadingPhoto(true);
          await api.delete('/customer/profile/photo');
          updateUser({ profile_photo_url: undefined });
          toast.info('Photo Removed', 'Default avatar restored');
        } catch (err: any) {
          popup.error('Error', err?.response?.data?.error?.message || 'Failed to remove photo');
        } finally {
          setUploadingPhoto(false);
        }
      },
    });
  };

  const handleOpenEditModal = () => {
    if (!user) {
      router.push('/(auth)/login');
      return;
    }
    setEditForm({
      name: user.name || '',
      phone: user.phone || '',
      email: user.email || '',
      dob: editForm.dob || '',
    });
    setIsEditProfileVisible(true);
  };

  const handleSaveProfile = async () => {
    if (!editForm.name.trim()) {
      toast.warning('Name Required', 'Please enter your full name');
      return;
    }

    setSavingProfile(true);
    try {
      await api.put('/customer/profile', {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim(),
        dob: editForm.dob.trim() || null,
      });

      updateUser({
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim(),
      });

      setIsEditProfileVisible(false);
      toast.success('Profile Updated! ✨', 'Your personal details have been saved.');
    } catch (err: any) {
      popup.error('Update Failed', err?.response?.data?.error?.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleLogout = async () => {
    popup.confirm({
      title: 'Log Out of Tastifyy?',
      message: 'Are you sure you want to log out of your account on this device?',
      confirmText: 'Log Out',
      cancelText: 'Stay Logged In',
      destructive: true,
      onConfirm: async () => {
        if (user) {
          await logout();
        }
        toast.info('Logged Out', 'Any active orders stay active and will resume when you sign back in.');
        router.replace('/(auth)/login');
      },
    });
  };

  const handleDeleteAccount = () => {
    if (!user) return;
    popup.confirm({
      title: 'Delete Account Permanently?',
      message:
        'This will permanently remove your saved addresses, favorites, and personal profile data. Past order receipts are retained for tax compliance.',
      confirmText: 'Delete Account',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete('/auth/account');
          await logout();
          toast.info('Account Deleted', 'Your Tastifyy account and personal data have been removed.');
          router.replace('/(auth)/login');
        } catch (err: any) {
          popup.error(
            'Unable to Delete Account',
            err?.response?.data?.error?.message || 'Failed to delete your account. Please try again.'
          );
        }
      },
    });
  };

  const handleDeleteAddress = async (id: string) => {
    popup.confirm({
      title: 'Delete Address?',
      message: 'Are you sure you want to remove this delivery address?',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        try {
          await api.delete(`/customer/addresses/${id}`);
          toast.success('Address Deleted', 'Delivery address has been removed');
          fetchAddresses();
        } catch (err) {
          popup.error('Error', 'Failed to delete address');
        }
      },
    });
  };

  const syncStoreWithAddress = (addr: {
    address_line?: string;
    city?: string;
    state?: string;
    pincode?: string;
    latitude?: number | string | null;
    longitude?: number | string | null;
  }) => {
    const lat = Number(addr.latitude);
    const lng = Number(addr.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
    setDetectedAddress({
      displayName: [addr.address_line, addr.city, addr.state, addr.pincode].filter(Boolean).join(', '),
      shortName: String(addr.address_line || addr.city || 'Saved Address').split(',')[0].trim(),
      city: addr.city || 'Sakoli',
      state: addr.state || 'Maharashtra',
      pincode: addr.pincode || '',
      latitude: hasCoords ? lat : SAKOLI_COORDS.latitude,
      longitude: hasCoords ? lng : SAKOLI_COORDS.longitude,
    });
  };

  const applyDetectedToForm = (detected: DetectedAddress) => {
    setNewAddress((prev) => ({
      ...prev,
      address_line: detected.displayName || prev.address_line,
      city: detected.city || prev.city,
      state: detected.state || prev.state || 'Maharashtra',
      pincode: detected.pincode || prev.pincode,
      latitude: detected.latitude,
      longitude: detected.longitude,
    }));
  };

  const handleOpenAddModal = () => {
    setNewAddress({
      label: 'Home',
      address_line: locFullAddress || locShortName || locZone?.name || '',
      city: locCity || '',
      state: locState || 'Maharashtra',
      pincode: locPincode || '',
      latitude: locCoords?.latitude || 0,
      longitude: locCoords?.longitude || 0,
    });
    setIsModalVisible(true);
  };

  const handleDetectAddressGps = async () => {
    setDetectingGps(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        applyDetectedToForm(result.address);
        toast.success(
          'GPS Location Applied 📍',
          result.address.pincode ? `Pincode: ${result.address.pincode}` : result.address.city
        );
      } else {
        toast.warning('GPS Unavailable', result.error || 'Please enter your 6-digit pincode or use Location Picker.');
      }
    } finally {
      setDetectingGps(false);
    }
  };

  const handleApplyAddressPincode = async () => {
    const cleanPin = newAddress.pincode.replace(/\D/g, '').slice(0, 6);
    if (!/^\d{6}$/.test(cleanPin)) {
      toast.warning('Invalid Pincode', 'Please enter a valid 6-digit Indian pincode.');
      return;
    }
    setApplyingPin(true);
    try {
      const result = await lookupAddressByPincode(cleanPin);
      if (result.ok && result.address) {
        applyDetectedToForm(result.address);
        toast.success('Pincode Applied 📍', `${result.address.city} • ${cleanPin}`);
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setApplyingPin(false);
    }
  };

  const handleSetDefault = async (id: string) => {
    try {
      await api.patch(`/customer/addresses/${id}/default`);
      const chosen = addresses.find((a) => a.id === id);
      if (chosen) {
        syncStoreWithAddress(chosen);
      }
      toast.success('Default Address', 'Updated primary delivery location & distances');
      fetchAddresses();
    } catch (err) {
      popup.error('Error', 'Failed to set default address');
    }
  };

  const handleAddAddress = async () => {
    if (!newAddress.address_line || !newAddress.city || !newAddress.pincode) {
      toast.warning('Missing Fields', 'Please fill in address line, city, and pincode');
      return;
    }
    setSubmitting(true);
    try {
      let coordsToSave = { latitude: newAddress.latitude, longitude: newAddress.longitude };
      if ((!coordsToSave.latitude || !coordsToSave.longitude) && /^\d{6}$/.test(newAddress.pincode.trim())) {
        const pinLookup = await lookupAddressByPincode(newAddress.pincode.trim());
        if (pinLookup.ok && pinLookup.address) {
          coordsToSave = {
            latitude: pinLookup.address.latitude,
            longitude: pinLookup.address.longitude,
          };
        }
      }
      const res = await api.post('/customer/addresses', {
        ...newAddress,
        state: newAddress.state.trim() || 'Maharashtra',
        latitude: coordsToSave.latitude || 0,
        longitude: coordsToSave.longitude || 0,
        is_default: addresses.length === 0,
      });
      const created = res.data?.data;
      if (created?.is_default || addresses.length === 0) {
        syncStoreWithAddress(created || { ...newAddress, ...coordsToSave });
      }
      setIsModalVisible(false);
      setNewAddress({
        label: 'Home',
        address_line: '',
        city: '',
        state: '',
        pincode: '',
        latitude: 0,
        longitude: 0,
      });
      toast.success('Address Added! 📍', 'New address is ready for delivery');
      fetchAddresses();
    } catch (err) {
      popup.error('Error', 'Failed to add address');
    } finally {
      setSubmitting(false);
    }
  };

  const renderSettingOption = (icon: any, title: string, subtitle?: string, onPress?: () => void) => (
    <TouchableOpacity style={styles.settingRow} activeOpacity={0.7} onPress={onPress}>
      <View style={styles.settingIconWrap}>
        <Ionicons name={icon} size={22} color={BrandColors.textSecondary} />
      </View>
      <View style={styles.settingTextWrap}>
        <Text style={styles.settingTitle}>{title}</Text>
        {subtitle && <Text style={styles.settingSub}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={BrandColors.border} />
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, { paddingBottom: Math.max(insets.bottom, 16) + 96 }]}
      >
        {/* Profile Header */}
        <ImageBackground
          source={{ uri: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?q=80&w=600&auto=format&fit=crop' }}
          style={[styles.headerBg, { paddingTop: Math.max(insets.top, 14) + 8 }]}
        >
          <View style={styles.headerOverlay} />

          <View style={styles.headerTop}>
            <TouchableOpacity
              onPress={() => router.navigate('/(customer)/home')}
              style={styles.backHomeBtn}
              activeOpacity={0.85}
              accessibilityLabel="Back to Home"
            >
              <Ionicons name="arrow-back" size={18} color={BrandColors.surface} />
              <Ionicons name="home-outline" size={16} color={BrandColors.surface} />
              <Text style={styles.backHomeText}>Home</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.editBtn} onPress={handleOpenEditModal} accessibilityLabel="Edit Profile">
              <Ionicons name="pencil" size={17} color={BrandColors.surface} />
            </TouchableOpacity>
          </View>

          <View style={styles.profileInfoWrap}>
            <TouchableOpacity onPress={handlePickPhoto} activeOpacity={0.8} style={styles.avatarWrap}>
              {user?.profile_photo_url ? (
                <Image source={{ uri: user.profile_photo_url }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{user?.name?.[0]?.toUpperCase() || 'U'}</Text>
                </View>
              )}
              <View style={styles.cameraBadge}>
                {uploadingPhoto ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Ionicons name="camera" size={13} color="#FFF" />
                )}
              </View>
            </TouchableOpacity>

            <View style={styles.headerInfoText}>
              <Text style={styles.name} numberOfLines={1}>{user?.name || 'Guest User'}</Text>
              <Text style={styles.email} numberOfLines={1}>{user?.email || user?.phone || 'Login to view profile'}</Text>
            </View>
          </View>
        </ImageBackground>

        {/* Quick Links */}
        <View style={styles.quickLinksCard}>
          <TouchableOpacity style={styles.quickLinkItem} onPress={() => router.push('/(customer)/orders')}>
            <View style={[styles.quickLinkIcon, { backgroundColor: BrandColors.primaryLight }]}>
              <Ionicons name="receipt-outline" size={22} color={BrandColors.primary} />
            </View>
            <Text style={styles.quickLinkText}>Orders</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickLinkItem} onPress={() => router.push('/(customer)/offers' as any)}>
            <View style={[styles.quickLinkIcon, { backgroundColor: BrandColors.primaryLight }]}>
              <Ionicons name="gift-outline" size={22} color={BrandColors.primary} />
            </View>
            <Text style={styles.quickLinkText}>Offers</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickLinkItem} onPress={() => router.push('/(customer)/support')}>
            <View style={[styles.quickLinkIcon, { backgroundColor: BrandColors.secondaryLight }]}>
              <Ionicons name="help-buoy-outline" size={22} color={BrandColors.secondaryDark} />
            </View>
            <Text style={styles.quickLinkText}>Support</Text>
          </TouchableOpacity>
        </View>

        {/* Addresses Section */}
        <View style={styles.cardSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Saved Addresses</Text>
            <TouchableOpacity onPress={handleOpenAddModal} style={styles.addBtnWrap}>
              <Ionicons name="add" size={16} color={BrandColors.primary} />
              <Text style={styles.addBtnText}>Add New</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.activeDeliveryBanner}>
            <Ionicons name="navigate-circle" size={22} color={BrandColors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.activeDeliveryCaption}>ACTIVE DELIVERY LOCATION</Text>
              <Text style={styles.activeDeliveryText} numberOfLines={2}>
                {locFullAddress || locShortName || locZone?.name || locCity || 'Select via GPS or Pincode'}
                {locPincode && !(locFullAddress || '').includes(locPincode) ? ` • ${locPincode}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.activeDeliveryBtn}
              onPress={() => setDeliveryPickerVisible(true)}
            >
              <Text style={styles.activeDeliveryBtnText}>Change</Text>
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={BrandColors.primary} style={{ marginVertical: 20 }} />
          ) : addresses.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="location-outline" size={36} color={BrandColors.border} />
              <Text style={styles.emptyText}>No saved addresses found.</Text>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.addressScroll}>
              {addresses.map((address) => (
                <View key={address.id} style={[styles.addressCard, address.is_default && styles.addressCardDefault]}>
                  <View style={styles.addressHeaderRow}>
                    <View style={styles.labelWrap}>
                      <Ionicons
                        name={address.label.toLowerCase() === 'home' ? 'home' : address.label.toLowerCase() === 'work' ? 'briefcase' : 'location'}
                        size={16}
                        color={address.is_default ? BrandColors.primary : BrandColors.textSecondary}
                      />
                      <Text style={[styles.addressLabel, address.is_default && { color: BrandColors.primary }]}>{address.label}</Text>
                    </View>
                    <TouchableOpacity onPress={() => handleDeleteAddress(address.id)} style={styles.deleteBtn}>
                      <Ionicons name="trash-outline" size={17} color="#FF4444" />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.addressLine} numberOfLines={2}>{address.address_line}</Text>
                  <Text style={styles.addressCity} numberOfLines={1}>{address.city}, {address.state} {address.pincode}</Text>

                  <View style={styles.addressFooter}>
                    {address.is_default ? (
                      <View style={styles.defaultBadge}>
                        <Ionicons name="checkmark-circle" size={14} color={BrandColors.primary} style={{ marginRight: 4 }} />
                        <Text style={styles.defaultBadgeText}>Default Address</Text>
                      </View>
                    ) : (
                      <TouchableOpacity style={styles.setDefaultBtn} onPress={() => handleSetDefault(address.id)}>
                        <Text style={styles.setDefaultText}>Set as Default</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>

        {/* Settings / Other */}
        <View style={styles.cardSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Account Settings</Text>
          </View>
          {renderSettingOption('person-outline', 'Edit Profile', 'Update your name and contact details', handleOpenEditModal)}
          {user?.profile_photo_url && renderSettingOption('trash-outline', 'Remove Profile Photo', 'Delete your current photo', handleDeletePhoto)}
          {renderSettingOption('help-buoy-outline', 'Help & Support', 'Get help with your past orders', () => router.push('/(customer)/support'))}
          {renderSettingOption('shield-checkmark-outline', 'Privacy Policy', 'How Tastifyy handles your personal data', () => {
            Linking.openURL('https://tastifyy.in/privacy-policy').catch(() => undefined);
          })}
          {user &&
            renderSettingOption('person-remove-outline', 'Delete Account', 'Permanently erase your account & profile data', handleDeleteAccount)}
        </View>

        {user ? (
          <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} activeOpacity={0.8}>
            <Ionicons name="log-out-outline" size={20} color="#FF4444" />
            <Text style={styles.logoutText}>Log Out</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={[styles.logoutBtn, { borderColor: BrandColors.primary }]} onPress={() => router.push('/(auth)/login')} activeOpacity={0.8}>
            <Ionicons name="log-in-outline" size={20} color={BrandColors.primary} />
            <Text style={[styles.logoutText, { color: BrandColors.primary }]}>Sign In / Create Account</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Edit Profile Modal */}
      <Modal visible={isEditProfileVisible} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit Profile</Text>
              <TouchableOpacity onPress={() => setIsEditProfileVisible(false)} style={styles.closeModalBtn}>
                <Ionicons name="close" size={20} color={BrandColors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <Text style={styles.inputLabel}>Full Name *</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter full name"
                placeholderTextColor={BrandColors.textMuted}
                value={editForm.name}
                onChangeText={(text) => setEditForm(prev => ({ ...prev, name: text }))}
              />

              <Text style={styles.inputLabel}>Phone Number</Text>
              <TextInput
                style={[styles.input, { opacity: 0.8 }]}
                placeholder="Phone number"
                placeholderTextColor={BrandColors.textMuted}
                value={editForm.phone}
                editable={false}
              />

              <Text style={styles.inputLabel}>Email Address</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter email"
                placeholderTextColor={BrandColors.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                value={editForm.email}
                onChangeText={(text) => setEditForm(prev => ({ ...prev, email: text }))}
              />

              <Text style={styles.inputLabel}>Date of Birth (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={BrandColors.textMuted}
                value={editForm.dob}
                onChangeText={(text) => setEditForm(prev => ({ ...prev, dob: text }))}
              />

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleSaveProfile}
                disabled={savingProfile}
              >
                {savingProfile ? (
                  <ActivityIndicator color={BrandColors.surface} />
                ) : (
                  <Text style={styles.saveBtnText}>Save Profile</Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          </View>
          <ToastBanner />
        </View>
      </Modal>

      {/* Add Address Modal */}
      <Modal visible={isModalVisible} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add New Address</Text>
              <TouchableOpacity onPress={() => setIsModalVisible(false)} style={styles.closeModalBtn}>
                <Ionicons name="close" size={20} color={BrandColors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              {/* Auto-detect / Pick GPS Location */}
              <View style={styles.gpsActionRow}>
                <TouchableOpacity
                  style={styles.gpsPrimaryActionBtn}
                  onPress={handleDetectAddressGps}
                  disabled={detectingGps}
                >
                  {detectingGps ? (
                    <ActivityIndicator size="small" color={BrandColors.primary} />
                  ) : (
                    <Ionicons name="locate" size={16} color={BrandColors.primary} />
                  )}
                  <Text style={styles.gpsPrimaryActionText}>
                    {detectingGps ? 'Detecting GPS...' : 'Grant GPS Location'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.gpsOutlineActionBtn}
                  onPress={() => setAddressFormPickerVisible(true)}
                >
                  <Ionicons name="map-outline" size={16} color={BrandColors.text} />
                  <Text style={styles.gpsOutlineActionText}>Location Picker</Text>
                </TouchableOpacity>
              </View>

              {/* Address Form Inputs */}
              <Text style={styles.inputLabel}>Address Label</Text>
              <View style={styles.row}>
                {['Home', 'Work', 'Other'].map((lbl) => (
                  <TouchableOpacity
                    key={lbl}
                    style={[
                      styles.half,
                      { width: '31%', paddingVertical: 10, alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: BrandColors.border, marginBottom: 16 },
                      newAddress.label === lbl && { borderColor: BrandColors.primary, backgroundColor: BrandColors.background }
                    ]}
                    onPress={() => setNewAddress({ ...newAddress, label: lbl })}
                  >
                    <Text style={[{ fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary }, newAddress.label === lbl && { color: BrandColors.primary }]}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>Address Line *</Text>
              <TextInput
                style={styles.input}
                placeholder="House No, Building, Street, Area"
                placeholderTextColor={BrandColors.textMuted}
                value={newAddress.address_line}
                onChangeText={(t) => setNewAddress({ ...newAddress, address_line: t })}
              />

              <View style={styles.row}>
                <View style={styles.half}>
                  <Text style={styles.inputLabel}>City *</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Sakoli"
                    placeholderTextColor={BrandColors.textMuted}
                    value={newAddress.city}
                    onChangeText={(t) => setNewAddress({ ...newAddress, city: t })}
                  />
                </View>
                <View style={styles.half}>
                  <Text style={styles.inputLabel}>State</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. Maharashtra"
                    placeholderTextColor={BrandColors.textMuted}
                    value={newAddress.state}
                    onChangeText={(t) => setNewAddress({ ...newAddress, state: t })}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>Pincode *</Text>
              <View style={styles.pinRow}>
                <TextInput
                  style={[styles.input, { flex: 1, marginBottom: 0 }]}
                  placeholder="e.g. 441802"
                  placeholderTextColor={BrandColors.textMuted}
                  keyboardType="numeric"
                  maxLength={6}
                  value={newAddress.pincode}
                  onChangeText={(t) => setNewAddress({ ...newAddress, pincode: t.replace(/\D/g, '').slice(0, 6) })}
                />
                <TouchableOpacity
                  style={[styles.applyPinBtn, applyingPin && { opacity: 0.6 }]}
                  onPress={handleApplyAddressPincode}
                  disabled={applyingPin}
                >
                  {applyingPin ? (
                    <ActivityIndicator size="small" color={BrandColors.surface} />
                  ) : (
                    <Text style={styles.applyPinBtnText}>Apply Pin</Text>
                  )}
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                style={styles.saveBtn}
                onPress={handleAddAddress}
                disabled={submitting}
              >
                {submitting ? <ActivityIndicator color={BrandColors.surface} /> : <Text style={styles.saveBtnText}>Save Address</Text>}
              </TouchableOpacity>
            </ScrollView>
          </View>
          <ToastBanner />
        </View>
      </Modal>

      <LocationModal
        isOpen={deliveryPickerVisible}
        onClose={() => setDeliveryPickerVisible(false)}
      />

      <LocationModal
        isOpen={addressFormPickerVisible}
        onClose={() => setAddressFormPickerVisible(false)}
        title="Pick Address Location"
        subtitle="Use GPS, pincode, or a local service zone"
        currentAddress={newAddress.address_line || newAddress.city}
        currentPincode={newAddress.pincode}
        onSelectLocation={applyDetectedToForm}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: BrandColors.background },
  scroll: { flexGrow: 1 },

  headerBg: { width: '100%', paddingBottom: 38, overflow: 'hidden', borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  headerOverlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(19, 26, 38, 0.72)' },
  headerTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 16 },
  backHomeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  backHomeText: { fontSize: 13, fontWeight: '800', color: BrandColors.surface },

  profileInfoWrap: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 4 },
  avatarWrap: { position: 'relative', marginRight: 16 },
  avatar: { width: 68, height: 68, borderRadius: 34, backgroundColor: BrandColors.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: BrandColors.surface, shadowColor: BrandColors.primary, shadowOpacity: 0.45, shadowRadius: 10, elevation: 6 },
  avatarImage: { width: 68, height: 68, borderRadius: 34, borderWidth: 2.5, borderColor: BrandColors.surface },
  avatarText: { color: BrandColors.surface, fontSize: 26, fontWeight: '900' },
  cameraBadge: { position: 'absolute', bottom: -2, right: -2, backgroundColor: BrandColors.primary, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: BrandColors.surface, elevation: 4 },
  headerInfoText: { flex: 1 },
  name: { fontSize: 22, fontWeight: '900', color: BrandColors.surface, marginBottom: 3 },
  email: { fontSize: 13, color: 'rgba(255,255,255,0.85)', fontWeight: '500' },
  editBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,0.2)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },

  quickLinksCard: {
    flexDirection: 'row',
    backgroundColor: BrandColors.surface,
    marginHorizontal: 16,
    marginTop: -22,
    borderRadius: 20,
    paddingVertical: 16,
    paddingHorizontal: 12,
    justifyContent: 'space-around',
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    elevation: 4,
  },
  quickLinkItem: { alignItems: 'center', flex: 1 },
  quickLinkIcon: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  quickLinkText: { fontSize: 12.5, fontWeight: '700', color: BrandColors.text },

  cardSection: {
    backgroundColor: BrandColors.surface,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    shadowColor: '#000',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
    overflow: 'hidden',
  },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: '800', color: BrandColors.text },
  addBtnWrap: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 6, backgroundColor: BrandColors.primaryLight, borderRadius: 10 },
  addBtnText: { color: BrandColors.primaryDark, fontWeight: '800', fontSize: 12.5, marginLeft: 4 },
  activeDeliveryBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 14, padding: 12, borderRadius: 14, backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border },
  activeDeliveryCaption: { fontSize: 10, fontWeight: '800', color: BrandColors.primaryDark, letterSpacing: 0.4 },
  activeDeliveryText: { fontSize: 12.5, fontWeight: '600', color: BrandColors.text, marginTop: 2 },
  activeDeliveryBtn: { backgroundColor: BrandColors.primaryLight, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10 },
  activeDeliveryBtnText: { fontSize: 12, fontWeight: '800', color: BrandColors.primaryDark },
  gpsActionRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  gpsPrimaryActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: BrandColors.primaryLight, paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12 },
  gpsPrimaryActionText: { fontSize: 12.5, fontWeight: '800', color: BrandColors.primaryDark },
  gpsOutlineActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: BrandColors.surface, borderWidth: 1, borderColor: BrandColors.border, paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12 },
  gpsOutlineActionText: { fontSize: 12.5, fontWeight: '700', color: BrandColors.text },
  pinRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 },
  applyPinBtn: { backgroundColor: BrandColors.primary, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 16, alignItems: 'center', justifyContent: 'center' },
  applyPinBtnText: { color: BrandColors.surface, fontSize: 13, fontWeight: '800' },

  emptyState: { paddingVertical: 26, paddingHorizontal: 16, alignItems: 'center' },
  emptyText: { color: BrandColors.textMuted, fontSize: 14, marginTop: 8, fontWeight: '500' },

  addressScroll: { paddingHorizontal: 16, paddingBottom: 4 },
  addressCard: { width: 248, borderWidth: 1, borderColor: BrandColors.border, borderRadius: 16, padding: 14, marginRight: 12, backgroundColor: BrandColors.surface },
  addressCardDefault: { borderColor: BrandColors.primary, backgroundColor: BrandColors.background },
  addressHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  labelWrap: { flexDirection: 'row', alignItems: 'center' },
  addressLabel: { fontSize: 14, fontWeight: '800', color: BrandColors.text, marginLeft: 6 },
  deleteBtn: { padding: 4 },
  addressLine: { fontSize: 13, color: BrandColors.text, marginBottom: 4, lineHeight: 19, fontWeight: '500' },
  addressCity: { fontSize: 12, color: BrandColors.textMuted, marginBottom: 12 },
  addressFooter: { borderTopWidth: 1, borderTopColor: BrandColors.backgroundMuted, paddingTop: 10, marginTop: 'auto' },
  setDefaultBtn: { alignSelf: 'flex-start' },
  setDefaultText: { color: BrandColors.textMuted, fontSize: 12.5, fontWeight: '700' },
  defaultBadge: { flexDirection: 'row', alignItems: 'center' },
  defaultBadgeText: { color: BrandColors.primary, fontSize: 12.5, fontWeight: '800' },

  settingRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: 1, borderTopColor: BrandColors.backgroundMuted },
  settingIconWrap: { width: 38, height: 38, borderRadius: 19, backgroundColor: BrandColors.background, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  settingTextWrap: { flex: 1 },
  settingTitle: { fontSize: 15, fontWeight: '700', color: BrandColors.text, marginBottom: 2 },
  settingSub: { fontSize: 12.5, color: BrandColors.textMuted },

  logoutBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: BrandColors.surface, marginHorizontal: 16, marginTop: 16, padding: 15, borderRadius: 16,
    borderWidth: 1, borderColor: '#FECACA'
  },
  logoutText: { color: '#FF4444', fontSize: 15, fontWeight: '800', marginLeft: 8 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: BrandColors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '85%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  modalTitle: { fontSize: 20, fontWeight: '900', color: BrandColors.text },
  closeModalBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: BrandColors.background, alignItems: 'center', justifyContent: 'center' },

  inputLabel: { fontSize: 13, fontWeight: '700', color: BrandColors.textSecondary, marginBottom: 8 },
  input: { backgroundColor: BrandColors.background, borderWidth: 1, borderColor: BrandColors.border, borderRadius: 16, padding: 16, fontSize: 15, marginBottom: 16, color: BrandColors.text, fontWeight: '500' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  half: { width: '48%' },
  saveBtn: { backgroundColor: BrandColors.primary, borderRadius: 16, padding: 16, alignItems: 'center', marginTop: 16, marginBottom: 20, shadowColor: BrandColors.primary, shadowOpacity: 0.3, shadowRadius: 8, elevation: 4 },
  saveBtnText: { color: BrandColors.surface, fontSize: 16, fontWeight: '900' }
});