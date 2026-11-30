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
}

export const SAKOLI_COORDS: Coordinates = {
  latitude: 21.0833,
  longitude: 79.9833,
};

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
  detectLiveLocation: (force?: boolean) => Promise<boolean>;
}

async function fetchLiveAddress(latitude: number, longitude: number): Promise<DetectedAddress> {
  // 1. Try Nominatim reverse geocode
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`,
      {
        headers: { 'Accept-Language': 'en', 'User-Agent': 'TastifyyMobile/1.0' },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const addr = data.address || {};
      const detectedCity =
        addr.city || addr.town || addr.village || addr.county || addr.state_district || 'Nagpur';
      const localityPart = addr.suburb || addr.neighbourhood || addr.road || '';
      const short =
        localityPart && localityPart !== detectedCity
          ? `${localityPart}, ${detectedCity}`
          : detectedCity;

      return {
        displayName:
          data.display_name || `${short}, ${addr.state || ''} ${addr.postcode || ''}`.trim(),
        shortName: short,
        city: detectedCity,
        state: addr.state || '',
        pincode: addr.postcode || '',
        latitude,
        longitude,
      };
    }
  } catch (e) {
    console.warn('Nominatim reverse geocode error:', e);
  }

  // 2. Fallback: BigDataCloud free client reverse geocoding
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const detectedCity = data.city || data.locality || 'Nagpur';
      const state = data.principalSubdivision || '';
      return {
        displayName: `${detectedCity}, ${state}`.trim(),
        shortName: detectedCity,
        city: detectedCity,
        state,
        pincode: data.postcode || '',
        latitude,
        longitude,
      };
    }
  } catch (e) {
    console.warn('BigDataCloud reverse geocode error:', e);
  }

  return {
    displayName: 'Current Location',
    shortName: 'Current Location',
    city: 'Sakoli',
    latitude,
    longitude,
  };
}

export const useLocationStore = create<LocationState>()(
  persist(
    (set, get) => ({
      city: 'Sakoli',
      stateName: 'Maharashtra',
      pincode: null,
      selectedZone: null,
      fullAddress: null,
      shortName: null,
      coords: null,
      isLocating: false,
      locationRequestAttempted: false,
      locationError: null,

      setCity: (city: City) => set({ city }),
      setZone: (zone: LocationZone) =>
        set({
          selectedZone: zone,
          shortName: zone.name,
          fullAddress: zone.fullAddress || zone.name,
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
        const extractedPin = addr.pincode || addr.displayName.match(/\b\d{6}\b/)?.[0] || null;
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

      detectLiveLocation: async (force = false) => {
        const current = get();

        if (current.isLocating) return false;
        if (!force && (current.coords && (current.fullAddress || current.selectedZone))) return true;

        set({ isLocating: true, locationRequestAttempted: true, locationError: null });

        try {
          const { status } = await Location.requestForegroundPermissionsAsync();
          if (status !== 'granted') {
            set({
              isLocating: false,
              locationError: 'Permission to access location was denied.',
            });
            return false;
          }

          const position = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          const { latitude, longitude } = position.coords;

          const detected = await fetchLiveAddress(latitude, longitude);
          const extractedPin = detected.pincode || detected.displayName.match(/\b\d{6}\b/)?.[0] || null;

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
            coords: { latitude, longitude },
            city: detected.city,
            stateName: detected.state || 'Maharashtra',
            pincode: extractedPin,
            isLocating: false,
            locationError: null,
          });

          return true;
        } catch (error: any) {
          const errorMessage = error?.message || 'Failed to detect your live location.';
          set({
            isLocating: false,
            locationError: errorMessage,
          });
          return false;
        }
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
