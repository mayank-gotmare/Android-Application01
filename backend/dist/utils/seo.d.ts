export interface SitemapRestaurant {
    id: string;
    name: string;
    city: string;
    updated_at: Date;
}
export declare const SITEMAP_SHARD_SIZE = 10000;
export declare function restaurantSeoPath(name: string, id: string): string;
export declare function escapeXml(value: string): string;
export declare function escapeHtml(value: string): string;
export declare function getStaticSitemapPaths(includeSakoli: boolean): string[];
export declare function buildSitemapXml(restaurants: readonly SitemapRestaurant[]): string;
export declare function buildStaticSitemapXml(includeSakoli: boolean): string;
export declare function buildRestaurantsSitemapXml(restaurants: readonly SitemapRestaurant[]): string;
export declare function buildSitemapIndexXml(restaurantShardCount: number): string;
//# sourceMappingURL=seo.d.ts.map