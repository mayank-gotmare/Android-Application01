import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import api from '../api/axios';
import {
  detectBrowserAddressViaGps,
  lookupIndianPincodeAddress,
  WEB_SAKOLI_COORDS,
  type WebCoordinates,
  type WebDetectedAddress,
} from '../lib/geocode';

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

export const SAKOLI_COORDS: WebCoordinates = WEB_SAKOLI_COORDS;

export type DetectedAddress = WebDetectedAddress;

function isUsableWebCoords(lat: unknown, lng: unknown): boolean {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) return false;
  return !(numLat === 0 && numLng === 0);
}

export function calculateWebDistanceKm(
  from: { latitude?: unknown; longitude?: unknown } | null | undefined,
  to: { latitude?: unknown; longitude?: unknown } | null | undefined
): number | null {
  if (!from || !to) return null;
  if (!isUsableWebCoords(from.latitude, from.longitude) || !isUsableWebCoords(to.latitude, to.longitude)) {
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
  return Number((6371 * 2 * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded))).toFixed(1));
}

export function findMatchingWebAddress<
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
    if (target.coords && isUsableWebCoords(addr.latitude, addr.longitude)) {
      const dist = calculateWebDistanceKm(target.coords, addr);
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
  fetchZones: (city?: string) => Promise<void>;
  checkServiceability: (lat: number, lng: number) => Promise<boolean>;
  setManualPincode: (rawPin: string) => Promise<boolean>;
  detectLiveLocation: (force?: boolean) => Promise<boolean>;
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
          const res = await api.get('/customer/zones', {
            params: cityName ? { city: cityName } : undefined,
          });
          const rows = res.data?.data as Array<{
            id: string;
            name: string;
            city: string;
            state: string;
            base_delivery_fee?: number | string;
          }> | undefined;
          if (Array.isArray(rows) && rows.length > 0) {
            const mapped: LocationZone[] = rows.map((z) => ({
              id: String(z.id),
              name: String(z.name),
              deliveryTime: '20-30 mins',
              baseFee: Number(z.base_delivery_fee ?? 20),
              fullAddress: `${z.name}, ${z.city}, ${z.state}`,
            }));
            set({ zones: mapped });
          }
        } catch {
          // Keep default DELIVERY_ZONES fallback
        }
      },
      checkServiceability: async (lat: number, lng: number) => {
        try {
          const res = await api.get('/customer/serviceability', { params: { lat, lng } });
          const data = res.data?.data;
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
      setZone: (zone: LocationZone) =>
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
        }),
      setCoords: (coords: Coordinates | null) => set({ coords }),

      setDetectedAddress: (addr: DetectedAddress) => {
        const zone: LocationZone = {
          id: 'saved_or_gps',
          name: addr.shortName,
          fullAddress: addr.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };
        set({
          selectedZone: zone,
          fullAddress: addr.displayName,
          shortName: addr.shortName,
          city: addr.city,
          stateName: addr.state || 'Maharashtra',
          pincode: addr.pincode || null,
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          locationError: null,
        });
        void get().checkServiceability(addr.latitude, addr.longitude);
      },

      setManualPincode: async (rawPin: string) => {
        const cleanPin = rawPin.replace(/\D/g, '').slice(0, 6);
        if (!/^\d{6}$/.test(cleanPin)) {
          set({ locationError: 'Please enter a valid 6-digit Indian pincode.' });
          return false;
        }
        set({ isLocating: true, locationError: null });
        const result = await lookupIndianPincodeAddress(cleanPin);
        if (!result.ok || !result.address) {
          set({
            isLocating: false,
            locationError: result.error || 'Could not resolve this pincode.',
          });
          return false;
        }
        const addr = result.address;
        const zone: LocationZone = {
          id: 'manual_pincode',
          name: addr.shortName,
          fullAddress: addr.displayName,
          deliveryTime: '20-30 mins',
          baseFee: 30,
        };
        set({
          selectedZone: zone,
          city: addr.city,
          stateName: addr.state || 'Maharashtra',
          pincode: addr.pincode || cleanPin,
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

        // Prevent concurrent requests
        if (current.isLocating) return false;
        if (!force && (current.coords || current.fullAddress || current.selectedZone)) return true;
        if (!force && current.locationRequestAttempted) return false;

        set({ isLocating: true, locationRequestAttempted: true, locationError: null });

        const result = await detectBrowserAddressViaGps();
        if (result.ok && result.address) {
          const detected = result.address;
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
            pincode: detected.pincode || null,
            isLocating: false,
            locationError: null,
          });

          return true;
        }

        set({
          isLocating: false,
          locationError: result.error || 'Failed to detect your live location.',
        });
        return false;
      },
    }),
    {
      name: 'tastifyy-location',
      storage: createJSONStorage(() => localStorage),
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
