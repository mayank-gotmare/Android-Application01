import passport from 'passport';
import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import jwksRsa from 'jwks-rsa';
import { prisma } from '../utils/prisma.js';
import { getJwtSecret, isTokenRevoked } from '../utils/jwt.js';
import dotenv from 'dotenv';
dotenv.config();
import jwt from 'jsonwebtoken';
const SUPABASE_JWKS_URL = process.env.SUPABASE_JWKS_URL || '';
const extractBearerToken = ExtractJwt.fromAuthHeaderAsBearerToken();
const jwksProvider = SUPABASE_JWKS_URL
    ? jwksRsa.passportJwtSecret({
        cache: true,
        rateLimit: true,
        jwksRequestsPerMinute: 5,
        jwksUri: SUPABASE_JWKS_URL
    })
    : null;
const customSecretProvider = (request, rawJwtToken, done) => {
    try {
        const decoded = jwt.decode(rawJwtToken, { complete: true });
        if (!decoded || typeof decoded === 'string') {
            return done(new Error('Invalid token'), null);
        }
        if (decoded.header.alg === 'HS256') {
            return done(null, getJwtSecret());
        }
        else if (decoded.header.alg === 'RS256') {
            if (!jwksProvider) {
                return done(new Error('JWKS configuration missing'), null);
            }
            return jwksProvider(request, rawJwtToken, done);
        }
        else {
            return done(new Error('Unsupported algorithm'), null);
        }
    }
    catch (err) {
        return done(err, null);
    }
};
const options = {
    jwtFromRequest: extractBearerToken,
    secretOrKeyProvider: customSecretProvider,
    algorithms: ['RS256', 'HS256'],
    passReqToCallback: true
};
passport.use(new JwtStrategy(options, async (req, jwt_payload, done) => {
    try {
        const userId = jwt_payload?.sub || jwt_payload?.id;
        if (!userId) {
            return done(null, false);
        }
        const rawToken = extractBearerToken(req) || undefined;
        if (await isTokenRevoked(jwt_payload?.jti, rawToken)) {
            return done(null, false);
        }
        const user = await prisma.user.findUnique({
            where: { id: userId }
        });
        if (user && user.is_active) {
            return done(null, user);
        }
        return done(null, false);
    }
    catch (error) {
        return done(error, false);
    }
}));
export default passport;
//# sourceMappingURL=passport.js.map