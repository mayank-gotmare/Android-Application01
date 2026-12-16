export interface ZoneSurgeState {
    zone_id: string;
    demand_supply_ratio: number;
    surge_fee: number;
    radius_km: number;
    rider_bonus: number;
    kitchen_throttle: boolean;
    updated_at: string;
}
/**
 * Computes and caches `zone_state:{zoneId}` in Redis based on live demand/supply ratio.
 */
export declare function computeZoneSurgeState(params: {
    zoneId: string;
    activeOrders: number;
    onlineRiders: number;
    avgAssignLatencySecs?: number;
}): Promise<ZoneSurgeState>;
export declare function getZoneSurgeState(zoneId: string): Promise<ZoneSurgeState | null>;
//# sourceMappingURL=surge.service.d.ts.map