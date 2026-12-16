import type { Request, Response } from 'express';
/**
 * GET /api/search
 * CQRS-backed restaurant & dish search with fuzzy typo tolerance, geo filtering,
 * live open/busy overlays, Redis query cache, and cursor pagination.
 */
export declare const searchDiscovery: (req: Request, res: Response) => Promise<void>;
/**
 * GET /api/search/autocomplete
 * Fast prefix suggestions cached by city & query prefix.
 */
export declare const searchAutocomplete: (req: Request, res: Response) => Promise<void>;
/**
 * GET /api/customer/feed
 * Geohash-cached Home Feed returning curated discovery collections + nearby restaurants.
 */
export declare const getHomeFeed: (req: Request, res: Response) => Promise<void>;
//# sourceMappingURL=search.controller.d.ts.map