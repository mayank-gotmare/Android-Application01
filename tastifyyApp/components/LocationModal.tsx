import React, { useEffect, useRef, useState } from 'react';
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
  DEFAULT_INDIA_COORDS,
  SAKOLI_COORDS,
  buildGoogleMapsPinUrl,
  detectDeviceAddressViaGps,
  lookupAddressByPincode,
  resolveGoogleMapAddress,
  reverseGeocodeCoords,
  searchAddressSuggestions,
  type DetectedAddress,
} from '../store/locationStore';
import { BrandColors } from '../constants/theme';
import { popup, toast } from '../store/popupStore';
import LiveLocationMap from './LiveLocationMap';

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
  onClose,
  title,
  subtitle,
  currentAddress,
  currentPincode,
  onSelectLocation,
}: LocationModalProps) {
  const {
    selectedZone,
    zones,
    fullAddress,
    shortName,
    city,
    stateName,
    pincode,
    coords,
    googleMapUrl,
    setZone,
    setLocationFromMap,
    isLocating,
    detectLiveLocation,
  } = useLocationStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [addressQuery, setAddressQuery] = useState('');
  const [googleMapInput, setGoogleMapInput] = useState(googleMapUrl || '');
  const [suggestions, setSuggestions] = useState<DetectedAddress[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [localBusy, setLocalBusy] = useState(false);
  const [resolvingPin, setResolvingPin] = useState(false);

  const [pincodeInput, setPincodeInput] = useState(
    onSelectLocation ? (currentPincode || '') : (pincode || '')
  );

  const [mapCoords, setMapCoords] = useState<{ latitude: number; longitude: number }>(
    coords || DEFAULT_INDIA_COORDS
  );
  const [draftAddress, setDraftAddress] = useState<DetectedAddress | null>(() => {
    if (coords) {
      return {
        displayName: (onSelectLocation ? currentAddress : fullAddress) || shortName || city || 'Selected Location',
        shortName: shortName || city || 'Selected Location',
        city: city || '',
        state: stateName || '',
        pincode: (onSelectLocation ? currentPincode : pincode) || '',
        latitude: coords.latitude,
        longitude: coords.longitude,
        googleMapUrl: googleMapUrl || buildGoogleMapsPinUrl(coords.latitude, coords.longitude),
      };
    }
    return null;
  });

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = (onSelectLocation ? localBusy : isLocating) || resolvingPin;
  const activeAddressLabel = draftAddress?.displayName || (onSelectLocation ? currentAddress : fullAddress);
  const activePincodeLabel = draftAddress?.pincode || (onSelectLocation ? currentPincode : pincode);

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  const handleAddressSearchChange = (text: string) => {
    setAddressQuery(text);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (text.trim().length < 3) {
      setSuggestions([]);
      setSearchingPlaces(false);
      return;
    }
    setSearchingPlaces(true);
    searchTimerRef.current = setTimeout(async () => {
      const results = await searchAddressSuggestions(text);
      setSuggestions(results);
      setSearchingPlaces(false);
    }, 400);
  };

  const handleSelectSuggestion = (item: DetectedAddress) => {
    setMapCoords({ latitude: item.latitude, longitude: item.longitude });
    setDraftAddress(item);
    if (item.pincode) setPincodeInput(item.pincode);
    setSuggestions([]);
    setAddressQuery(item.shortName);
  };

  const handleMapPinMoved = async (picked: { latitude: number; longitude: number }) => {
    setMapCoords(picked);
    setResolvingPin(true);
    try {
      const res = await reverseGeocodeCoords(picked.latitude, picked.longitude);
      if (res.ok && res.address) {
        setDraftAddress(res.address);
        if (res.address.pincode) {
          setPincodeInput(res.address.pincode);
        }
        if (res.address.googleMapUrl) {
          setGoogleMapInput(res.address.googleMapUrl);
        }
      }
    } finally {
      setResolvingPin(false);
    }
  };

  const handleApplyGoogleMapUrl = async () => {
    if (!googleMapInput.trim()) {
      toast.warning('Missing URL', 'Paste a Google Maps share link or coordinates.');
      return;
    }
    setLocalBusy(true);
    try {
      const result = await resolveGoogleMapAddress(googleMapInput);
      if (result.ok && result.address) {
        setMapCoords({ latitude: result.address.latitude, longitude: result.address.longitude });
        setDraftAddress(result.address);
        if (result.address.pincode) setPincodeInput(result.address.pincode);
        toast.success(
          'Google Map Address Located 📍',
          result.address.pincode
            ? `${result.address.shortName} • ${result.address.pincode}`
            : result.address.displayName
        );
      } else {
        toast.warning('Invalid Map Link', result.error || 'Could not resolve this Google Maps URL.');
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const handleConfirmMapLocation = () => {
    if (!draftAddress) {
      onClose();
      return;
    }
    if (onSelectLocation) {
      onSelectLocation(draftAddress);
      toast.success(
        'Location Confirmed 📍',
        draftAddress.pincode
          ? `${draftAddress.shortName} • ${draftAddress.pincode}`
          : draftAddress.displayName
      );
      onClose();
      return;
    }

    setLocationFromMap(draftAddress);
    toast.success(
      'Location Confirmed 📍',
      draftAddress.pincode
        ? `${draftAddress.shortName} • ${draftAddress.pincode}`
        : draftAddress.displayName
    );
    onClose();
  };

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

    setLocalBusy(true);
    try {
      const result = await lookupAddressByPincode(cleanPin);
      if (result.ok && result.address) {
        setMapCoords({ latitude: result.address.latitude, longitude: result.address.longitude });
        setDraftAddress(result.address);
        toast.success(
          'Pincode Located 📍',
          `${result.address.shortName} • ${cleanPin} — adjust pin or tap Confirm`
        );
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const effectiveCity = (draftAddress?.city || city || '').trim();
  const activeZoneList =
    zones && zones.length > 0
      ? zones
      : effectiveCity.toLowerCase() === 'sakoli'
      ? DELIVERY_ZONES
      : [];

  const filteredZones = activeZoneList.filter((z) =>
    z.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleGPSLocation = async () => {
    setLocalBusy(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        setMapCoords({ latitude: result.address.latitude, longitude: result.address.longitude });
        setDraftAddress(result.address);
        if (result.address.pincode) setPincodeInput(result.address.pincode);
        if (!onSelectLocation) {
          setLocationFromMap(result.address);
        }
        toast.success(
          'Exact Live GPS Detected 📍',
          result.address.pincode
            ? `${result.address.shortName || result.address.city} • ${result.address.pincode}`
            : result.address.displayName
        );
      } else {
        // Fallback to store-level detection when no custom callback
        if (!onSelectLocation) {
          const ok = await detectLiveLocation(true);
          if (ok) {
            const updated = useLocationStore.getState();
            if (updated.coords) setMapCoords(updated.coords);
            toast.success(
              'Live GPS Updated 📍',
              updated.pincode ? `${updated.shortName || updated.city} • ${updated.pincode}` : (updated.fullAddress || updated.city)
            );
            return;
          }
        }
        popup.error('Location Error', result.error || 'Unable to detect live GPS location.');
      }
    } finally {
      setLocalBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.container}>
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerLeft}>
                  <Ionicons name="location" size={22} color={BrandColors.primary} />
                  <View style={{ marginLeft: 8, flex: 1 }}>
                    <Text style={styles.headerTitle}>{title || 'Live Map & Location'}</Text>
                    <Text style={styles.headerSubtitle}>
                      {subtitle || 'Detect exact GPS, search address, or pin on map'}
                    </Text>
                  </View>
                </View>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Ionicons name="close" size={20} color={BrandColors.textMuted} />
                </TouchableOpacity>
              </View>

              <ScrollView style={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                {/* Interactive Live Map */}
                <LiveLocationMap
                  latitude={mapCoords.latitude}
                  longitude={mapCoords.longitude}
                  accuracyMeters={draftAddress?.accuracyMeters}
                  height={220}
                  locating={busy}
                  onLocationPicked={handleMapPinMoved}
                  onRequestLiveGps={handleGPSLocation}
                />

                {/* Live Address + Pincode Preview Card */}
                <View style={styles.previewCard}>
                  <View style={styles.previewTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.previewLabel}>
                        {resolvingPin ? 'Resolving exact address...' : 'Pinned Location'}
                        {draftAddress?.accuracyMeters ? ` • GPS ±${draftAddress.accuracyMeters}m` : ''}
                      </Text>
                      <Text style={styles.previewAddress} numberOfLines={2}>
                        {activeAddressLabel || 'Tap map or use GPS to detect your exact location'}
                      </Text>
                      <Text style={styles.previewMeta}>
                        {activePincodeLabel ? `Pincode: ${activePincodeLabel} • ` : ''}
                        {mapCoords.latitude.toFixed(5)}, {mapCoords.longitude.toFixed(5)}
                      </Text>
                    </View>
                    {resolvingPin && <ActivityIndicator size="small" color={BrandColors.primary} />}
                  </View>

                  {draftAddress && (
                    <TouchableOpacity
                      style={[styles.confirmBtn, busy && { opacity: 0.7 }]}
                      onPress={handleConfirmMapLocation}
                      disabled={busy}
                      activeOpacity={0.85}
                    >
                      <Ionicons name="checkmark-circle" size={18} color={BrandColors.surface} />
                      <Text style={styles.confirmBtnText}>Confirm This Location</Text>
                    </TouchableOpacity>
                  )}
                </View>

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
                      <Ionicons name="locate" size={20} color={BrandColors.primary} />
                    )}
                  </View>
                  <View style={styles.gpsTextWrap}>
                    <Text style={styles.gpsTitle}>
                      {busy ? 'Detecting Exact Live GPS...' : 'Detect Exact Live GPS Location'}
                    </Text>
                    <Text style={styles.gpsSubtitle} numberOfLines={1}>
                      Centers map pin on your live coordinates & pincode
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={BrandColors.primary} />
                </TouchableOpacity>

                {/* Search Street / Landmark / Area */}
                <View style={styles.searchWrap}>
                  <Ionicons name="search" size={18} color={BrandColors.textMuted} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Search street, area, landmark, or city..."
                    placeholderTextColor={BrandColors.textMuted}
                    value={addressQuery}
                    onChangeText={handleAddressSearchChange}
                  />
                  {searchingPlaces && <ActivityIndicator size="small" color={BrandColors.primary} />}
                  {addressQuery.length > 0 && !searchingPlaces && (
                    <TouchableOpacity
                      onPress={() => {
                        setAddressQuery('');
                        setSuggestions([]);
                      }}
                    >
                      <Ionicons name="close-circle" size={16} color={BrandColors.textMuted} />
                    </TouchableOpacity>
                  )}
                </View>

                {suggestions.length > 0 && (
                  <View style={styles.suggestionsBox}>
                    {suggestions.map((item, idx) => (
                      <TouchableOpacity
                        key={`${item.latitude}-${item.longitude}-${idx}`}
                        style={styles.suggestionRow}
                        onPress={() => handleSelectSuggestion(item)}
                      >
                        <Ionicons name="pin" size={16} color={BrandColors.primary} />
                        <View style={{ flex: 1, marginLeft: 8 }}>
                          <Text style={styles.suggestionTitle} numberOfLines={1}>
                            {item.shortName}
                            {item.pincode ? ` • ${item.pincode}` : ''}
                          </Text>
                          <Text style={styles.suggestionSub} numberOfLines={1}>
                            {item.displayName}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Google Map Address URL Input */}
                <View style={styles.pincodeRow}>
                  <View style={styles.pincodeInputWrap}>
                    <Ionicons name="map-outline" size={18} color={BrandColors.textMuted} />
                    <TextInput
                      style={styles.pincodeInput}
                      placeholder="Google Map Address (paste Maps URL)"
                      placeholderTextColor={BrandColors.textMuted}
                      value={googleMapInput}
                      onChangeText={setGoogleMapInput}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onSubmitEditing={handleApplyGoogleMapUrl}
                    />
                  </View>
                  <TouchableOpacity
                    style={[styles.pincodeApplyBtn, busy && { opacity: 0.6 }]}
                    onPress={handleApplyGoogleMapUrl}
                    disabled={busy}
                  >
                    <Text style={styles.pincodeApplyText}>Pin</Text>
                  </TouchableOpacity>
                </View>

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
                    <Text style={styles.pincodeApplyText}>Locate</Text>
                  </TouchableOpacity>
                </View>

                {activeZoneList.length > 0 && (
                  <>
                    {/* Zones Filter */}
                    <View style={styles.searchWrap}>
                      <Ionicons name="filter-outline" size={16} color={BrandColors.textMuted} />
                      <TextInput
                        style={styles.searchInput}
                        placeholder={`Filter delivery zones in ${effectiveCity || 'your region'}...`}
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

                    <Text style={styles.sectionTitle}>
                      {effectiveCity ? `${effectiveCity} Delivery Zones` : 'Regional Delivery Zones'}
                    </Text>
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
                  </>
                )}
                <View style={{ height: 18 }} />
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
    maxHeight: '90%',
    paddingBottom: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 12,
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
    paddingTop: 12,
  },
  previewCard: {
    marginTop: 12,
    marginBottom: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: BrandColors.background,
    borderWidth: 1,
    borderColor: BrandColors.border,
  },
  previewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primaryDark,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  previewAddress: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
    marginTop: 3,
  },
  previewMeta: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 3,
  },
  confirmBtn: {
    marginTop: 10,
    backgroundColor: BrandColors.primary,
    borderRadius: 12,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  confirmBtnText: {
    color: BrandColors.surface,
    fontSize: 13,
    fontWeight: '800',
  },
  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.primaryLight,
    borderRadius: 16,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: BrandColors.primary,
    borderStyle: 'dashed',
  },
  gpsCardDisabled: {
    opacity: 0.7,
  },
  gpsIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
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
    fontSize: 13,
    fontWeight: '800',
    color: BrandColors.primaryDark,
  },
  gpsSubtitle: {
    fontSize: 11,
    color: BrandColors.textSecondary,
    fontWeight: '500',
    marginTop: 1,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: BrandColors.backgroundMuted,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: BrandColors.text,
    marginLeft: 8,
  },
  suggestionsBox: {
    backgroundColor: BrandColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: BrandColors.border,
    marginBottom: 12,
    overflow: 'hidden',
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: BrandColors.backgroundMuted,
  },
  suggestionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: BrandColors.text,
  },
  suggestionSub: {
    fontSize: 11,
    color: BrandColors.textMuted,
    marginTop: 1,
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
