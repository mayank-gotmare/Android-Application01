import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { observeHttpRequest } from './metrics.js';
const logContextStorage = new AsyncLocalStorage();
export function setLogContext(partial) {
    const store = logContextStorage.getStore();
    if (!store)
        return;
    if (partial.traceId)
        store.traceId = partial.traceId;
    if (partial.userId)
        store.userId = partial.userId;
    if (partial.orderId)
        store.orderId = partial.orderId;
}
export function getTraceId() {
    return logContextStorage.getStore()?.traceId;
}
const REDACTED_KEYS = new Set([
    'password',
    'token',
    'refresh_token',
    'otp',
    'otp_hash',
    'delivery_otp',
    'authorization',
    'secret',
    'bank_account_number',
    'pan_number',
    'upi_id',
    'razorpay_key_secret',
    'fcm_token',
]);
export function redactSensitiveData(value, depth = 0) {
    if (value === null || value === undefined || depth > 5)
        return value;
    if (Array.isArray(value)) {
        return value.map((item) => redactSensitiveData(item, depth + 1));
    }
    if (typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (REDACTED_KEYS.has(k.toLowerCase())) {
                out[k] = '[REDACTED]';
            }
            else {
                out[k] = redactSensitiveData(v, depth + 1);
            }
        }
        return out;
    }
    return value;
}
function emitLog(level, event, meta) {
    const ctx = logContextStorage.getStore();
    const entry = {
        ts: new Date().toISOString(),
        level,
        event,
        ...(ctx?.traceId ? { traceId: ctx.traceId } : {}),
        ...(ctx?.userId ? { userId: ctx.userId } : {}),
        ...(ctx?.orderId ? { orderId: ctx.orderId } : {}),
        ...(meta ? redactSensitiveData(meta) : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error')
        console.error(line);
    else if (level === 'warn')
        console.warn(line);
    else
        console.log(line);
}
export const logger = {
    info: (event, meta) => emitLog('info', event, meta),
    warn: (event, meta) => emitLog('warn', event, meta),
    error: (event, meta) => emitLog('error', event, meta),
};
export function requestLoggerMiddleware(req, res, next) {
    const incomingId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
    const requestId = incomingId || crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const startedAt = Date.now();
    logContextStorage.run({ traceId: requestId }, () => {
        res.on('finish', () => {
            const durationMs = Date.now() - startedAt;
            observeHttpRequest(req.method, req.originalUrl || req.url, res.statusCode, durationMs);
            if (process.env.NODE_ENV === 'test')
                return;
            if ((req.path === '/health' || req.path === '/' || req.path === '/metrics') && res.statusCode < 500)
                return;
            const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
            emitLog(level, 'http_request', {
                requestId,
                method: req.method,
                path: req.originalUrl || req.url,
                status: res.statusCode,
                durationMs,
            });
        });
        next();
    });
}
//# sourceMappingURL=logger.js.map