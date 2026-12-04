import { Stack } from 'expo-router';

export { ErrorBoundary } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, animation: 'fade' }}>
      <Stack.Screen name="login" />
      <Stack.Screen name="restaurant-login" />
      <Stack.Screen name="delivery-login" />
      <Stack.Screen name="admin-login" />
      <Stack.Screen name="register-restaurant" />
    </Stack>
  );
}
