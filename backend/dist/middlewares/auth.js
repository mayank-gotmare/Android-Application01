import passport from 'passport';
import '../config/passport.js'; // Ensure passport is initialized
import { setLogContext } from '../utils/logger.js';
export const authenticate = (req, res, next) => {
    passport.authenticate('jwt', { session: false }, (err, user, info) => {
        if (err) {
            console.error('Authentication Error:', err);
            return res.status(500).json({ error: 'Internal Server Error during authentication' });
        }
        if (!user) {
            return res.status(401).json({ error: 'Unauthorized: Invalid token or session expired', details: info?.message });
        }
        req.user = user;
        setLogContext({ userId: user.id });
        next();
    })(req, res, next);
};
export const optionalAuthenticate = (req, res, next) => {
    passport.authenticate('jwt', { session: false }, (_err, user) => {
        if (user) {
            req.user = user;
            setLogContext({ userId: user.id });
        }
        next();
    })(req, res, next);
};
export const authorizeRole = (allowedRoles) => {
    return (req, res, next) => {
        const user = req.user;
        if (!user || !allowedRoles.includes(user.role)) {
            res.status(403).json({ error: 'Forbidden: Insufficient privileges' });
            return;
        }
        next();
    };
};
//# sourceMappingURL=auth.js.map