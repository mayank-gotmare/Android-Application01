import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  TouchableWithoutFeedback,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useLocationStore,
  DELIVERY_ZONES,
  SAKOLI_COORDS,
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  type DetectedAddress,
} from '../store/locationStore';
import { BrandColors } from '../constants/theme';
import { popup, toast } from '../store/popupStore';

interface LocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  currentAddress?: string | null;
  currentPincode?: string | null;
  onSelectLocation?: (address: DetectedAddress) => void;
}

export default function LocationModal({
  isOpen,
  onClose,
  title,
  subtitle,
  currentAddress,
  currentPincode,
  onSelectLocation,
}: LocationModalProps) {
  if (!isOpen) return null;

  return (
    <LocationModalContent
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      currentAddress={currentAddress}
      currentPincode={currentPincode}
      onSelectLocation={onSelectLocation}
    />
  );
}

function LocationModalContent({
  isOpen,
  onClose,
  title,
  subtitle,
  currentAddress,
  currentPincode,
  onSelectLocation,
}: LocationModalProps) {
  const {
    selectedZone,
    fullAddress,
    pincode,
    setZone,
    setManualPincode,
    isLocating,
    detectLiveLocation,
  } = useLocationStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const [pincodeInput, setPincodeInput] = useState(
    onSelectLocation ? (currentPincode || '') : (pincode || '')
  );

  const busy = onSelectLocation ? localBusy : isLocating;
  const activeAddressLabel = onSelectLocation ? currentAddress : fullAddress;
  const activePincodeLabel = onSelectLocation ? currentPincode : pincode;

  const handleZoneSelect = (zoneId: string) => {
    const zone = DELIVERY_ZONES.find((z) => z.id === zoneId);
    if (!zone) return;

    if (onSelectLocation) {
      onSelectLocation({
        displayName: zone.fullAddress || `${zone.name}, Sakoli, Maharashtra 441802`,
        shortName: zone.name,
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
        latitude: SAKOLI_COORDS.latitude,
        longitude: SAKOLI_COORDS.longitude,
      });
      toast.success('Location Selected 📍', `${zone.name} • 441802`);
      onClose();
      return;
    }

    setZone(zone);
    toast.success('Location Updated 📍', `${zone.name} • 441802`);
    onClose();
  };

  const handleApplyPincode = async () => {
    const cleanPin = pincodeInput.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      toast.warning('Invalid Pincode', 'Please enter a valid 6-digit Indian pincode.');
      return;
    }

    if (onSelectLocation) {
      setLocalBusy(true);
      try {
        const result = await lookupAddressByPincode(cleanPin);
        if (result.ok && result.address) {
          onSelectLocation(result.address);
          toast.success('Pincode Applied 📍', `${result.address.city} • ${cleanPin}`);
          onClose();
        } else {
          toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
        }
      } finally {
        setLocalBusy(false);
      }
      return;
    }

    const ok = await setManualPincode(cleanPin);
    if (ok) {
      toast.success('Pincode Updated 📍', `Showing restaurants near ${cleanPin}`);
      onClose();
    }
  };

  const filteredZones = DELIVERY_ZONES.filter((z) =>
    z.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleGPSLocation = async () => {
    if (onSelectLocation) {
      setLocalBusy(true);
      try {
        const result = await detectDeviceAddressViaGps();
        if (result.ok && result.address) {
          onSelectLocation(result.address);
          toast.success(
            'Live GPS Applied 📍',
            result.address.pincode
              ? `${result.address.shortName || result.address.city} • ${result.address.pincode}`
              : result.address.displayName
          );
          onClose();
        } else {
          popup.error('Location Error', result.error || 'Unable to detect GPS location.');
        }
      } finally {
        setLocalBusy(false);
      }
      return;
    }

    const success = await detectLiveLocation(true);
    if (success) {
      const updated = useLocationStore.getState();
      toast.success(
        'Live GPS Updated 📍',
        updated.pincode ? `${updated.shortName || updated.city} • ${updated.pincode}` : (updated.fullAddress || updated.city)
      );
      onClose();
    } else {
      const err = useLocationStore.getState().locationError;
      if (err) {
        popup.error('Location Error', err);
      }
    }
  };

  return (
    <Modal visible={isOpen} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.container}>
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <Ionicons name="location" size={22} color={BrandColors.primary} />
                  <View style={{ marginLeft: 8 }}>
                    <Text style={styles.headerTitle}>{title || 'Select Delivery Location'}</Text>
                    <Text style={styles.headerSubtitle}>{subtitle || 'Pick your city & active service zone'}</Text>
                  </View>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color={BrandColors.textMuted} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>
                {/* GPS Button */}
                <TouchableOpacity
                  style={[styles.gpsCard, busy && styles.gpsCardDisabled]}
                  onPress={handleGPSLocation}
                  disabled={busy}
                  activeOpacity={0.8}
                >
                  <View style={styles.gpsIconWrap}>
                    {busy ? (
                      <ActivityIndicator size="small" color={BrandColors.primary} />
                    ) : (
                      <Ionicons name="locate" size={22} color={BrandColors.primary} />
                    )}
                  </View>
                  <View style={styles.gpsTextWrap}>
                    <Text style={styles.gpsTitle}>
                      {busy ? 'Detecting Live GPS...' : 'Use Current GPS Location'}
                    </Text>
                    <Text style={styles.gpsSubtitle} numberOfLines={1}>
                      {activeAddressLabel
                        ? `Currently: ${activeAddressLabel}${activePincodeLabel && !activeAddressLabel.includes(activePincodeLabel) ? ` (${activePincodeLabel})` : ''}`
                        : !onSelectLocation && selectedZone?.name
                        ? `Currently: ${selectedZone.name}${activePincodeLabel ? ` • ${activePincodeLabel}` : ''}`
                        : 'Auto-detect locality via device GPS'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={BrandColors.primary} />
                </TouchableOpacity>

                {/* Manual 6-Digit Pincode Entry */}
                <View style={styles.pincodeRow}>
                  <View style={styles.pincodeInputWrap}>
                    <Ionicons name="pin-outline" size={18} color={BrandColors.textMuted} />
                    <TextInput
                      style={styles.pincodeInput}
                      placeholder="Enter 6-digit pincode (e.g. 441802)"
                      placeholderTextColor={BrandColors.textMuted}
                      value={pincodeInput}
                      onChangeText={(t) => setPincodeInput(t.replace(/\D/g, '').slice(0, 6))}
                      keyboardType="number-pad"
                      maxLength={6}
                      onSubmitEditing={handleApplyPincode}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.pincodeApplyBtn, busy && { opacity: 0.6 }]}
                    onPress={handleApplyPincode}
                    disabled={busy}
                  >
                    <Text style={styles.pincodeApplyText}>Apply</Text>
                  </TouchableOpacity>
                </View>

                {/* Search Bar */}
                <View style={styles.searchWrap}>
                  <Ionicons name="search" size={18} color={BrandColors.textMuted} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search delivery zones in Sakoli..."
                    placeholderTextColor={BrandColors.textMuted}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                  />
                  {searchQuery.length > 0 && (
                    <TouchableOpacity onPress={() => setSearchQuery('')}>
                      <Ionicons name="close-circle" size={16} color={BrandColors.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Zones List */}
                <Text style={styles.sectionTitle}>Sakoli Delivery Zones</Text>
                {filteredZones.map((zone) => {
                  const isSelected = selectedZone?.id === zone.id;
                  return (
                    <TouchableOpacity
                      key={zone.id}
                      style={[styles.zoneRow, isSelected && styles.zoneRowSelected]}
                      onPress={() => handleZoneSelect(zone.id)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.zoneLeft}>
                        <Ionicons
                          name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                          size={18}
                          color={isSelected ? BrandColors.primary : BrandColors.textMuted}
                        />
                        <View style={{ marginLeft: 10, flex: 1 }}>
                          <Text style={[styles.zoneName, isSelected && styles.zoneNameSelected]}>
                            {zone.name}
                          </Text>
                          <Text style={styles.zoneDeliveryTime}>
                            Est. {zone.deliveryTime} • Base fee ₹{zone.baseFee}
                          </Text>
                        </View>
                      </View>
                      {isSelected && (
                        <View style={styles.activePill}>
                          <Text style={styles.activePillText}>ACTIVE</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  container: {
    backgroundColor: BrandColors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '82%',
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: BrandColors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    fontWeight: '500',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: BrandColors.backgroundMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primaryLight,
    borderRadius: 16,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: BrandColors.primary,
    borderStyle: 'dashed',
  },
  gpsCardDisabled: {
    opacity: 0.7,
  },
  gpsIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BrandColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  gpsTextWrap: {
    flex: 1,
    marginRight: 8,
  },
  gpsTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },
  gpsSubtitle: {
    fontSize: 11,
    color: BrandColors.textSecondary,
    fontWeight: '500',
    marginTop: 2,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: BrandColors.text,
    marginLeft: 8,
  },
  pincodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  pincodeInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  pincodeInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
    marginLeft: 8,
  },
  pincodeApplyBtn: {
    backgroundColor: BrandColors.primary,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pincodeApplyText: {
    color: BrandColors.surface,
    fontSize: 13,
    fontWeight: '800',
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 14,
    marginBottom: 6,
    backgroundColor: BrandColors.surface,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  zoneRowSelected: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.background,
  },
  zoneLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  zoneName: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.text,
  },
  zoneNameSelected: {
    color: BrandColors.primaryDark,
    fontWeight: '800',
  },
  zoneDeliveryTime: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 2,
  },
  activePill: {
    backgroundColor: BrandColors.primary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  activePillText: {
    color: BrandColors.surface,
    fontSize: 9,
    fontWeight: '900',
  },
});
