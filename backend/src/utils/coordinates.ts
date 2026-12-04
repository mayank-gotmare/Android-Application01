export interface ParsedCoordinatesResult {
  valid: boolean;
  latitude?: number;
  longitude?: number;
  message?: string;
}

/**
 * Validates optional geographic coordinates supplied as numbers or numeric strings.
 */
export function parseOptionalCoordinates(rawLat: unknown, rawLng: unknown): ParsedCoordinatesResult {
  let latitude: number | undefined;
  if (rawLat !== undefined && rawLat !== null && rawLat !== '') {
    latitude = Number(rawLat);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      return { valid: false, message: 'Valid latitude (-90 to 90) is required' };
    }
  }

  let longitude: number | undefined;
  if (rawLng !== undefined && rawLng !== null && rawLng !== '') {
    longitude = Number(rawLng);
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return { valid: false, message: 'Valid longitude (-180 to 180) is required' };
    }
  }

  return { valid: true, latitude, longitude };
}

function isUsableCoordinatePair(lat: unknown, lng: unknown): boolean {
  const numLat = Number(lat);
  const numLng = Number(lng);
  if (!Number.isFinite(numLat) || !Number.isFinite(numLng)) return false;
  if (numLat < -90 || numLat > 90 || numLng < -180 || numLng > 180) return false;
  // Treat (0, 0) placeholder coordinates as unset
  if (numLat === 0 && numLng === 0) return false;
  return true;
}

/**
 * Computes rounded Haversine great-circle distance (in km) between two coordinates.
 */
export function calculateDistanceKm(
  fromLat: unknown,
  fromLng: unknown,
  toLat: unknown,
  toLng: unknown
): number | null {
  if (!isUsableCoordinatePair(fromLat, fromLng) || !isUsableCoordinatePair(toLat, toLng)) {
    return null;
  }

  const lat1 = Number(fromLat);
  const lng1 = Number(fromLng);
  const lat2 = Number(toLat);
  const lng2 = Number(toLng);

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
