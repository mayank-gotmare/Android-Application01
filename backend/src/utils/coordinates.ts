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
