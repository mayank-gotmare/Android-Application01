import type { Request, Response, NextFunction } from 'express';
/**
 * Priority Load Shedding middleware:
 * Sheds non-critical endpoints (`recommendations`, `analytics`) when peak-load kill-switches
 * are active while keeping core checkout, payment, and tracking paths 100% available.
 */
export declare function loadSheddingMiddleware(feature: 'recommendations' | 'analytics'): (_req: Request, res: Response, next: NextFunction) => Promise<void>;
//# sourceMappingURL=loadShedding.d.ts.map