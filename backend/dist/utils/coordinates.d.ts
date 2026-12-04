export interface ParsedCoordinatesResult {
    valid: boolean;
    latitude?: number;
    longitude?: number;
    message?: string;
}
/**
 * Validates optional geographic coordinates supplied as numbers or numeric strings.
 */
export declare function parseOptionalCoordinates(rawLat: unknown, rawLng: unknown): ParsedCoordinatesResult;
/**
 * Computes rounded Haversine great-circle distance (in km) between two coordinates.
 */
export declare function calculateDistanceKm(fromLat: unknown, fromLng: unknown, toLat: unknown, toLng: unknown): number | null;
//# sourceMappingURL=coordinates.d.ts.map