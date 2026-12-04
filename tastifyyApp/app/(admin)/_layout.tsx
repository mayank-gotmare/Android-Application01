import { Stack } from 'expo-router';
import RoleRouteGuard from '../../components/RoleRouteGuard';

export default function AdminLayout() {
  return (
    <RoleRouteGuard allowedRoles={['admin']}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="dashboard" />
      </Stack>
    </RoleRouteGuard>
  );
}
