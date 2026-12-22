export interface RestaurantFeatures {
    rolling_prep_p50: number;
    active_order_count: number;
    acceptance_rate: number;
}
export interface ZoneFeatures {
    avg_speed_kmph: number;
    traffic_factor: number;
    weather_code: string;
}
export declare function updateRestaurantFeatures(restaurantId: string, patch: Partial<RestaurantFeatures>): Promise<RestaurantFeatures>;
export declare function getRestaurantFeatures(restaurantId: string): Promise<RestaurantFeatures>;
export declare function updateZoneFeatures(zoneId: string, patch: Partial<ZoneFeatures>): Promise<ZoneFeatures>;
export declare function getZoneFeatures(zoneId?: string | null): Promise<ZoneFeatures>;
export declare function computeTravelEtaMinutes(distanceKm: number | null, avgSpeedKmph?: number, trafficFactor?: number): number;
export interface BatchEtaResult {
    restaurant_id: string;
    eta_mins: number;
    eta_range: string;
    distance_km: number | null;
}
/**
 * Predicts decomposed ETAs (`confirm + prep + travel + last_mile`) for a batch of restaurants
 * using the Redis Online Feature Store (`features:rest:*`, `features:zone:*`).
 */
export declare function predictBatchEta(restaurants: Array<{
    id: string;
    latitude?: number | null;
    longitude?: number | null;
    avg_preparation_time_mins?: number | null;
    zone_id?: string | null;
}>, userLat?: number | null, userLng?: number | null): Promise<Map<string, BatchEtaResult>>;
/**
 * Predicts decomposed ETA for a single order (checkout promised ETA or live tracking ETA),
 * incorporating live rider coordinates from Redis when available.
 */
export declare function predictOrderEta(orderId: string): Promise<{
    order_id: string;
    live_eta_mins: number;
    components: {
        prep_remaining_mins: number;
        rider_to_rest_mins: number;
        rest_to_cust_mins: number;
        last_mile_mins: number;
    };
} | null>;
//# sourceMappingURL=eta.service.d.ts.map