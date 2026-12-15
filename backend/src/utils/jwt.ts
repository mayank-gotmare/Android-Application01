import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { redisClient } from './redis.js';

const DEV_FALLBACK_SECRET = 'tastifyy-dev-only-jwt-secret-not-for-prod';
const KNOWN_INSECURE_DEFAULTS = new Set([
  'fallback-secret-key',
  'fallback_development_secret',
  DEV_FALLBACK_SECRET,
]);
const DEFAULT_EXPIRY_SECONDS = 7 * 24 * 60 * 60;
export const ACCESS_TOKEN_EXPIRY_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_EXPIRY_SECONDS = 30 * 24 * 60 * 60; // 30 days

/**
 * Validates JWT configuration at application startup.
 * Fails fast in production when JWT_SECRET is missing, weak, or a known placeholder.
 */
export const assertJwtConfig = (): void => {
  if (process.env.NODE_ENV !== 'production') return;

  const secret = process.env.JWT_SECRET?.trim() || '';
  if (!secret || KNOWN_INSECURE_DEFAULTS.has(secret) || secret.length < 16) {
    throw new Error(
      '[Security] JWT_SECRET must be explicitly set to a strong secret (>= 16 chars) in production.'
    );
  }
  if (secret.length < 32) {
    console.warn('[Security] JWT_SECRET is shorter than 32 characters; rotate to a 32+ char random secret.');
  }
};

/**
 * Single source of truth for HS256 JWT signing and verification across controllers, Passport, and Socket.IO.
 */
export const getJwtSecret = (): string => {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('[Security] JWT_SECRET is not configured in production.');
  }
  return DEV_FALLBACK_SECRET;
};

export interface AuthTokenSubject {
  id: string;
  email?: string | null;
  phone?: string | null;
}

export const signAuthToken = (
  user: AuthTokenSubject,
  expiresInSeconds: number = ACCESS_TOKEN_EXPIRY_SECONDS
): string => {
  return jwt.sign(
    {
      sub: user.id,
      jti: crypto.randomUUID(),
      aud: 'authenticated',
      role: 'authenticated',
      email: user.email ?? null,
      phone: user.phone ?? null,
    },
    getJwtSecret(),
    { expiresIn: expiresInSeconds }
  );
};

export const generateToken = (userId: string, role: string): string => {
  return jwt.sign(
    { id: userId, sub: userId, role, jti: crypto.randomUUID() },
    getJwtSecret(),
    { expiresIn: DEFAULT_EXPIRY_SECONDS }
  );
};

export const verifyToken = (token: string) => {
  return jwt.verify(token, getJwtSecret());
};

const hashRawToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

export const revokeToken = async (token: string): Promise<void> => {
  if (!token) return;
  const decoded = jwt.decode(token) as { jti?: string; exp?: number } | null;
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ttlSeconds =
    decoded?.exp && decoded.exp > nowSeconds
      ? decoded.exp - nowSeconds
      : DEFAULT_EXPIRY_SECONDS;

  if (decoded?.jti) {
    await redisClient.setex(`revoked_jti:${decoded.jti}`, ttlSeconds, '1');
  } else {
    await redisClient.setex(`revoked_tok:${hashRawToken(token)}`, ttlSeconds, '1');
  }
};

export const isTokenRevoked = async (jti?: string, rawToken?: string): Promise<boolean> => {
  if (jti) {
    const jtiHit = await redisClient.get(`revoked_jti:${jti}`);
    if (jtiHit) return true;
  }
  if (rawToken) {
    const tokHit = await redisClient.get(`revoked_tok:${hashRawToken(rawToken)}`);
    if (tokHit) return true;
  }
  return false;
};

/**
 * Generates a high-entropy opaque refresh token and its SHA-256 DB hash.
 */
export const generateRefreshToken = (): string =>
  crypto.randomBytes(48).toString('base64url');

export const hashRefreshToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

/**
 * Hashes OTP values with HMAC-SHA256 keyed by OTP_PEPPER / JWT_SECRET so plaintext OTPs are never stored in Redis.
 */
export const hashOtp = (otp: string, phone: string): string => {
  const pepper = process.env.OTP_PEPPER?.trim() || getJwtSecret();
  return crypto.createHmac('sha256', pepper).update(`${phone}|${otp}`).digest('hex');
};

export const isConstantTimeEqual = (expected: string, actual: string): boolean => {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
