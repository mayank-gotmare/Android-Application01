import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { observeHttpRequest } from './metrics.js';

export interface LogContext {
  traceId: string;
  userId?: string;
  orderId?: string;
}

const logContextStorage = new AsyncLocalStorage<LogContext>();

export function setLogContext(partial: Partial<LogContext>): void {
  const store = logContextStorage.getStore();
  if (!store) return;
  if (partial.traceId) store.traceId = partial.traceId;
  if (partial.userId) store.userId = partial.userId;
  if (partial.orderId) store.orderId = partial.orderId;
}

export function getTraceId(): string | undefined {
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

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || depth > 5) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function emitLog(level: 'info' | 'warn' | 'error', event: string, meta?: Record<string, unknown>) {
  const ctx = logContextStorage.getStore();
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(ctx?.traceId ? { traceId: ctx.traceId } : {}),
    ...(ctx?.userId ? { userId: ctx.userId } : {}),
    ...(ctx?.orderId ? { orderId: ctx.orderId } : {}),
    ...(meta ? (redactSensitiveData(meta) as Record<string, unknown>) : {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, meta?: Record<string, unknown>) => emitLog('info', event, meta),
  warn: (event: string, meta?: Record<string, unknown>) => emitLog('warn', event, meta),
  error: (event: string, meta?: Record<string, unknown>) => emitLog('error', event, meta),
};

export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  const requestId = incomingId || crypto.randomUUID();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  logContextStorage.run({ traceId: requestId }, () => {
    res.on('finish', () => {
      const durationMs = Date.now() - startedAt;
      observeHttpRequest(req.method, req.originalUrl || req.url, res.statusCode, durationMs);
      if (process.env.NODE_ENV === 'test') return;
      if ((req.path === '/health' || req.path === '/' || req.path === '/metrics') && res.statusCode < 500) return;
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
