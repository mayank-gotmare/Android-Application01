import { Navigate, useLocation } from 'react-router-dom';
import { getDefaultHomeForRole, useAuthStore, type UserRole } from '../store/authStore';
import SeoMetadata from './SeoMetadata';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

/**
 * Route guard — redirects to login if unauthenticated.
 * If allowedRoles is specified, also enforces role-based access.
 */
export default function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, initialized, loading } = useAuthStore();
  const location = useLocation();
  const privatePageMetadata = (
    <SeoMetadata
      title="Tastifyy account"
      description="Private Tastifyy account page."
      canonicalPath={location.pathname}
      noindex
    />
  );

  // While session is being validated, show a blank screen (prevents flash)
  if (!initialized || loading) {
    return (
      <>
        {privatePageMetadata}
        <div className="min-h-screen flex items-center justify-center bg-brand-light">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-brand-primary text-white flex items-center justify-center font-black text-xl shadow-lg animate-pulse">
              T
            </div>
            <p className="text-sm font-semibold text-gray-400 animate-pulse">Loading Tastifyy...</p>
          </div>
        </div>
      </>
    );
  }

  // Not authenticated — send to login for the target portal, preserve intended destination
  if (!user) {
    const loginPath = location.pathname.startsWith('/restaurant')
      ? '/restaurant/login'
      : location.pathname.startsWith('/delivery')
        ? '/delivery/login'
        : location.pathname.startsWith('/admin')
          ? '/admin'
          : '/customer/login';
    return (
      <>
        {privatePageMetadata}
        <Navigate to={loginPath} state={{ from: location }} replace />
      </>
    );
  }

  // Role check
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <>
        {privatePageMetadata}
        <Navigate to={getDefaultHomeForRole(user.role)} replace />
      </>
    );
  }

  return <>{privatePageMetadata}{children}</>;
}
