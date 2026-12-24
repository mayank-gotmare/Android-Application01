import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';

export interface LocationZone {
  id: string;
  name: string;
  deliveryTime: string;
  baseFee: number;
  fullAddress?: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface DetectedAddress {
  displayName: string;
  shortName: string;
  city: string;
  state?: string;
  pincode?: string;
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
}

export const SAKOLI_COORDS: Coordinates = {
  latitude: 21.0833,
  longitude: 79.9833,
};

function isValidCoordPair(lat: unknown, lng: unknown): boolean {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) return false;
  return !(numLat === 0 && numLng === 0);
}

/**
 * Computes rounded Haversine distance in kilometers between customer and restaurant coordinates.
 */
export function calculateDistanceKm(
  from: { latitude?: unknown; longitude?: unknown } | null | undefined,
  to: { latitude?: unknown; longitude?: unknown } | null | undefined
): number | null {
  if (!from || !to) return null;
  if (!isValidCoordPair(from.latitude, from.longitude) || !isValidCoordPair(to.latitude, to.longitude)) {
    return null;
  }

  const lat1 = Number(from.latitude);
  const lng1 = Number(from.longitude);
  const lat2 = Number(to.latitude);
  const lng2 = Number(to.longitude);
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const bounded = Math.min(1, Math.max(0, a));
  const km = 6371 * 2 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded));
  return Number(km.toFixed(1));
}

export function formatDistanceLabel(distanceKm: number | null | undefined): string | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) return null;
  if (distanceKm < 0.1) return '100 m';
  return `${distanceKm < 10 ? distanceKm.toFixed(1) : Math.round(distanceKm)} km`;
}

/**
 * Finds an existing saved address matching the active GPS/pincode/zone delivery selection.
 */
export function findMatchingAddress<
  T extends {
    id: string;
    address_line?: string | null;
    city?: string | null;
    pincode?: string | null;
    latitude?: number | string | null;
    longitude?: number | string | null;
  }
>(
  addresses: T[],
  target: {
    pincode?: string | null;
    addressLine?: string | null;
    shortName?: string | null;
    coords?: Coordinates | null;
  }
): T | null {
  if (!Array.isArray(addresses) || addresses.length === 0) return null;

  const targetPin = String(target.pincode || '').trim();
  const targetLine = String(target.addressLine || '').trim().toLowerCase();
  const targetShort = String(target.shortName || '').trim().toLowerCase();

  for (const addr of addresses) {
    const addrLine = String(addr.address_line || '').trim().toLowerCase();
    const addrPin = String(addr.pincode || '').trim();

    if (targetLine && addrLine === targetLine && (!targetPin || !addrPin || targetPin === addrPin)) {
      return addr;
    }

    if (target.coords && isValidCoordPair(addr.latitude, addr.longitude)) {
      const dist = calculateDistanceKm(target.coords, addr);
      if (dist !== null && dist <= 0.25 && (!targetPin || !addrPin || targetPin === addrPin)) {
        return addr;
      }
    }

    if (targetPin && addrPin === targetPin && targetShort && addrLine.includes(targetShort)) {
      return addr;
    }
  }

  return null;
}

export const DELIVERY_ZONES: LocationZone[] = [
  { id: '1', name: 'Manohar Bhai Patel College area', deliveryTime: '20-25 mins', baseFee: 30 },
  { id: '2', name: 'Karanjekar College area', deliveryTime: '25-30 mins', baseFee: 35 },
  { id: '3', name: 'NH-53 / Main Highway', deliveryTime: '20 mins', baseFee: 30 },
  { id: '4', name: 'Nagzira Road', deliveryTime: '30-35 mins', baseFee: 40 },
  { id: '5', name: 'Jamnapur', deliveryTime: '25-30 mins', baseFee: 35 },
  { id: '6', name: 'Virshi', deliveryTime: '30-40 mins', baseFee: 45 },
  { id: '7', name: 'Ganesh Ward', deliveryTime: '15-20 mins', baseFee: 30 },
  { id: '8', name: 'Panchshil Ward', deliveryTime: '15-20 mins', baseFee: 30 },
  { id: '9', name: 'LIC / BSNL Tower area', deliveryTime: '15-20 mins', baseFee: 30 },
  { id: '10', name: 'Sakoli Main Chowk', deliveryTime: '15 mins', baseFee: 25 },
  { id: '11', name: 'Hospital area', deliveryTime: '15-20 mins', baseFee: 30 },
  { id: '12', name: 'Sakoli Lake / Tourist Side', deliveryTime: '25-30 mins', baseFee: 35 },
];

export type City = string;

interface LocationState {
  city: City;
  stateName: string | null;
  pincode: string | null;
  zones: LocationZone[];
  serviceable: boolean | null;
  serviceabilityReason: string | null;
  selectedZone: LocationZone | null;
  fullAddress: string | null;
  shortName: string | null;
  coords: Coordinates | null;
  isLocating: boolean;
  locationRequestAttempted: boolean;
  locationError: string | null;
  setCity: (city: City) => void;
  setZone: (zone: LocationZone) => void;
  setCoords: (coords: Coordinates | null) => void;
  setDetectedAddress: (addr: DetectedAddress) => void;
  setLocationFromMap: (addr: DetectedAddress) => void;
  fetchZones: (city?: string) => Promise<void>;
  checkServiceability: (lat: number, lng: number) => Promise<boolean>;
  setManualPincode: (pincode: string) => Promise<boolean>;
  detectLiveLocation: (force?: boolean) => Promise<boolean>;
}

let hasRefreshedSessionGps = false;
let hasManualOverrideInSession = false;

/**
 * Resets per-session GPS/manual flags so a newly logged-in user gets a fresh live GPS fix.
 */
export function resetSessionLocationState(): void {
  hasRefreshedSessionGps = false;
  hasManualOverrideInSession = false;
}

function extractSixDigitPin(...candidates: (string | null | undefined)[]): string {
  for (const val of candidates) {
    const match = String(val || '').match(/\b(\d{6})\b/);
    if (match?.[1]) return match[1];
  }
  return '';
}

async function getReliablePositionAsync(): Promise<Location.LocationObject> {
  try {
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    if (!servicesEnabled) {
      throw new Error('Location services (GPS) are turned off. Please enable GPS or enter your pincode.');
    }
  } catch (err: any) {
    if (err?.message?.includes('turned off')) throw err;
  }

  try {
    return await Promise.race<Location.LocationObject>([
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.BestForNavigation,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('High-accuracy GPS fix timed out')), 12000)
      ),
    ]);
  } catch {
    try {
      return await Promise.race<Location.LocationObject>([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('GPS fix timed out')), 8000)
        ),
      ]);
    } catch (freshErr: any) {
      try {
        const lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: 60000,
        });
        if (lastKnown?.coords) return lastKnown;
      } catch {
        // Ignore lastKnown fallback failure
      }
      throw freshErr;
    }
  }
}

async function fetchLiveAddress(
  latitude: number,
  longitude: number,
  accuracyMeters?: number
): Promise<DetectedAddress> {
  let detectedCity = '';
  let state = '';
  let pincode = '';
  let localityPart = '';
  let roadPart = '';
  let displayName = '';

  // 1. Native Android/iOS Geocoder (reliable postalCode offline & on mobile networks)
  try {
    const nativeResults = await Location.reverseGeocodeAsync({ latitude, longitude });
    const first = nativeResults?.[0];
    if (first) {
      detectedCity = first.city || first.subregion || first.district || '';
      state = first.region || '';
      pincode = extractSixDigitPin(first.postalCode);
      roadPart = [first.streetNumber, first.street].filter(Boolean).join(' ').trim();
      localityPart = first.district || first.name || roadPart || '';
      const parts = [first.name, roadPart, first.district, detectedCity, state, pincode]
        .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx);
      if (parts.length > 0) {
        displayName = parts.join(', ');
      }
    }
  } catch (e) {
    console.warn('Native reverseGeocodeAsync error:', e);
  }

  // 2. High-zoom Nominatim enrichment for exact street/suburb/landmark & 6-digit postcode
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`,
      {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'TastifyyMobile/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const nomCity =
        addr.city || addr.town || addr.village || addr.municipality || addr.county || addr.state_district || '';
      const nomRoad = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
      const nomLocality =
        addr.neighbourhood || addr.suburb || addr.residential || addr.hamlet || nomRoad || '';
      detectedCity = detectedCity || nomCity;
      state = state || addr.state || '';
      pincode = extractSixDigitPin(addr.postcode, pincode, data.display_name);
      localityPart = nomLocality || localityPart;
      if (data.display_name) {
        displayName = data.display_name;
      }
    }
  } catch (e) {
    console.warn('Nominatim reverse geocode error:', e);
  }

  // 3. Secondary fallback: BigDataCloud
  if (!pincode || !detectedCity) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const res = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
        { signal: controller.signal }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        detectedCity = detectedCity || data.city || data.locality || '';
        state = state || data.principalSubdivision || '';
        pincode = pincode || extractSixDigitPin(data.postcode);
      }
    } catch (e) {
      console.warn('BigDataCloud reverse geocode error:', e);
    }
  }

  const finalCity = detectedCity || 'Sakoli';
  const short =
    localityPart && localityPart.toLowerCase() !== finalCity.toLowerCase()
      ? `${localityPart}, ${finalCity}`
      : finalCity;
  const fallbackDisplay = [short, state, pincode].filter(Boolean).join(', ') || 'Current Location';

  return {
    displayName: displayName || fallbackDisplay,
    shortName: short,
    city: finalCity,
    state: state || 'Maharashtra',
    pincode,
    latitude,
    longitude,
    ...(typeof accuracyMeters === 'number' && Number.isFinite(accuracyMeters)
      ? { accuracyMeters: Math.round(accuracyMeters) }
      : {}),
  };
}

/**
 * Reverse-geocodes an arbitrary map pin (latitude, longitude) into a full address + pincode.
 */
export async function reverseGeocodeCoords(
  latitude: number,
  longitude: number
): Promise<AddressLookupResult> {
  if (!isValidCoordPair(latitude, longitude)) {
    return { ok: false, error: 'Invalid map coordinates.' };
  }
  try {
    const address = await fetchLiveAddress(latitude, longitude);
    return { ok: true, address };
  } catch (error: any) {
    return { ok: false, error: error?.message || 'Failed to resolve map pin address.' };
  }
}

/**
 * Searches Indian addresses, landmarks, or pincodes for interactive map selection.
 */
export async function searchAddressSuggestions(query: string): Promise<DetectedAddress[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(trimmed)}&countrycodes=in&format=jsonv2&addressdetails=1&limit=5`,
      {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'TastifyyMobile/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    if (!res.ok) return [];

    const items = await res.json();
    if (!Array.isArray(items)) return [];

    return items
      .filter((item: any) => isValidCoordPair(item?.lat, item?.lon))
      .map((item: any) => {
        const addr = item.address || {};
        const city =
          addr.city || addr.town || addr.village || addr.municipality || addr.state_district || 'India';
        const locality =
          addr.neighbourhood || addr.suburb || addr.road || item.name || city;
        const shortName =
          locality && locality.toLowerCase() !== city.toLowerCase()
            ? `${locality}, ${city}`
            : city;
        return {
          displayName: item.display_name || shortName,
          shortName,
          city,
          state: addr.state || 'Maharashtra',
          pincode: extractSixDigitPin(addr.postcode, item.display_name),
          latitude: Number(item.lat),
          longitude: Number(item.lon),
        };
      });
  } catch {
    return [];
  }
}

export interface AddressLookupResult {
  ok: boolean;
  address?: DetectedAddress;
  error?: string;
}

/**
 * Detects the device's current GPS coordinates and reverse-geocodes them into an address.
 * Reusable across both customer delivery discovery and restaurant/partner location setup.
 */
export async function detectDeviceAddressViaGps(): Promise<AddressLookupResult> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return {
        ok: false,
        error: 'Location permission was denied. Enable it in Settings or enter your pincode.',
      };
    }

    const position = await getReliablePositionAsync();
    const { latitude, longitude, accuracy } = position.coords;
    const detected = await fetchLiveAddress(latitude, longitude, accuracy ?? undefined);
    const extractedPin = extractSixDigitPin(detected.pincode, detected.displayName);

    return {
      ok: true,
      address: {
        ...detected,
        pincode: extractedPin,
        state: detected.state || 'Maharashtra',
      },
    };
  } catch (error: any) {
    return {
      ok: false,
      error: error?.message || 'Failed to detect your live location.',
    };
  }
}

/**
 * Resolves a 6-digit Indian pincode into locality, city, state, and coordinates.
 */
export async function lookupAddressByPincode(
  rawPin: string,
  defaults?: { city?: string; state?: string; coords?: Coordinates | null }
): Promise<AddressLookupResult> {
  const pin = rawPin.replace(/\D/g, '').slice(0, 6);
  if (!/^\d{6}$/.test(pin)) {
    return { ok: false, error: 'Please enter a valid 6-digit pincode.' };
  }

  if (pin === '441802') {
    return {
      ok: true,
      address: {
        displayName: 'Sakoli, Maharashtra 441802',
        shortName: 'Sakoli',
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
        latitude: SAKOLI_COORDS.latitude,
        longitude: SAKOLI_COORDS.longitude,
      },
    };
  }

  let resolvedCity = defaults?.city || 'India';
  let resolvedState = defaults?.state || '';
  let resolvedCoords = defaults?.coords || null;
  let resolvedArea = '';

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const postalRes = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (postalRes.ok) {
      const payload = await postalRes.json();
      const postOffice = payload?.[0]?.PostOffice?.[0];
      if (postOffice) {
        resolvedArea = postOffice.Name || '';
        resolvedCity =
          postOffice.Block && postOffice.Block !== 'NA'
            ? postOffice.Block
            : postOffice.District || resolvedCity;
        resolvedState = postOffice.State || resolvedState;
      }
    }
  } catch {
    // Ignore transient postal API failures and fall back to Nominatim / defaults
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const geoRes = await fetch(
      `https://nominatim.openstreetmap.org/search?postalcode=${pin}&countrycodes=in&format=jsonv2&limit=1`,
      {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'TastifyyMobile/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);
    if (geoRes.ok) {
      const items = await geoRes.json();
      const first = items?.[0];
      if (first?.lat && first?.lon) {
        resolvedCoords = { latitude: Number(first.lat), longitude: Number(first.lon) };
      }
    }
  } catch {
    // Ignore transient Nominatim failures
  }

  const finalCoords = resolvedCoords || SAKOLI_COORDS;
  const shortLabel =
    resolvedArea && resolvedArea.toLowerCase() !== resolvedCity.toLowerCase()
      ? `${resolvedArea}, ${resolvedCity}`
      : resolvedCity;
  const display = [shortLabel, resolvedState, pin].filter(Boolean).join(', ');

  return {
    ok: true,
    address: {
      displayName: display,
      shortName: shortLabel,
      city: resolvedCity,
      state: resolvedState || 'Maharashtra',
      pincode: pin,
      latitude: finalCoords.latitude,
      longitude: finalCoords.longitude,
    },
  };
}

export const useLocationStore = create<LocationState>()(
  persist(
    (set, get) => ({
      city: 'Sakoli',
      stateName: 'Maharashtra',
      pincode: null,
      zones: DELIVERY_ZONES,
      serviceable: null,
      serviceabilityReason: null,
      selectedZone: null,
      fullAddress: null,
      shortName: null,
      coords: null,
      isLocating: false,
      locationRequestAttempted: false,
      locationError: null,

      setCity: (city: City) => set({ city }),
      fetchZones: async (cityName?: string) => {
        try {
          if (typeof fetch !== 'function') return;
          const { API_BASE_URL } = await import('../constants/config');
          const qs = cityName ? `?city=${encodeURIComponent(cityName)}` : '';
          const res = await fetch(`${API_BASE_URL}/customer/zones${qs}`);
          if (!res.ok) return;
          const json: any = await res.json();
          if (Array.isArray(json?.data) && json.data.length > 0) {
            set({
              zones: json.data.map((z: any) => ({
                id: String(z.id),
                name: String(z.name),
                deliveryTime: '20-30 mins',
                baseFee: Number(z.base_delivery_fee ?? 20),
                fullAddress: `${z.name}, ${z.city}, ${z.state}`,
              })),
            });
          }
        } catch {
          // Keep default DELIVERY_ZONES fallback
        }
      },
      checkServiceability: async (lat: number, lng: number) => {
        try {
          if (typeof fetch !== 'function') return true;
          const { API_BASE_URL } = await import('../constants/config');
          const res = await fetch(
            `${API_BASE_URL}/customer/serviceability?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
          );
          if (!res.ok) return true;
          const json: any = await res.json();
          const data = json?.data;
          if (data && typeof data.serviceable === 'boolean') {
            set({
              serviceable: data.serviceable,
              serviceabilityReason: data.reason || null,
            });
            return data.serviceable;
          }
        } catch {
          // Non-blocking fallback
        }
        return true;
      },
      setZone: (zone: LocationZone) => {
        hasManualOverrideInSession = true;
        set({
          selectedZone: zone,
          city: 'Sakoli',
          stateName: 'Maharashtra',
          pincode: '441802',
          coords: SAKOLI_COORDS,
          shortName: zone.name,
          fullAddress: zone.fullAddress || `${zone.name}, Sakoli, Maharashtra 441802`,
          serviceable: true,
          serviceabilityReason: null,
          locationError: null,
        });
      },
      setCoords: (coords: Coordinates | null) => set({ coords }),

      setDetectedAddress: (addr: DetectedAddress) => {
        const zone: LocationZone = {
          id: 'saved_or_gps',
          name: addr.shortName,
          fullAddress: addr.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };
        const extractedPin = extractSixDigitPin(addr.pincode, addr.displayName) || null;
        set({
          selectedZone: zone,
          fullAddress: addr.displayName,
          shortName: addr.shortName,
          city: addr.city,
          stateName: addr.state || 'Maharashtra',
          pincode: extractedPin,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          locationError: null,
        });
      },

      setLocationFromMap: (addr: DetectedAddress) => {
        hasManualOverrideInSession = true;
        const zone: LocationZone = {
          id: 'map_pin',
          name: addr.shortName,
          fullAddress: addr.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };
        const extractedPin = extractSixDigitPin(addr.pincode, addr.displayName) || null;
        set({
          selectedZone: zone,
          fullAddress: addr.displayName,
          shortName: addr.shortName,
          city: addr.city,
          stateName: addr.state || 'Maharashtra',
          pincode: extractedPin,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          locationError: null,
        });
      },

      setManualPincode: async (rawPin: string) => {
        const cleanCheck = rawPin.replace(/\D/g, '').slice(0, 6);
        if (!/^\d{6}$/.test(cleanCheck)) {
          set({ locationError: 'Please enter a valid 6-digit pincode.' });
          return false;
        }

        hasManualOverrideInSession = true;
        set({ isLocating: true, locationError: null });

        const result = await lookupAddressByPincode(cleanCheck, {
          city: get().city || 'India',
          state: get().stateName || '',
          coords: get().coords,
        });

        if (!result.ok || !result.address) {
          set({
            isLocating: false,
            locationError: result.error || 'Please enter a valid 6-digit pincode.',
          });
          return false;
        }

        const addr = result.address;
        const manualZone: LocationZone = {
          id: 'manual_pincode',
          name: addr.shortName,
          fullAddress: addr.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };

        set({
          selectedZone: manualZone,
          city: addr.city,
          stateName: addr.state || '',
          pincode: addr.pincode || cleanCheck,
          shortName: addr.shortName,
          fullAddress: addr.displayName,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          isLocating: false,
          locationError: null,
        });
        return true;
      },

      detectLiveLocation: async (force = false) => {
        const current = get();

        if (current.isLocating) return false;
        if (!force && hasManualOverrideInSession) return true;
        if (!force && hasRefreshedSessionGps && current.coords && current.pincode && (current.fullAddress || current.selectedZone)) {
          return true;
        }

        if (force) {
          hasManualOverrideInSession = false;
        }
        set({ isLocating: true, locationRequestAttempted: true, locationError: null });

        const result = await detectDeviceAddressViaGps();
        if (!result.ok || !result.address) {
          set({
            isLocating: false,
            locationError: result.error || 'Failed to detect your live location.',
          });
          return false;
        }

        const detected = result.address;
        const extractedPin = extractSixDigitPin(detected.pincode, detected.displayName) || null;
        hasRefreshedSessionGps = true;

        const gpsZone: LocationZone = {
          id: 'gps',
          name: detected.shortName,
          fullAddress: detected.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };

        set({
          selectedZone: gpsZone,
          fullAddress: detected.displayName,
          shortName: detected.shortName,
          coords: { latitude: detected.latitude, longitude: detected.longitude },
          city: detected.city,
          stateName: detected.state || 'Maharashtra',
          pincode: extractedPin,
          isLocating: false,
          locationError: null,
        });

        return true;
      },
    }),
    {
      name: 'tastifyy-location-storage',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        city: state.city,
        stateName: state.stateName,
        pincode: state.pincode,
        selectedZone: state.selectedZone,
        fullAddress: state.fullAddress,
        shortName: state.shortName,
        coords: state.coords,
        locationRequestAttempted: state.locationRequestAttempted,
      }),
    }
  )
);
