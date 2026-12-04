import React, { useEffect } from 'react';
import { router } from 'expo-router';
import { useAuthStore, UserRole } from '../store/authStore';

export function getHomeRouteForRole(role?: UserRole | string | null): string {
  switch (role) {
    case 'restaurant_partner':
      return '/(restaurant)/dashboard';
    case 'delivery_partner':
      return '/(delivery)/home';
    case 'admin':
      return '/(admin)/dashboard';
    case 'customer':
    default:
      return '/(customer)/home';
  }
}

interface RoleRouteGuardProps {
  allowedRoles: UserRole[];
  allowGuest?: boolean;
  children: React.ReactNode;
}

/**
 * Enforces category separation across Expo Router layout groups so an account
 * signed into one role cannot render another role's workspace.
 */
export default function RoleRouteGuard({
  allowedRoles,
  allowGuest = false,
  children,
}: RoleRouteGuardProps) {
  const { initialized, loading, user } = useAuthStore();

  const isUnauthorized =
    initialized &&
    !loading &&
    ((!user && !allowGuest) || (Boolean(user) && !allowedRoles.includes(user!.role)));

  useEffect(() => {
    if (!initialized || loading) return;

    if (!user && !allowGuest) {
      router.replace('/(auth)/login');
      return;
    }

    if (user && !allowedRoles.includes(user.role)) {
      router.replace(getHomeRouteForRole(user.role) as any);
    }
  }, [initialized, loading, user, allowGuest, allowedRoles]);

  if (!initialized || loading || isUnauthorized) {
    return null;
  }

  return <>{children}</>;
}
