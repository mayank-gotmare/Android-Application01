import type { Request, Response, NextFunction } from 'express';
import '../config/passport.js';
export declare const authenticate: (req: Request, res: Response, next: NextFunction) => void;
export declare const optionalAuthenticate: (req: Request, res: Response, next: NextFunction) => void;
export declare const authorizeRole: (allowedRoles: string[]) => (req: Request, res: Response, next: NextFunction) => void;
/**
 * Granular admin RBAC middleware (`support_agent`, `finance_ops`, `catalog_ops`, `super_admin`).
 * Legacy admin accounts with empty `admin_permissions` default to `super_admin`.
 */
export declare const authorizePermission: (requiredPermission: string) => (req: Request, res: Response, next: NextFunction) => void;
//# sourceMappingURL=auth.d.ts.map