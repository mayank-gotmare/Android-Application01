import jwt from 'jsonwebtoken';
export declare const ACCESS_TOKEN_EXPIRY_SECONDS: number;
export declare const REFRESH_TOKEN_EXPIRY_SECONDS: number;
/**
 * Validates JWT configuration at application startup.
 * Fails fast in production when JWT_SECRET is missing, weak, or a known placeholder.
 */
export declare const assertJwtConfig: () => void;
/**
 * Single source of truth for HS256 JWT signing and verification across controllers, Passport, and Socket.IO.
 */
export declare const getJwtSecret: () => string;
export interface AuthTokenSubject {
    id: string;
    email?: string | null;
    phone?: string | null;
}
export declare const signAuthToken: (user: AuthTokenSubject, expiresInSeconds?: number) => string;
export declare const generateToken: (userId: string, role: string) => string;
export declare const verifyToken: (token: string) => string | jwt.JwtPayload;
export declare const revokeToken: (token: string) => Promise<void>;
export declare const isTokenRevoked: (jti?: string, rawToken?: string) => Promise<boolean>;
/**
 * Generates a high-entropy opaque refresh token and its SHA-256 DB hash.
 */
export declare const generateRefreshToken: () => string;
export declare const hashRefreshToken: (token: string) => string;
/**
 * Hashes OTP values with HMAC-SHA256 keyed by OTP_PEPPER / JWT_SECRET so plaintext OTPs are never stored in Redis.
 */
export declare const hashOtp: (otp: string, phone: string) => string;
export declare const isConstantTimeEqual: (expected: string, actual: string) => boolean;
//# sourceMappingURL=jwt.d.ts.map