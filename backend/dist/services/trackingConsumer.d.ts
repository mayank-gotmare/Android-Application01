export interface LocationPing {
    lat: number;
    lng: number;
    speed?: number;
    bearing?: number;
    accuracy?: number;
    ts?: number;
}
export interface RiderLocState {
    lat: number;
    lng: number;
    speed: number;
    bearing: number;
    accuracy: number;
    ts: number;
    zone_id: string;
}
export interface ActiveOrderContext {
    order_id: string;
    customer_id: string;
    drop_lat?: number;
    drop_lng?: number;
}
export declare function setRiderActiveOrder(riderId: string, context: ActiveOrderContext): Promise<void>;
export declare function clearRiderActiveOrder(riderId: string, orderId?: string): Promise<void>;
export declare function getOrderLiveLocation(orderId: string): Promise<(RiderLocState & {
    rider_id: string;
    live_eta_mins?: number;
}) | null>;
/**
 * High-throughput GPS ingestion consumer:
 * 1. Filters noisy pings (`accuracy > 100m`) and impossible jumps (`> 120 km/h`).
 * 2. Updates `GEOADD riders:{zoneId}` and `rider:loc:{riderId}` in Redis (zero PostgreSQL writes).
 * 3. Fans out `rider_location_update` to active order customers via Socket.IO.
 */
export declare function ingestRiderLocationBatch(params: {
    riderId: string;
    zoneId?: string;
    pings: LocationPing[];
}): Promise<{
    accepted: number;
    rejected: number;
    latest: RiderLocState | null;
}>;
//# sourceMappingURL=trackingConsumer.d.ts.map