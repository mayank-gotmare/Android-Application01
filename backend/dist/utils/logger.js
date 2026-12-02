import crypto from 'node:crypto';
const REDACTED_KEYS = new Set([
    'password',
    'token',
    'refresh_token',
    'otp',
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
    const entry = {
        ts: new Date().toISOString(),
        level,
        event,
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
    const incomingId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'] : '';
    const requestId = incomingId || crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    const startedAt = Date.now();
    res.on('finish', () => {
        if (process.env.NODE_ENV === 'test')
            return;
        if ((req.path === '/health' || req.path === '/') && res.statusCode < 500)
            return;
        const durationMs = Date.now() - startedAt;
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
}
//# sourceMappingURL=logger.js.map