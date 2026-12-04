import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import {
  detectBrowserAddressViaGps,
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

export const useLocationStore = create<LocationState>()(
  persist(
    (set, get) => ({
      city: 'Sakoli',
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
          city: 'Sakoli',
          coords: SAKOLI_COORDS,
          shortName: zone.name,
          fullAddress: zone.fullAddress || `${zone.name}, Sakoli 441802`,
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
          coords: { latitude: addr.latitude, longitude: addr.longitude },
          locationError: null,
        });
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
        selectedZone: state.selectedZone,
        fullAddress: state.fullAddress,
        shortName: state.shortName,
        coords: state.coords,
        locationRequestAttempted: state.locationRequestAttempted,
      }),
    }
  )
);
