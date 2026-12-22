import type { Request, Response, NextFunction } from 'express';
import passport from 'passport';
import '../config/passport.js'; // Ensure passport is initialized
import { setLogContext } from '../utils/logger.js';

export const authenticate = (req: Request, res: Response, next: NextFunction): void => {
  passport.authenticate('jwt', { session: false }, (err: any, user: any, info: any) => {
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

export const optionalAuthenticate = (req: Request, res: Response, next: NextFunction): void => {
  passport.authenticate('jwt', { session: false }, (_err: any, user: any) => {
    if (user) {
      req.user = user;
      setLogContext({ userId: user.id });
    }
    next();
  })(req, res, next);
};

export const authorizeRole = (allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user as any;
    if (!user || !allowedRoles.includes(user.role)) {
      res.status(403).json({ error: 'Forbidden: Insufficient privileges' });
      return;
    }
    next();
  };
};

/**
 * Granular admin RBAC middleware (`support_agent`, `finance_ops`, `catalog_ops`, `super_admin`).
 * Legacy admin accounts with empty `admin_permissions` default to `super_admin`.
 */
export const authorizePermission = (requiredPermission: string) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user as any;
    if (!user || user.role !== 'admin') {
      res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin access required' } });
      return;
    }
    const perms: string[] = Array.isArray(user.admin_permissions) ? user.admin_permissions : [];
    if (perms.length === 0 || perms.includes('super_admin') || perms.includes(requiredPermission)) {
      next();
      return;
    }
    res.status(403).json({
      success: false,
      error: { code: 'FORBIDDEN', message: `Missing required admin permission: ${requiredPermission}` },
    });
  };
};
