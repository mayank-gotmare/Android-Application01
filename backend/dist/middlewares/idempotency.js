import { redisClient } from '../utils/redis.js';
const DEFAULT_IDEMPOTENCY_TTL_SECONDS = 86400; // 24 hours
/**
 * Caches deterministic responses for `Idempotency-Key` headers in Redis for 24h
 * so retried mutating requests return the original response without duplicate side effects.
 */
export function idempotencyMiddleware(ttlSeconds = DEFAULT_IDEMPOTENCY_TTL_SECONDS) {
    return async (req, res, next) => {
        const rawHeader = req.headers['idempotency-key'];
        const headerKey = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
        const key = String(headerKey || '').trim();
        if (!key) {
            next();
            return;
        }
        const userId = req.user?.id || 'anon';
        const redisKey = `idem:${userId}:${req.method}:${req.baseUrl}${req.path}:${key}`;
        try {
            const cached = await redisClient.get(redisKey);
            if (cached) {
                const parsed = JSON.parse(cached);
                res.setHeader('X-Idempotency-Hit', 'true');
                res.status(parsed.status).json(parsed.body);
                return;
            }
        }
        catch {
            // Proceed if Redis read fails
        }
        const originalJson = res.json.bind(res);
        res.json = ((body) => {
            if (res.statusCode >= 200 && res.statusCode < 500) {
                redisClient
                    .setex(redisKey, ttlSeconds, JSON.stringify({ status: res.statusCode, body }))
                    .catch(() => undefined);
            }
            return originalJson(body);
        });
        next();
    };
}
//# sourceMappingURL=idempotency.js.map