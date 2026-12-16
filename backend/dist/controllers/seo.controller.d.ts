import type { Request, Response } from 'express';
export declare const getSitemap: (req: Request, res: Response) => Promise<void>;
export declare const getStaticSitemap: (_req: Request, res: Response) => Promise<void>;
export declare const getRestaurantsSitemapShard: (req: Request, res: Response) => Promise<void>;
/**
 * GET /api/seo/prerender?path=/restaurant/<slug--id>
 * Serves crawler-friendly HTML with populated title, description, canonical link, and JSON-LD
 * without requiring client-side JavaScript execution.
 */
export declare const prerenderSeoHtml: (req: Request, res: Response) => Promise<void>;
//# sourceMappingURL=seo.controller.d.ts.map