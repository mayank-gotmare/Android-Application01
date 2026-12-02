import jwt from 'jsonwebtoken';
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
//# sourceMappingURL=jwt.d.ts.map