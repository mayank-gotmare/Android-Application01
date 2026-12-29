import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const rootDir = resolve(process.cwd());

function loadTsModule(relativePath, mocks = {}) {
  const fullPath = resolve(rootDir, relativePath);
  const source = readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: fullPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  });

  const mod = { exports: {} };
  const localRequire = (specifier) => {
    if (Object.prototype.hasOwnProperty.call(mocks, specifier)) {
      return mocks[specifier];
    }
    if (specifier.startsWith('.')) {
      const target = resolve(dirname(fullPath), specifier);
      for (const candidate of [`${target}.ts`, `${target}.tsx`, target]) {
        if (Object.prototype.hasOwnProperty.call(mocks, candidate)) {
          return mocks[candidate];
        }
      }
      return require(target);
    }
    return require(specifier);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled.outputText);
  fn(mod.exports, localRequire, mod, fullPath, dirname(fullPath));
  return mod.exports;
}

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('Mobile Phase 7 Production Config, Store & UI Regression Suite', () => {
  it('computes 2% tax, delivery/platform fees, and cart reset accurately in useCartStore', () => {
    const asyncStorageMap = new Map();
    const popupCalls = { toastSuccess: 0, confirm: 0 };

    const { useCartStore } = loadTsModule('store/cartStore.ts', {
      '../api/axios': {
        __esModule: true,
        default: {
          get: async () => ({ data: {} }),
          put: async () => ({ data: {} }),
          delete: async () => ({ data: {} }),
        },
      },
      '@react-native-async-storage/async-storage': {
        __esModule: true,
        default: {
          getItem: async (k) => asyncStorageMap.get(k) ?? null,
          setItem: async (k, v) => {
            asyncStorageMap.set(k, v);
          },
          removeItem: async (k) => {
            asyncStorageMap.delete(k);
          },
        },
      },
      './popupStore': {
        popup: {
          confirm: () => {
            popupCalls.confirm += 1;
          },
        },
        toast: {
          success: () => {
            popupCalls.toastSuccess += 1;
          },
        },
      },
    });

    useCartStore.getState().clearCart();
    useCartStore.getState().addItem('rest-1', {
      menu_item_id: 'item-1',
      name: 'Veg Burger',
      price: 100,
      quantity: 2,
    });

    const totals = useCartStore.getState().getTotals();
    assert.equal(totals.itemSubtotal, 200);
    assert.equal(totals.deliveryFee, 20);
    assert.equal(totals.platformFee, 5);
    assert.equal(totals.taxAmount, 4);
    assert.equal(totals.totalAmount, 229);
    assert.equal(popupCalls.toastSuccess, 1);

    useCartStore.getState().addItem('rest-2', {
      menu_item_id: 'item-2',
      name: 'Pizza',
      price: 150,
      quantity: 1,
    });
    assert.equal(popupCalls.confirm, 1);
    assert.equal(useCartStore.getState().restaurantId, 'rest-1');

    useCartStore.getState().removeItem('item-1');
    assert.equal(useCartStore.getState().restaurantId, null);
    assert.equal(useCartStore.getState().items.length, 0);
  });

  it('handles favorite syncing and optimistic rollback on failure in useFavoriteStore', async () => {
    const requests = [];
    let shouldFail = false;
    const toasts = { info: 0, success: 0, error: 0 };

    const { useFavoriteStore } = loadTsModule('store/favoriteStore.ts', {
      '../api/axios': {
        __esModule: true,
        default: {
          get: async () => ({
            data: { success: true, data: [{ id: 'rest-1' }, { restaurant_id: 'rest-2' }, { id: 'rest-1' }] },
          }),
          post: async (url) => {
            requests.push(`POST ${url}`);
            if (shouldFail) throw new Error('Network error');
            return { data: { success: true } };
          },
          delete: async (url) => {
            requests.push(`DELETE ${url}`);
            if (shouldFail) throw new Error('Network error');
            return { data: { success: true } };
          },
        },
      },
      './popupStore': {
        toast: {
          info: () => {
            toasts.info += 1;
          },
          success: () => {
            toasts.success += 1;
          },
          error: () => {
            toasts.error += 1;
          },
        },
      },
    });

    await useFavoriteStore.getState().fetchFavorites();
    assert.deepEqual(useFavoriteStore.getState().favoriteIds, ['rest-1', 'rest-2']);
    assert.equal(useFavoriteStore.getState().isFavorite('rest-2'), true);

    await useFavoriteStore.getState().toggleFavorite('rest-3', 'New Bistro');
    assert.equal(useFavoriteStore.getState().isFavorite('rest-3'), true);
    assert.equal(requests[0], 'POST /customer/favorites/rest-3');
    assert.equal(toasts.success, 1);

    await useFavoriteStore.getState().toggleFavorite('rest-1', 'Spice Hub');
    assert.equal(useFavoriteStore.getState().isFavorite('rest-1'), false);
    assert.equal(requests[1], 'DELETE /customer/favorites/rest-1');

    shouldFail = true;
    await useFavoriteStore.getState().toggleFavorite('rest-fail', 'Fail Bistro');
    assert.equal(useFavoriteStore.getState().isFavorite('rest-fail'), false);
    assert.equal(toasts.error, 1);
  });

  it('infers proper image file names and MIME types in resolveImageFilePart', () => {
    const { resolveImageFilePart } = loadTsModule('utils/mediaUpload.ts', {
      'expo-image-picker': {},
      '../api/axios': { uploadMultipartWithXhr: async () => null },
    });

    const pngPart = resolveImageFilePart({ uri: 'file:///photo.PNG?v=1', mimeType: 'image/png' }, 'logo');
    assert.equal(pngPart.type, 'image/png');
    assert.match(pngPart.name, /^logo_\d+\.png$/);

    const webpPart = resolveImageFilePart({ uri: 'file:///banner.webp', fileName: 'banner.webp' }, 'cover');
    assert.equal(webpPart.type, 'image/webp');
    assert.match(webpPart.name, /^cover_\d+\.webp$/);

    const jpegPart = resolveImageFilePart({ uri: 'file:///dish.jpeg' }, 'menu');
    assert.equal(jpegPart.type, 'image/jpeg');
    assert.match(jpegPart.name, /^menu_\d+\.jpeg$/);
  });

  it('locks down production URLs, Razorpay live fallback, and BrandColors parity', () => {
    const prevEnv = { ...process.env };
    delete process.env.EXPO_PUBLIC_API_URL;
    delete process.env.EXPO_PUBLIC_SOCKET_URL;
    delete process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID;

    try {
      const cfg = loadTsModule('constants/config.ts');
      assert.equal(cfg.API_BASE_URL, 'https://tastifyy-test-backend.onrender.com/api');
      assert.equal(cfg.SOCKET_URL, 'https://tastifyy-test-backend.onrender.com');
      assert.ok(cfg.RAZORPAY_KEY_ID.startsWith('rzp_live_'));

      const theme = loadTsModule('constants/theme.ts', {
        'react-native': {
          Platform: { select: (obj) => obj.default },
        },
      });
      assert.equal(theme.BrandColors.primary, '#FF7900');
      assert.equal(theme.BrandColors.primaryDark, '#E36D00');
      assert.equal(theme.BrandColors.secondary, '#269B24');
      assert.equal(theme.BrandColors.background, '#FFF5E8');
      assert.equal(theme.BrandColors.text, '#171717');
    } finally {
      process.env = prevEnv;
    }
  });

  it('verifies app.json, eas.json profiles, and zero native Alert.alert regressions', () => {
    const appJson = JSON.parse(readFileSync(resolve(rootDir, 'app.json'), 'utf8'));
    const easJson = JSON.parse(readFileSync(resolve(rootDir, 'eas.json'), 'utf8'));

    assert.equal(appJson.expo.android.package, 'com.tastifyy.app');
    assert.equal(appJson.expo.android.adaptiveIcon.backgroundColor, '#FFF5E8');
    const serializedApp = JSON.stringify(appJson);
    assert.ok(serializedApp.includes('tastifyy_orders'));
    assert.ok(serializedApp.includes('arm64-v8a'));
    assert.ok(serializedApp.includes('./plugins/withGoogleServices.js'));
    assert.ok(serializedApp.includes('./plugins/withGradleJvmArgs.js'));

    for (const profileName of ['preview', 'production-apk', 'production']) {
      const env = easJson.build[profileName]?.env || {};
      assert.ok(env.EXPO_PUBLIC_API_URL, `${profileName} missing EXPO_PUBLIC_API_URL`);
      assert.ok(env.EXPO_PUBLIC_SOCKET_URL, `${profileName} missing EXPO_PUBLIC_SOCKET_URL`);
      assert.ok(env.EXPO_PUBLIC_GOOGLE_CLIENT_ID, `${profileName} missing EXPO_PUBLIC_GOOGLE_CLIENT_ID`);
    }
    assert.ok(easJson.build.production.env.EXPO_PUBLIC_RAZORPAY_KEY_ID.startsWith('rzp_live_'));
    assert.ok(easJson.build['production-apk'].env.EXPO_PUBLIC_RAZORPAY_KEY_ID.startsWith('rzp_live_'));
    assert.equal(JSON.stringify(easJson).includes('rzp_test_mock'), false);

    const uiFiles = [
      ...walkFiles(resolve(rootDir, 'app')),
      ...walkFiles(resolve(rootDir, 'components')),
    ];
    assert.ok(uiFiles.length > 0);
    for (const file of uiFiles) {
      const content = readFileSync(file, 'utf8');
      assert.equal(/\bAlert\.alert\s*\(/.test(content), false, `Found disallowed Alert.alert in ${file}`);
    }
  });

  it('enforces role portal separation, safe Google account picker sign-out, and pincode lookup', async () => {
    const { getHomeRouteForRole } = loadTsModule('components/RoleRouteGuard.tsx', {
      react: { __esModule: true, default: { createElement: () => null }, useEffect: () => {} },
      'expo-router': { router: { replace: () => {} } },
      '../store/authStore': { useAuthStore: () => ({}) },
    });
    assert.equal(getHomeRouteForRole('customer'), '/(customer)/home');
    assert.equal(getHomeRouteForRole('restaurant_partner'), '/(restaurant)/dashboard');
    assert.equal(getHomeRouteForRole('delivery_partner'), '/(delivery)/home');
    assert.equal(getHomeRouteForRole('admin'), '/(admin)/dashboard');

    let nativeSignedOut = 0;
    const { signOutGoogleSafely } = loadTsModule('utils/googleAuth.ts', {
      'react-native': { TurboModuleRegistry: { get: () => ({}) } },
      '../constants/config': { GOOGLE_CLIENT_ID: 'test-client-id' },
      'expo-constants': { __esModule: true, default: { appOwnership: 'standalone' } },
      '@react-native-google-signin/google-signin': {
        GoogleSignin: {
          configure: () => {},
          signOut: async () => {
            nativeSignedOut += 1;
          },
        },
      },
    });
    await signOutGoogleSafely();
    assert.equal(nativeSignedOut, 1);

    const {
      lookupAddressByPincode,
      calculateDistanceKm,
      formatDistanceLabel,
      formatExactDistance,
      findMatchingAddress,
      reverseGeocodeCoords,
      resetSessionLocationState,
      parseGoogleMapsUrl,
    } = loadTsModule('store/locationStore.ts', {
      '@react-native-async-storage/async-storage': {
        __esModule: true,
        default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
      },
      'expo-location': {},
    });
    assert.equal(typeof resetSessionLocationState, 'function');
    const invalidMapRes = await reverseGeocodeCoords(0, 0);
    assert.equal(invalidMapRes.ok, false);
    const parsedMapUrl = await parseGoogleMapsUrl('https://www.google.com/maps/place/Nagpur/@21.1458,79.0882,15z');
    assert.equal(parsedMapUrl.ok, true);
    assert.equal(parsedMapUrl.latitude, 21.1458);
    assert.equal(parsedMapUrl.longitude, 79.0882);
    const sakoliRes = await lookupAddressByPincode('441802');
    assert.equal(sakoliRes.ok, true);
    assert.equal(sakoliRes.address.city, 'Sakoli');
    assert.equal(sakoliRes.address.state, 'Maharashtra');
    assert.equal(sakoliRes.address.pincode, '441802');

    const badPinRes = await lookupAddressByPincode('12');
    assert.equal(badPinRes.ok, false);

    const km = calculateDistanceKm(
      { latitude: 21.0833, longitude: 79.9833 },
      { latitude: 21.095, longitude: 79.995 }
    );
    assert.ok(typeof km === 'number' && km > 1 && km < 3);
    assert.equal(formatDistanceLabel(km), `${km.toFixed(1)} km`);
    assert.equal(formatExactDistance({ latitude: 21.0833, longitude: 79.9833 }, { latitude: 21.0833, longitude: 79.9833 }), '0 m');
    assert.equal(calculateDistanceKm({ latitude: 0, longitude: 0 }, { latitude: 21.08, longitude: 79.98 }), null);

    const matched = findMatchingAddress(
      [
        { id: 'addr-old', address_line: 'Old Market', pincode: '440001', latitude: 21.1458, longitude: 79.0882 },
        { id: 'addr-sakoli', address_line: 'Main Chowk, Sakoli', pincode: '441802', latitude: 21.0835, longitude: 79.9835 },
      ],
      { pincode: '441802', coords: { latitude: 21.0833, longitude: 79.9833 } }
    );
    assert.equal(matched?.id, 'addr-sakoli');

    const { isTrackableCustomerOrder } = loadTsModule('store/activeOrderStore.ts', {
      '@react-native-async-storage/async-storage': {
        __esModule: true,
        default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
      },
      '../api/axios': { __esModule: true, default: { get: async () => ({ data: {} }) } },
      '../api/socket': { __esModule: true, default: { getSocket: () => null } },
    });
    assert.equal(
      isTrackableCustomerOrder({ status: 'pending', payment_method: 'card', payment_status: 'processing' }),
      false
    );
    assert.equal(
      isTrackableCustomerOrder({ status: 'pending', payment_method: 'cod', payment_status: 'pending' }),
      true
    );
    assert.equal(
      isTrackableCustomerOrder({ status: 'restaurant_confirmed', payment_method: 'card', payment_status: 'success' }),
      true
    );

    const cartSrc = readFileSync(resolve(rootDir, 'app/(customer)/cart.tsx'), 'utf8');
    assert.equal(cartSrc.includes('/payment-failed'), true);

    const customerLoginSrc = readFileSync(resolve(rootDir, 'app/(auth)/login.tsx'), 'utf8');
    assert.equal(customerLoginSrc.includes('portalRole="customer"'), true);
    assert.equal(/Select Account Category/i.test(customerLoginSrc), false);

    const restaurantLoginSrc = readFileSync(resolve(rootDir, 'app/(auth)/restaurant-login.tsx'), 'utf8');
    assert.equal(restaurantLoginSrc.includes('portalRole="restaurant_partner"'), true);

    const deliveryLoginSrc = readFileSync(resolve(rootDir, 'app/(auth)/delivery-login.tsx'), 'utf8');
    assert.equal(deliveryLoginSrc.includes('portalRole="delivery_partner"'), true);

    const adminLoginSrc = readFileSync(resolve(rootDir, 'app/(auth)/admin-login.tsx'), 'utf8');
    assert.equal(adminLoginSrc.includes('portalRole="admin"'), true);

    const portalScreenSrc = readFileSync(resolve(rootDir, 'components/auth/PortalAuthScreen.tsx'), 'utf8');
    assert.equal(portalScreenSrc.includes('onLongPress={handleOpenHiddenGateway}'), true);
    assert.equal(portalScreenSrc.includes('tastifyyapp://admin-login'), true);
  });
});
