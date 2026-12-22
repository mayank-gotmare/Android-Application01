import type { Request, Response, NextFunction } from 'express';
/**
 * Caches deterministic responses for `Idempotency-Key` headers in Redis for 24h
 * so retried mutating requests return the original response without duplicate side effects.
 */
export declare function idempotencyMiddleware(ttlSeconds?: number): (req: Request, res: Response, next: NextFunction) => Promise<void>;
//# sourceMappingURL=idempotency.d.ts.map