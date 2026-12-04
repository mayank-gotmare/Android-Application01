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
//# sourceMappingURL=coordinates.d.ts.map