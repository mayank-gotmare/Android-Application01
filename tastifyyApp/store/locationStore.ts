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
  googleMapUrl?: string;
}

export const DEFAULT_INDIA_COORDS: Coordinates = {
  latitude: 21.1458,
  longitude: 79.0882,
};

export const SAKOLI_COORDS: Coordinates = {
  latitude: 21.0833,
  longitude: 79.9833,
};

export function buildGoogleMapsPinUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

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
 * Formats precise meter/km distance labels for saved, nearby, and recent location lists (e.g. "0 m", "244 m", "1.4 km").
 */
export function formatExactDistance(
  from: { latitude?: unknown; longitude?: unknown } | null | undefined,
  to: { latitude?: unknown; longitude?: unknown } | null | undefined
): string | null {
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
  const meters = Math.round(6371000 * 2 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded)));
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

export interface NearbyPlace {
  id: string;
  name: string;
  subtitle: string;
  city: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  distanceLabel: string;
}

/**
 * Queries real nearby landmarks/streets/apartments around the user's coordinates via OpenStreetMap Overpass.
 */
export async function fetchNearbyLocations(
  latitude: number,
  longitude: number
): Promise<NearbyPlace[]> {
  if (!isValidCoordPair(latitude, longitude)) return [];

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const computeMeters = (lat2: number, lng2: number) => {
    const dLat = toRad(lat2 - latitude);
    const dLng = toRad(lng2 - longitude);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(latitude)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
    return Math.round(6371000 * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(Math.max(0, 1 - a))));
  };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5500);
    const overpassQuery = `[out:json][timeout:5];(node(around:650,${latitude},${longitude})["name"];way(around:650,${latitude},${longitude})["name"];);out center 18;`;
    const res = await fetch(
      `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(overpassQuery)}`,
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const elements = Array.isArray(data?.elements) ? data.elements : [];
      const seen = new Set<string>();
      const items: NearbyPlace[] = [];

      for (const el of elements) {
        const tags = el?.tags || {};
        const name = String(tags.name || '').trim();
        const lat = Number(el?.lat ?? el?.center?.lat);
        const lng = Number(el?.lon ?? el?.center?.lon);
        if (!name || !isValidCoordPair(lat, lng)) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const meters = computeMeters(lat, lng);
        const subtitleParts = [
          tags['addr:street'] || tags['addr:suburb'] || tags['addr:neighbourhood'],
          tags['addr:city'] || tags['addr:district'],
          tags['addr:state'],
        ].filter(Boolean);

        items.push({
          id: String(el.id || `${lat}-${lng}`),
          name,
          subtitle: subtitleParts.join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
          city: String(tags['addr:city'] || tags['addr:district'] || ''),
          state: String(tags['addr:state'] || ''),
          pincode: extractSixDigitPin(tags['addr:postcode']),
          latitude: lat,
          longitude: lng,
          distanceMeters: meters,
          distanceLabel: meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1)} km`,
        });
      }

      if (items.length > 0) {
        return items.sort((a, b) => a.distanceMeters - b.distanceMeters).slice(0, 5);
      }
    }
  } catch {
    // Fall back silently
  }

  return [];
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
  googleMapUrl: string | null;
  recentLocations: DetectedAddress[];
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

  const finalCity = detectedCity || 'Current Location';
  const short =
    localityPart && localityPart.toLowerCase() !== finalCity.toLowerCase()
      ? `${localityPart}, ${finalCity}`
      : finalCity;
  const fallbackDisplay = [short, state, pincode].filter(Boolean).join(', ') || 'Current Location';

  return {
    displayName: displayName || fallbackDisplay,
    shortName: short,
    city: finalCity,
    state: state || '',
    pincode,
    latitude,
    longitude,
    googleMapUrl: buildGoogleMapsPinUrl(latitude, longitude),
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

/**
 * Extracts latitude/longitude from a Google Maps URL (including @lat,lng, ?q=lat,lng, !3dlat!4dlng, or short links).
 */
export async function parseGoogleMapsUrl(
  rawUrl: string
): Promise<{ ok: boolean; latitude?: number; longitude?: number; googleMapUrl?: string; error?: string }> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please paste a Google Maps URL.' };
  }

  const extractCoordsFromText = (text: string): { latitude: number; longitude: number } | null => {
    const patterns = [
      /@(-?\d+\.\d+),(-?\d+\.\d+)/,
      /[?&](?:q|query|ll)=(-?\d+\.\d+),(-?\d+\.\d+)/,
      /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
      /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/,
    ];
    for (const regex of patterns) {
      const match = text.match(regex);
      if (match?.[1] && match?.[2]) {
        const lat = Number(match[1]);
        const lng = Number(match[2]);
        if (isValidCoordPair(lat, lng)) {
          return { latitude: lat, longitude: lng };
        }
      }
    }
    return null;
  };

  let direct = extractCoordsFromText(trimmed);
  if (direct) {
    return { ok: true, ...direct, googleMapUrl: trimmed };
  }

  // Attempt to resolve shortened Google Maps links (maps.app.goo.gl / goo.gl/maps)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(trimmed, { method: 'GET', redirect: 'follow', signal: controller.signal });
      clearTimeout(timeoutId);
      const resolvedUrl = res.url || '';
      direct = extractCoordsFromText(resolvedUrl);
      if (direct) {
        return { ok: true, ...direct, googleMapUrl: trimmed };
      }
    } catch {
      // Ignore redirect resolution failure and report below
    }
  }

  return {
    ok: false,
    error: 'Could not extract coordinates from this Google Maps link. Try copying the full URL or dropping a pin on the map.',
  };
}

/**
 * Resolves a pasted Google Maps URL into coordinates + reverse-geocoded address & pincode.
 */
export async function resolveGoogleMapAddress(rawUrl: string): Promise<AddressLookupResult> {
  const parsed = await parseGoogleMapsUrl(rawUrl);
  if (!parsed.ok || typeof parsed.latitude !== 'number' || typeof parsed.longitude !== 'number') {
    return { ok: false, error: parsed.error || 'Invalid Google Maps URL.' };
  }

  const geo = await reverseGeocodeCoords(parsed.latitude, parsed.longitude);
  if (!geo.ok || !geo.address) {
    return {
      ok: true,
      address: {
        displayName: `${parsed.latitude.toFixed(5)}, ${parsed.longitude.toFixed(5)}`,
        shortName: 'Pinned Location',
        city: 'Current Location',
        state: '',
        pincode: '',
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        googleMapUrl: parsed.googleMapUrl,
      },
    };
  }

  return {
    ok: true,
    address: {
      ...geo.address,
      googleMapUrl: parsed.googleMapUrl || geo.address.googleMapUrl,
    },
  };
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
        state: detected.state || '',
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

  let resolvedCity = defaults?.city || (pin === '441802' ? 'Sakoli' : 'India');
  let resolvedState = defaults?.state || (pin === '441802' ? 'Maharashtra' : '');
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

  for (const queryUrl of [
    `https://nominatim.openstreetmap.org/search?postalcode=${pin}&countrycodes=in&format=jsonv2&limit=1`,
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(`${pin}, India`)}&countrycodes=in&format=jsonv2&limit=1`,
  ]) {
    if (resolvedCoords) break;
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const geoRes = await fetch(queryUrl, {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'TastifyyMobile/1.0' },
        signal: controller.signal,
      });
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
  }

  const finalCoords = resolvedCoords || (pin === '441802' ? SAKOLI_COORDS : DEFAULT_INDIA_COORDS);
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
      state: resolvedState,
      pincode: pin,
      latitude: finalCoords.latitude,
      longitude: finalCoords.longitude,
      googleMapUrl: buildGoogleMapsPinUrl(finalCoords.latitude, finalCoords.longitude),
    },
  };
}

export const useLocationStore = create<LocationState>()(
  persist(
    (set, get) => ({
      city: '',
      stateName: null,
      pincode: null,
      zones: [],
      serviceable: null,
      serviceabilityReason: null,
      selectedZone: null,
      fullAddress: null,
      shortName: null,
      coords: null,
      googleMapUrl: null,
      recentLocations: [],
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
        const enrichedAddr: DetectedAddress = {
          ...addr,
          pincode: extractedPin || '',
          googleMapUrl: addr.googleMapUrl || buildGoogleMapsPinUrl(addr.latitude, addr.longitude),
        };
        const prevRecent = get().recentLocations || [];
        const nextRecent = [
          enrichedAddr,
          ...prevRecent.filter(
            (r) =>
              r.displayName.toLowerCase() !== enrichedAddr.displayName.toLowerCase() &&
              !(Math.abs(r.latitude - enrichedAddr.latitude) < 0.0005 && Math.abs(r.longitude - enrichedAddr.longitude) < 0.0005)
          ),
        ].slice(0, 5);
        set({
          selectedZone: zone,
          fullAddress: addr.displayName,
          shortName: addr.shortName,
          city: addr.city,
          stateName: addr.state || '',
          pincode: extractedPin,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          googleMapUrl: enrichedAddr.googleMapUrl || null,
          recentLocations: nextRecent,
          locationError: null,
        });
        if (addr.city) void get().fetchZones(addr.city);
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
        const enrichedAddr: DetectedAddress = {
          ...addr,
          pincode: extractedPin || '',
          googleMapUrl: addr.googleMapUrl || buildGoogleMapsPinUrl(addr.latitude, addr.longitude),
        };
        const prevRecent = get().recentLocations || [];
        const nextRecent = [
          enrichedAddr,
          ...prevRecent.filter(
            (r) =>
              r.displayName.toLowerCase() !== enrichedAddr.displayName.toLowerCase() &&
              !(Math.abs(r.latitude - enrichedAddr.latitude) < 0.0005 && Math.abs(r.longitude - enrichedAddr.longitude) < 0.0005)
          ),
        ].slice(0, 5);
        set({
          selectedZone: zone,
          fullAddress: addr.displayName,
          shortName: addr.shortName,
          city: addr.city,
          stateName: addr.state || '',
          pincode: extractedPin,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          googleMapUrl: enrichedAddr.googleMapUrl || null,
          recentLocations: nextRecent,
          locationError: null,
        });
        if (addr.city) void get().fetchZones(addr.city);
        void get().checkServiceability(addr.latitude, addr.longitude);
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
          googleMapUrl: detected.googleMapUrl || buildGoogleMapsPinUrl(detected.latitude, detected.longitude),
          city: detected.city,
          stateName: detected.state || '',
          pincode: extractedPin,
          isLocating: false,
          locationError: null,
        });

        if (detected.city) void get().fetchZones(detected.city);
        void get().checkServiceability(detected.latitude, detected.longitude);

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
        googleMapUrl: state.googleMapUrl,
        recentLocations: state.recentLocations,
        locationRequestAttempted: state.locationRequestAttempted,
      }),
    }
  )
);
