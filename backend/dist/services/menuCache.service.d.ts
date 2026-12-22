export interface VersionedMenuPayload {
    restaurant: any;
    menu: any[];
    addons: any[];
    menu_version: number;
    cache_hit?: boolean;
}
/**
 * Builds and caches an immutable menu blob `menu:{restaurantId}:v{version}` +
 * live `stock:{restaurantId}` Redis hash from PostgreSQL.
 */
export declare function buildAndCacheMenu(restaurantId: string): Promise<VersionedMenuPayload | null>;
/**
 * Reads versioned menu from Redis (`menu:ver:{id}` -> `menu:{id}:v{ver}`), overlays
 * real-time `stock:{id}` hash, and falls back to PostgreSQL on cache miss.
 */
export declare function getVersionedMenu(restaurantId: string, targetLat?: number, targetLng?: number): Promise<VersionedMenuPayload | null>;
/**
 * Increments `restaurant.menu_version`, emits `menu.updated` outbox event,
 * and refreshes the immutable Redis menu blob + stock hash.
 */
export declare function bumpMenuVersionAndRefresh(restaurantId: string, reason?: string): Promise<number | null>;
/**
 * Syncs stock delta into `stock:{restaurantId}` Redis hash after order checkout or cancellation.
 */
export declare function adjustStockHash(restaurantId: string, deltas: Array<{
    menu_item_id: string;
    delta: number;
}>): Promise<void>;
/**
 * Parses CSV lines and imports menu items for a restaurant, updating BulkImportJob progress.
 */
export declare function processBulkImportCsv(params: {
    restaurantId: string;
    csvContent: string;
    jobId?: string;
}): Promise<{
    totalRows: number;
    created: any[];
    failed: {
        row: number;
        reason: string;
    }[];
}>;
//# sourceMappingURL=menuCache.service.d.ts.map