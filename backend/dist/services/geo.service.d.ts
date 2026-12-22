export interface ZoneSummary {
    id: string;
    city: string;
    state: string;
    name: string;
    geohash: string;
    center_lat: number;
    center_lng: number;
    is_active: boolean;
    base_delivery_fee: number;
    max_radius_km: number;
    surge_multiplier: number;
    polygon_geojson: unknown;
}
/**
 * Fallback Sakoli zone metadata used when `delivery_zones` table has no rows yet
 * (preserves zero-config startup while allowing dynamic DB/Admin overrides).
 */
export declare const DEFAULT_SAKOLI_ZONES: ZoneSummary[];
/**
 * Pure TypeScript base-32 Geohash encoder (precision 1..12, default 6 ≈ 1.2km x 0.6km cell).
 */
export declare function computeGeohash(lat: number, lng: number, precision?: number): string;
/**
 * Returns the target geohash plus its 8 neighboring cells to avoid boundary edge misses.
 */
export declare function getGeohashNeighborhood(lat: number, lng: number, precision?: number): string[];
/**
 * Ray-casting point-in-polygon check supporting GeoJSON Polygon `{ coordinates: [[[lng, lat], ...]] }`
 * or a plain ring array `[[lng, lat], ...]`.
 */
export declare function isPointInPolygon(lat: number, lng: number, polygonGeoJson: unknown): boolean;
export declare function listActiveZones(city?: string): Promise<ZoneSummary[]>;
export declare function invalidateZoneCache(): Promise<void>;
export interface ServiceabilityResult {
    serviceable: boolean;
    geohash: string;
    zone: ZoneSummary | null;
    distance_km: number | null;
    reason?: string;
}
/**
 * Resolves whether `(lat, lng)` falls inside an active polygon delivery zone
 * or within a zone's configured service radius.
 */
export declare function resolveZoneForCoordinates(lat: number, lng: number): Promise<ServiceabilityResult>;
export interface ReverseGeocodeResult {
    address_line: string;
    area: string;
    city: string;
    state: string;
    pincode: string;
    geohash: string;
    cached: boolean;
}
/**
 * Reverse-geocodes coordinates with a 24h Redis cache keyed by 5-decimal coordinate rounding (~1m).
 */
export declare function reverseGeocodeCached(lat: number, lng: number): Promise<ReverseGeocodeResult>;
//# sourceMappingURL=geo.service.d.ts.map