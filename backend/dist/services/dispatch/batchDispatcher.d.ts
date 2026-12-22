export interface MatchCostInput {
    travelTimeToRestMins: number;
    riderArrivalMins: number;
    foodReadyMins: number;
    riderIdleMins: number;
    acceptanceRate: number;
    isStackedMatch?: boolean;
}
/**
 * Weighted bipartite matching cost function:
 * Lower cost = better match.
 */
export declare function computeMatchCost(input: MatchCostInput): number;
/**
 * Checks whether a candidate order can be stacked onto a rider already carrying an active order:
 * - Same restaurant or within 500m (`0.5 km`)
 * - Combined dropoff detour ETA penalty < 8 mins
 */
export declare function canStackOrderOnRider(params: {
    existingRestLat: number;
    existingRestLng: number;
    existingDropLat: number;
    existingDropLng: number;
    candidateRestLat: number;
    candidateRestLng: number;
    candidateDropLat: number;
    candidateDropLng: number;
    maxRestDistanceKm?: number;
    maxEtaPenaltyMins?: number;
}): {
    stackable: boolean;
    etaPenaltyMins: number;
    restDistanceKm: number;
};
export declare function acquireRiderOfferLock(riderId: string, orderId: string): Promise<boolean>;
export declare function releaseRiderOfferLock(riderId: string): Promise<void>;
/**
 * Schedules Just-In-Time dispatch for an accepted order inside `dispatch:queue:{zoneId}`.
 */
export declare function scheduleJitDispatch(params: {
    orderId: string;
    zoneId?: string | null;
    prepTimeMins?: number;
    immediate?: boolean;
}): Promise<number>;
/**
 * Runs one zone-sharded 5s batch matching pass:
 * 1. Fetches due orders from `dispatch:queue:{zoneId}`.
 * 2. Searches nearby riders via `Redis GEOSEARCH` (`riders:{zoneId}`).
 * 3. Solves greedy min-cost bipartite assignment with atomic `rider:lock:{id}` exclusivity.
 */
export declare function runZoneBatchDispatch(zoneId?: string, radiusKm?: number): Promise<{
    matched: Array<{
        orderId: string;
        riderId: string;
        cost: number;
    }>;
    unmatched: string[];
}>;
//# sourceMappingURL=batchDispatcher.d.ts.map