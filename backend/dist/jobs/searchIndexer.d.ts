export interface SearchDishDoc {
    item_id: string;
    name: string;
    description: string | null;
    price: number;
    is_veg: boolean;
    is_bestseller: boolean;
    image_url: string | null;
}
export interface SearchRestaurantDoc {
    restaurant_id: string;
    name: string;
    city: string;
    pincode: string;
    area: string | null;
    geohash: string;
    zone_id: string | null;
    location: {
        lat: number;
        lon: number;
    };
    is_pure_veg: boolean;
    cuisines: string[];
    avg_rating: number;
    rating_count: number;
    avg_prep_time_mins: number;
    is_open: boolean;
    busy_mode: boolean;
    status: string;
    approval_status: string;
    account_status: string;
    visibility_status: string;
    logo_url: string | null;
    cover_image_url: string | null;
    dishes: SearchDishDoc[];
    updated_at: string;
}
export declare function buildSearchDocFromRow(r: any): SearchRestaurantDoc;
/**
 * Updates only fast-changing live flags (`is_open`, `busy_mode`, `prep_time_override`)
 * in Redis so search and feeds reflect changes in <1s without full re-indexing.
 */
export declare function updateLiveRestaurantFlags(restaurantId: string, flags: {
    is_open?: boolean;
    busy_mode?: boolean;
    prep_time_override?: number | null;
}): Promise<void>;
export declare function getLiveRestaurantFlags(restaurantId: string): Promise<{
    is_open?: boolean;
    busy_mode?: boolean;
    prep_time_override?: number | null;
} | null>;
export declare function indexRestaurantById(restaurantId: string): Promise<SearchRestaurantDoc | null>;
export declare function rebuildSearchIndex(): Promise<SearchRestaurantDoc[]>;
export declare function loadIndexedRestaurants(): Promise<SearchRestaurantDoc[]>;
//# sourceMappingURL=searchIndexer.d.ts.map