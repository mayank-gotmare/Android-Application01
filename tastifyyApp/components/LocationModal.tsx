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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useLocationStore,
  DELIVERY_ZONES,
  DEFAULT_INDIA_COORDS,
  SAKOLI_COORDS,
  buildGoogleMapsPinUrl,
  detectDeviceAddressViaGps,
  fetchNearbyLocations,
  formatExactDistance,
  lookupAddressByPincode,
  resolveGoogleMapAddress,
  reverseGeocodeCoords,
  searchAddressSuggestions,
  type DetectedAddress,
  type NearbyPlace,
} from '../store/locationStore';
import { useAuthStore } from '../store/authStore';
import api from '../api/axios';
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

interface SavedAddressItem {
  id: string;
  label?: string;
  address_line?: string;
  city?: string;
  state?: string;
  pincode?: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  is_default?: boolean;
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
  const { user } = useAuthStore();
  const {
    selectedZone,
    zones,
    fullAddress,
    shortName,
    city,
    stateName,
    pincode,
    coords,
    recentLocations,
    setZone,
    setLocationFromMap,
    isLocating,
    detectLiveLocation,
  } = useLocationStore();

  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [addressQuery, setAddressQuery] = useState('');
  const [suggestions, setSuggestions] = useState<DetectedAddress[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);

  const [savedAddresses, setSavedAddresses] = useState<SavedAddressItem[]>([]);
  const [nearbyPlaces, setNearbyPlaces] = useState<NearbyPlace[]>([]);
  const [loadingNearby, setLoadingNearby] = useState(false);

  const [googleMapInput, setGoogleMapInput] = useState('');
  const [pincodeInput, setPincodeInput] = useState(
    onSelectLocation ? (currentPincode || '') : (pincode || '')
  );
  const [saveLabel, setSaveLabel] = useState<'Home' | 'Work' | 'Other'>('Home');
  const [savingToAccount, setSavingToAccount] = useState(false);

  const [localBusy, setLocalBusy] = useState(false);
  const [resolvingPin, setResolvingPin] = useState(false);

  const [mapCoords, setMapCoords] = useState<{ latitude: number; longitude: number }>(
    coords || DEFAULT_INDIA_COORDS
  );
  const [draftAddress, setDraftAddress] = useState<DetectedAddress | null>(() => {
    if (coords) {
      return {
        displayName:
          (onSelectLocation ? currentAddress : fullAddress) || shortName || city || 'Selected Location',
        shortName: shortName || city || 'Selected Location',
        city: city || '',
        state: stateName || '',
        pincode: (onSelectLocation ? currentPincode : pincode) || '',
        latitude: coords.latitude,
        longitude: coords.longitude,
        googleMapUrl: buildGoogleMapsPinUrl(coords.latitude, coords.longitude),
      };
    }
    return null;
  });

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = (onSelectLocation ? localBusy : isLocating) || resolvingPin || savingToAccount;
  const currentLocationLabel =
    (onSelectLocation ? currentAddress : fullAddress) ||
    [shortName, city, stateName].filter(Boolean).join(', ') ||
    'Tap to detect your live GPS location';

  useEffect(() => {
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (user?.id && user?.role === 'customer') {
      api
        .get('/customer/addresses')
        .then((res) => {
          if (Array.isArray(res.data?.data)) {
            setSavedAddresses(res.data.data);
          }
        })
        .catch(() => {});
    }
  }, [user?.id, user?.role]);

  useEffect(() => {
    const targetLat = coords?.latitude;
    const targetLng = coords?.longitude;
    if (!targetLat || !targetLng) return;

    let cancelled = false;
    setLoadingNearby(true);
    fetchNearbyLocations(targetLat, targetLng)
      .then((places) => {
        if (!cancelled) setNearbyPlaces(places);
      })
      .finally(() => {
        if (!cancelled) setLoadingNearby(false);
      });
    return () => {
      cancelled = true;
    };
  }, [coords?.latitude, coords?.longitude]);

  const applyAndClose = (addr: DetectedAddress) => {
    if (onSelectLocation) {
      onSelectLocation(addr);
    } else {
      setLocationFromMap(addr);
    }
    toast.success(
      'Location Updated',
      addr.pincode ? `${addr.shortName} • ${addr.pincode}` : addr.displayName
    );
    onClose();
  };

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
    }, 350);
  };

  const handleUseCurrentLocation = async () => {
    setLocalBusy(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        setMapCoords({ latitude: result.address.latitude, longitude: result.address.longitude });
        setDraftAddress(result.address);
        if (result.address.pincode) setPincodeInput(result.address.pincode);
        applyAndClose(result.address);
        return;
      }

      if (!onSelectLocation) {
        const ok = await detectLiveLocation(true);
        if (ok) {
          onClose();
          return;
        }
      }
      popup.error('Location Error', result.error || 'Unable to detect live GPS location.');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleSelectSavedAddress = (addr: SavedAddressItem) => {
    const lat = Number(addr.latitude);
    const lng = Number(addr.longitude);
    const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
    applyAndClose({
      displayName: [addr.address_line, addr.city, addr.state, addr.pincode].filter(Boolean).join(', '),
      shortName: addr.label || addr.city || 'Saved Address',
      city: addr.city || city || '',
      state: addr.state || stateName || '',
      pincode: addr.pincode || '',
      latitude: hasCoords ? lat : coords?.latitude || DEFAULT_INDIA_COORDS.latitude,
      longitude: hasCoords ? lng : coords?.longitude || DEFAULT_INDIA_COORDS.longitude,
      googleMapUrl: hasCoords ? buildGoogleMapsPinUrl(lat, lng) : undefined,
    });
  };

  const handleSelectNearbyPlace = (place: NearbyPlace) => {
    applyAndClose({
      displayName: [place.name, place.subtitle].filter(Boolean).join(', '),
      shortName: place.name,
      city: place.city || city || '',
      state: place.state || stateName || '',
      pincode: place.pincode || pincode || '',
      latitude: place.latitude,
      longitude: place.longitude,
      googleMapUrl: buildGoogleMapsPinUrl(place.latitude, place.longitude),
    });
  };

  const handleMapPinMoved = async (picked: { latitude: number; longitude: number }) => {
    setMapCoords(picked);
    setResolvingPin(true);
    try {
      const res = await reverseGeocodeCoords(picked.latitude, picked.longitude);
      if (res.ok && res.address) {
        setDraftAddress(res.address);
        if (res.address.pincode) setPincodeInput(res.address.pincode);
      }
    } finally {
      setResolvingPin(false);
    }
  };

  const handleGpsInsideMap = async () => {
    setLocalBusy(true);
    try {
      const result = await detectDeviceAddressViaGps();
      if (result.ok && result.address) {
        setMapCoords({ latitude: result.address.latitude, longitude: result.address.longitude });
        setDraftAddress(result.address);
        if (result.address.pincode) setPincodeInput(result.address.pincode);
        toast.success(
          'Live GPS Centered',
          result.address.pincode
            ? `${result.address.shortName} • ${result.address.pincode}`
            : result.address.displayName
        );
      } else {
        popup.error('Location Error', result.error || 'Unable to detect live GPS location.');
      }
    } finally {
      setLocalBusy(false);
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
        toast.success('Google Map Address Located', result.address.shortName);
      } else {
        toast.warning('Invalid Map Link', result.error || 'Could not resolve this Google Maps URL.');
      }
    } finally {
      setLocalBusy(false);
    }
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
        toast.success('Pincode Located', `${result.address.shortName} • ${cleanPin}`);
      } else {
        toast.warning('Lookup Failed', result.error || 'Could not resolve this pincode.');
      }
    } finally {
      setLocalBusy(false);
    }
  };

  const handleConfirmMapLocation = async () => {
    if (!draftAddress) {
      onClose();
      return;
    }

    if (!onSelectLocation && user?.id && user?.role === 'customer' && draftAddress.pincode) {
      setSavingToAccount(true);
      try {
        await api.post('/customer/addresses', {
          label: saveLabel,
          address_line: draftAddress.displayName,
          city: draftAddress.city || 'India',
          state: draftAddress.state || 'Maharashtra',
          pincode: draftAddress.pincode,
          latitude: draftAddress.latitude,
          longitude: draftAddress.longitude,
          is_default: true,
        });
      } catch {
        // Non-blocking: still apply location locally
      } finally {
        setSavingToAccount(false);
      }
    }

    applyAndClose(draftAddress);
  };

  const effectiveCity = (draftAddress?.city || city || '').trim();
  const activeZoneList =
    zones && zones.length > 0
      ? zones
      : effectiveCity.toLowerCase() === 'sakoli'
      ? DELIVERY_ZONES
      : [];

  return (
    <Modal visible transparent={false} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => (viewMode === 'map' ? setViewMode('list') : onClose())}
            style={styles.backBtn}
            hitSlop={10}
          >
            <Ionicons
              name={viewMode === 'map' ? 'arrow-back' : 'chevron-down'}
              size={22}
              color={BrandColors.text}
            />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>
              {viewMode === 'map' ? 'Pin Exact Location' : title || 'Select a location'}
            </Text>
            {subtitle && viewMode === 'list' ? (
              <Text style={styles.headerSubtitle}>{subtitle}</Text>
            ) : null}
          </View>
          {viewMode === 'list' && (
            <TouchableOpacity
              style={styles.mapTogglePill}
              onPress={() => setViewMode('map')}
              activeOpacity={0.8}
            >
              <Ionicons name="map-outline" size={14} color="#E23744" />
              <Text style={styles.mapToggleText}>Live Map</Text>
            </TouchableOpacity>
          )}
        </View>

        {viewMode === 'list' ? (
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Search Pill */}
            <View style={styles.searchPill}>
              <Ionicons name="search" size={19} color="#E23744" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search for area, street name..."
                placeholderTextColor={BrandColors.textMuted}
                value={addressQuery}
                onChangeText={handleAddressSearchChange}
              />
              {searchingPlaces && <ActivityIndicator size="small" color="#E23744" />}
              {addressQuery.length > 0 && !searchingPlaces && (
                <TouchableOpacity
                  onPress={() => {
                    setAddressQuery('');
                    setSuggestions([]);
                  }}
                >
                  <Ionicons name="close-circle" size={18} color={BrandColors.textMuted} />
                </TouchableOpacity>
              )}
            </View>

            {/* Live Autocomplete Suggestions */}
            {suggestions.length > 0 && (
              <View style={styles.cardGroup}>
                {suggestions.map((item, idx) => (
                  <TouchableOpacity
                    key={`${item.latitude}-${item.longitude}-${idx}`}
                    style={[styles.rowItem, idx < suggestions.length - 1 && styles.rowDivider]}
                    onPress={() => applyAndClose(item)}
                  >
                    <View style={styles.leftIconCol}>
                      <Ionicons name="location-outline" size={20} color="#E23744" />
                    </View>
                    <View style={styles.rowTextCol}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {item.shortName}
                        {item.pincode ? ` • ${item.pincode}` : ''}
                      </Text>
                      <Text style={styles.rowSubtitle} numberOfLines={2}>
                        {item.displayName}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={BrandColors.textMuted} />
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Primary Actions Card: Use current location + Add Address */}
            <View style={styles.cardGroup}>
              <TouchableOpacity
                style={[styles.rowItem, styles.rowDivider]}
                onPress={handleUseCurrentLocation}
                disabled={busy}
                activeOpacity={0.75}
              >
                <View style={styles.leftIconCol}>
                  {busy ? (
                    <ActivityIndicator size="small" color="#E23744" />
                  ) : (
                    <Ionicons name="locate" size={21} color="#E23744" />
                  )}
                </View>
                <View style={styles.rowTextCol}>
                  <Text style={styles.actionTitle}>
                    {busy ? 'Detecting current location...' : 'Use current location'}
                  </Text>
                  <Text style={styles.rowSubtitle} numberOfLines={2}>
                    {currentLocationLabel}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={BrandColors.textMuted} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.rowItem}
                onPress={() => setViewMode('map')}
                activeOpacity={0.75}
              >
                <View style={styles.leftIconCol}>
                  <Ionicons name="add" size={22} color="#E23744" />
                </View>
                <View style={styles.rowTextCol}>
                  <Text style={styles.actionTitle}>Add Address</Text>
                  <Text style={styles.rowSubtitle}>
                    Drop pin on live map, enter pincode, or paste Google Map URL
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={BrandColors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* SAVED ADDRESSES */}
            {savedAddresses.length > 0 && (
              <>
                <Text style={styles.sectionHeader}>SAVED ADDRESSES</Text>
                <View style={styles.cardGroup}>
                  {savedAddresses.map((addr, idx) => {
                    const dist = formatExactDistance(coords, addr);
                    const iconName =
                      addr.label?.toLowerCase() === 'work'
                        ? 'briefcase-outline'
                        : addr.label?.toLowerCase() === 'home'
                        ? 'home-outline'
                        : 'location-outline';
                    return (
                      <TouchableOpacity
                        key={addr.id}
                        style={[styles.rowItem, idx < savedAddresses.length - 1 && styles.rowDivider]}
                        onPress={() => handleSelectSavedAddress(addr)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.leftIconCol}>
                          <Ionicons name={iconName as any} size={20} color={BrandColors.textSecondary} />
                          {dist && <Text style={styles.distanceText}>{dist}</Text>}
                        </View>
                        <View style={styles.rowTextCol}>
                          <Text style={styles.rowTitle}>{addr.label || 'Saved'}</Text>
                          <Text style={styles.rowSubtitle} numberOfLines={2}>
                            {[addr.address_line, addr.city, addr.pincode].filter(Boolean).join(', ')}
                          </Text>
                          {user?.phone ? (
                            <Text style={styles.phoneText}>Phone number: {user.phone}</Text>
                          ) : null}
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={BrandColors.textMuted} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {/* NEARBY LOCATIONS */}
            {(loadingNearby || nearbyPlaces.length > 0) && (
              <>
                <Text style={styles.sectionHeader}>NEARBY LOCATIONS</Text>
                <View style={styles.cardGroup}>
                  {loadingNearby && nearbyPlaces.length === 0 ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color="#E23744" />
                      <Text style={styles.loadingText}>Finding nearby landmarks...</Text>
                    </View>
                  ) : (
                    nearbyPlaces.map((place, idx) => (
                      <TouchableOpacity
                        key={place.id}
                        style={[styles.rowItem, idx < nearbyPlaces.length - 1 && styles.rowDivider]}
                        onPress={() => handleSelectNearbyPlace(place)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.leftIconCol}>
                          <Ionicons name="location-outline" size={20} color={BrandColors.textSecondary} />
                          <Text style={styles.distanceText}>{place.distanceLabel}</Text>
                        </View>
                        <View style={styles.rowTextCol}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {place.name}
                          </Text>
                          <Text style={styles.rowSubtitle} numberOfLines={2}>
                            {place.subtitle}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))
                  )}
                </View>
              </>
            )}

            {/* RECENT LOCATIONS */}
            {recentLocations.length > 0 && (
              <>
                <Text style={styles.sectionHeader}>RECENT LOCATIONS</Text>
                <View style={styles.cardGroup}>
                  {recentLocations.map((recent, idx) => {
                    const dist = formatExactDistance(coords, recent);
                    return (
                      <TouchableOpacity
                        key={`${recent.latitude}-${recent.longitude}-${idx}`}
                        style={[styles.rowItem, idx < recentLocations.length - 1 && styles.rowDivider]}
                        onPress={() => applyAndClose(recent)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.leftIconCol}>
                          <Ionicons name="time-outline" size={20} color={BrandColors.textSecondary} />
                          {dist && <Text style={styles.distanceText}>{dist}</Text>}
                        </View>
                        <View style={styles.rowTextCol}>
                          <Text style={styles.rowTitle} numberOfLines={1}>
                            {recent.shortName}
                          </Text>
                          <Text style={styles.rowSubtitle} numberOfLines={2}>
                            {recent.displayName}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            <Text style={styles.footerPowered}>Live GPS & OpenStreetMap</Text>
          </ScrollView>
        ) : (
          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {/* Interactive Live Map */}
            <LiveLocationMap
              latitude={mapCoords.latitude}
              longitude={mapCoords.longitude}
              accuracyMeters={draftAddress?.accuracyMeters}
              height={260}
              locating={busy}
              onLocationPicked={handleMapPinMoved}
              onRequestLiveGps={handleGpsInsideMap}
            />

            {/* Pinned Address Card */}
            <View style={styles.pinnedCard}>
              <Text style={styles.pinnedLabel}>
                {resolvingPin ? 'RESOLVING ADDRESS...' : 'PINNED LOCATION'}
                {draftAddress?.accuracyMeters ? ` • GPS ±${draftAddress.accuracyMeters}m` : ''}
              </Text>
              <Text style={styles.pinnedAddress}>
                {draftAddress?.displayName || 'Tap on map or drag pin to choose exact spot'}
              </Text>
              <Text style={styles.pinnedCoords}>
                {draftAddress?.pincode ? `Pincode: ${draftAddress.pincode} • ` : ''}
                {mapCoords.latitude.toFixed(5)}, {mapCoords.longitude.toFixed(5)}
              </Text>

              {!onSelectLocation && user?.id && user?.role === 'customer' && (
                <View style={styles.labelPillsRow}>
                  {(['Home', 'Work', 'Other'] as const).map((lbl) => (
                    <TouchableOpacity
                      key={lbl}
                      style={[styles.labelPill, saveLabel === lbl && styles.labelPillActive]}
                      onPress={() => setSaveLabel(lbl)}
                    >
                      <Text style={[styles.labelPillText, saveLabel === lbl && styles.labelPillTextActive]}>
                        {lbl}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}

              <TouchableOpacity
                style={[styles.confirmBtn, (!draftAddress || busy) && { opacity: 0.7 }]}
                onPress={handleConfirmMapLocation}
                disabled={!draftAddress || busy}
                activeOpacity={0.85}
              >
                {savingToAccount ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                    <Text style={styles.confirmBtnText}>Confirm This Location</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* Google Map Address URL Input */}
            <View style={styles.inputGroupCard}>
              <Text style={styles.inputGroupTitle}>Google Map Address URL (for Delivery Navigation)</Text>
              <View style={styles.inlineRow}>
                <View style={styles.inlineInputWrap}>
                  <Ionicons name="map-outline" size={17} color={BrandColors.textMuted} />
                  <TextInput
                    style={styles.inlineInput}
                    placeholder="Paste Google Maps share link..."
                    placeholderTextColor={BrandColors.textMuted}
                    value={googleMapInput}
                    onChangeText={setGoogleMapInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onSubmitEditing={handleApplyGoogleMapUrl}
                  />
                </View>
                <TouchableOpacity style={styles.inlineBtn} onPress={handleApplyGoogleMapUrl} disabled={busy}>
                  <Text style={styles.inlineBtnText}>Pin</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.inputGroupTitle, { marginTop: 12 }]}>6-Digit Pincode</Text>
              <View style={styles.inlineRow}>
                <View style={styles.inlineInputWrap}>
                  <Ionicons name="pin-outline" size={17} color={BrandColors.textMuted} />
                  <TextInput
                    style={styles.inlineInput}
                    placeholder="Enter 6-digit pincode (e.g. 440034)"
                    placeholderTextColor={BrandColors.textMuted}
                    value={pincodeInput}
                    onChangeText={(t) => setPincodeInput(t.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    onSubmitEditing={handleApplyPincode}
                  />
                </View>
                <TouchableOpacity style={styles.inlineBtn} onPress={handleApplyPincode} disabled={busy}>
                  <Text style={styles.inlineBtnText}>Locate</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Regional Delivery Zones (only when available for active region) */}
            {activeZoneList.length > 0 && (
              <>
                <Text style={styles.sectionHeader}>
                  {effectiveCity ? `${effectiveCity.toUpperCase()} DELIVERY ZONES` : 'DELIVERY ZONES'}
                </Text>
                <View style={styles.cardGroup}>
                  {activeZoneList.map((zone, idx) => {
                    const isSelected = selectedZone?.id === zone.id;
                    return (
                      <TouchableOpacity
                        key={zone.id}
                        style={[styles.rowItem, idx < activeZoneList.length - 1 && styles.rowDivider]}
                        onPress={() => {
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
                          } else {
                            setZone(zone);
                          }
                          toast.success('Location Updated', zone.name);
                          onClose();
                        }}
                      >
                        <View style={styles.leftIconCol}>
                          <Ionicons
                            name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                            size={18}
                            color={isSelected ? '#E23744' : BrandColors.textMuted}
                          />
                        </View>
                        <View style={styles.rowTextCol}>
                          <Text style={styles.rowTitle}>{zone.name}</Text>
                          <Text style={styles.rowSubtitle}>
                            Est. {zone.deliveryTime} • Base fee ₹{zone.baseFee}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#F4F5F7',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 14,
    backgroundColor: '#F4F5F7',
    gap: 10,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: BrandColors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 1,
  },
  mapTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF0F2',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  mapToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E23744',
  },
  body: {
    flex: 1,
  },
  bodyContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 14,
    height: 50,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: BrandColors.text,
    fontWeight: '500',
  },
  cardGroup: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    overflow: 'hidden',
    marginBottom: 18,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 15,
    gap: 12,
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  leftIconCol: {
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  distanceText: {
    fontSize: 11,
    fontWeight: '600',
    color: BrandColors.textMuted,
  },
  rowTextCol: {
    flex: 1,
  },
  actionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#E23744',
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: BrandColors.text,
  },
  rowSubtitle: {
    fontSize: 13,
    color: BrandColors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  phoneText: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 4,
    fontWeight: '500',
  },
  sectionHeader: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1.4,
    marginBottom: 10,
    marginLeft: 4,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    color: BrandColors.textMuted,
    fontWeight: '600',
  },
  footerPowered: {
    textAlign: 'center',
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 12,
  },

  // Map View Styles
  pinnedCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginTop: 14,
    marginBottom: 14,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  pinnedLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: BrandColors.primaryDark,
    letterSpacing: 0.6,
  },
  pinnedAddress: {
    fontSize: 14,
    fontWeight: '700',
    color: BrandColors.text,
    marginTop: 4,
    lineHeight: 20,
  },
  pinnedCoords: {
    fontSize: 12,
    color: BrandColors.textMuted,
    marginTop: 4,
  },
  labelPillsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  labelPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: BrandColors.border,
    backgroundColor: '#F8FAFC',
  },
  labelPillActive: {
    borderColor: BrandColors.primary,
    backgroundColor: BrandColors.primaryLight,
  },
  labelPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
  },
  labelPillTextActive: {
    color: BrandColors.primaryDark,
  },
  confirmBtn: {
    marginTop: 14,
    backgroundColor: BrandColors.primary,
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  inputGroupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
  },
  inputGroupTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: BrandColors.textSecondary,
    marginBottom: 8,
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: BrandColors.border,
    gap: 8,
  },
  inlineInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: BrandColors.text,
  },
  inlineBtn: {
    backgroundColor: BrandColors.primary,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});
