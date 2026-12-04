import { NativeModules, TurboModuleRegistry } from 'react-native';
import { GOOGLE_CLIENT_ID } from '../constants/config';

let cachedGoogleSignin: any = undefined;

export function isNativeGoogleSigninAvailable(): boolean {
  try {
    if (typeof TurboModuleRegistry !== 'undefined' && typeof TurboModuleRegistry.get === 'function') {
      const mod = TurboModuleRegistry.get('RNGoogleSignin');
      if (mod) return true;
    }
    if (typeof NativeModules !== 'undefined' && NativeModules?.RNGoogleSignin) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function getGoogleSignin(): any {
  if (cachedGoogleSignin !== undefined) {
    return cachedGoogleSignin;
  }

  // Pre-check native module presence to avoid TurboModule crashes inside Expo Go
  if (!isNativeGoogleSigninAvailable()) {
    cachedGoogleSignin = null;
    return null;
  }

  try {
    const pkg = '@react-native-google-signin/google-signin';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const googleModule = require(pkg);
    const gSignin = googleModule?.GoogleSignin;
    if (gSignin) {
      gSignin.configure({
        webClientId: GOOGLE_CLIENT_ID,
      });
      cachedGoogleSignin = gSignin;
      return cachedGoogleSignin;
    }
  } catch {
    // Native Google Sign-In module is unavailable in standard Expo Go
  }

  cachedGoogleSignin = null;
  return null;
}

/**
 * Signs out of the native Google Sign-In session when available so Play Services
 * opens the account picker instead of silently reusing the prior Google account.
 */
export async function signOutGoogleSafely(): Promise<void> {
  try {
    const gSignin = getGoogleSignin();
    if (gSignin && typeof gSignin.signOut === 'function') {
      await gSignin.signOut();
    }
  } catch {
    // Ignore Play Services signOut errors when no prior session exists
  }
}
