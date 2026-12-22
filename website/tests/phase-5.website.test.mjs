import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createServer } from 'vite';

// Minimal in-memory window/localStorage mock before importing Zustand persisted stores
const storageMap = new Map();
const memoryStorage = {
  getItem: (key) => (storageMap.has(key) ? storageMap.get(key) : null),
  setItem: (key, value) => {
    storageMap.set(key, String(value));
  },
  removeItem: (key) => {
    storageMap.delete(key);
  },
  clear: () => {
    storageMap.clear();
  },
  key: (index) => Array.from(storageMap.keys())[index] ?? null,
  get length() {
    return storageMap.size;
  },
};
globalThis.localStorage = memoryStorage;
globalThis.window = { localStorage: memoryStorage };

let viteServer;
let api;
let refreshClient;
let setUnauthorizedHandler;
let useCartStore;
let useActiveOrderStore;
let ACTIVE_STATUSES;
let DISMISSED_ACTIVE_ORDER_KEY;
let useFavoriteStore;
let usePopupStore;
let popup;
let toast;
let seoLib;

describe('Website Phase 5 Production & UX Parity Suite', () => {
  before(async () => {
    viteServer = await createServer({
      root: process.cwd(),
      server: { middlewareMode: true },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
      logLevel: 'silent',
    });

    const axiosMod = await viteServer.ssrLoadModule('/src/api/axios.ts');
    api = axiosMod.default;
    refreshClient = axiosMod.refreshClient;
    setUnauthorizedHandler = axiosMod.setUnauthorizedHandler;

    ({ useCartStore } = await viteServer.ssrLoadModule('/src/store/cartStore.ts'));
    ({ useActiveOrderStore, ACTIVE_STATUSES, DISMISSED_ACTIVE_ORDER_KEY } =
      await viteServer.ssrLoadModule('/src/store/activeOrderStore.ts'));
    ({ useFavoriteStore } = await viteServer.ssrLoadModule('/src/store/favoriteStore.ts'));
    ({ usePopupStore, popup, toast } = await viteServer.ssrLoadModule('/src/store/popupStore.ts'));
    seoLib = await viteServer.ssrLoadModule('/src/lib/seo.ts');
  });

  after(async () => {
    if (viteServer) {
      await viteServer.close();
    }
  });

  it('calculates cart totals with standardized 2% tax and replaces items across restaurants', () => {
    const cart = useCartStore.getState();
    cart.clearCart();
    cart.addItem(
      {
        menu_item_id: 'item-1',
        name: 'Veg Burger',
        price: 100,
        quantity: 2,
        customizations: { 'grp-1': ['opt-1'] },
      },
      'rest-1'
    );

    const totals = useCartStore.getState().getTotals();
    assert.equal(totals.itemSubtotal, 200);
    assert.equal(totals.deliveryFee, 20);
    assert.equal(totals.platformFee, 5);
    assert.equal(totals.taxAmount, 4);
    assert.equal(totals.totalAmount, 229);

    useCartStore.getState().addItem(
      { menu_item_id: 'item-2', name: 'Paneer Pizza', price: 150, quantity: 1 },
      'rest-2'
    );
    const updatedState = useCartStore.getState();
    assert.equal(updatedState.restaurantId, 'rest-2');
    assert.equal(updatedState.items.length, 1);
    assert.equal(updatedState.items[0].menu_item_id, 'item-2');
    updatedState.clearCart();
  });

  it('persists dismissed active order ID in localStorage and supports rider_assigned', () => {
    assert.equal(ACTIVE_STATUSES.includes('rider_assigned'), true);
    assert.equal(ACTIVE_STATUSES.includes('picked_up'), true);
    assert.equal(ACTIVE_STATUSES.includes('out_for_delivery'), true);

    storageMap.clear();
    const store = useActiveOrderStore.getState();
    store.setActiveOrder(
      {
        id: 'order-101',
        status: 'rider_assigned',
        created_at: new Date().toISOString(),
        total_amount: 229,
        restaurant: { name: 'Spice Grill' },
      },
      true
    );
    assert.equal(useActiveOrderStore.getState().isOrderDismissed, false);

    useActiveOrderStore.getState().dismissActiveOrderBar('order-101');
    assert.equal(storageMap.get(DISMISSED_ACTIVE_ORDER_KEY), 'order-101');
    assert.equal(useActiveOrderStore.getState().isOrderDismissed, true);

    // Same order stays dismissed across re-hydration/setActiveOrder
    useActiveOrderStore.getState().setActiveOrder({
      id: 'order-101',
      status: 'picked_up',
      created_at: new Date().toISOString(),
      total_amount: 229,
    });
    assert.equal(useActiveOrderStore.getState().isOrderDismissed, true);

    // New order resets prior dismissal
    useActiveOrderStore.getState().setActiveOrder({
      id: 'order-202',
      status: 'pending',
      created_at: new Date().toISOString(),
      total_amount: 150,
    });
    assert.equal(useActiveOrderStore.getState().isOrderDismissed, false);
    assert.equal(storageMap.has(DISMISSED_ACTIVE_ORDER_KEY), false);

    // Explicit restore clears dismissal too
    useActiveOrderStore.getState().dismissActiveOrderBar('order-202');
    useActiveOrderStore.getState().restoreActiveOrderBar();
    assert.equal(useActiveOrderStore.getState().isOrderDismissed, false);
  });

  it('clears token and fires unauthorized handler on non-auth 401 responses', async () => {
    storageMap.set('token', 'expired.jwt.token');
    let handlerCalls = 0;
    setUnauthorizedHandler(() => {
      handlerCalls += 1;
    });

    const rejectedHandler = api.interceptors.response.handlers[0].rejected;
    await assert.rejects(() =>
      rejectedHandler({
        isAxiosError: true,
        config: { url: '/customer/orders', method: 'get' },
        response: { status: 401 },
      })
    );

    assert.equal(storageMap.has('token'), false);
    assert.equal(handlerCalls, 1);

    // Auth endpoints must not clear unrelated tokens
    storageMap.set('token', 'still.present');
    await assert.rejects(() =>
      rejectedHandler({
        isAxiosError: true,
        config: { url: '/auth/login', method: 'post' },
        response: { status: 401 },
      })
    );
    assert.equal(storageMap.get('token'), 'still.present');
    assert.equal(handlerCalls, 1);

    setUnauthorizedHandler(null);
    storageMap.clear();
  });

  it('manages favoriteStore optimistic updates and rollbacks cleanly', async () => {
    const store = useFavoriteStore.getState();
    store.clearFavorites();

    const originalGet = api.get.bind(api);
    const originalPost = api.post.bind(api);
    const originalDelete = api.delete.bind(api);

    try {
      api.get = async () => ({
        data: { success: true, data: [{ id: 'rest-a', name: 'Spice Grill' }] },
      });
      api.post = async () => ({ data: { success: true } });
      api.delete = async () => ({ data: { success: true } });

      await store.fetchFavorites();
      assert.deepEqual(useFavoriteStore.getState().favoriteIds, ['rest-a']);

      const added = await store.toggleFavorite('rest-b');
      assert.equal(added, true);
      assert.equal(useFavoriteStore.getState().favoriteIds.includes('rest-b'), true);

      const removed = await store.toggleFavorite('rest-a');
      assert.equal(removed, false);
      assert.equal(useFavoriteStore.getState().favoriteIds.includes('rest-a'), false);

      // Rollback on failure
      api.delete = async () => {
        throw new Error('Network error');
      };
      const failedRemove = await store.toggleFavorite('rest-b');
      assert.equal(failedRemove, true);
      assert.equal(useFavoriteStore.getState().favoriteIds.includes('rest-b'), true);
    } finally {
      api.get = originalGet;
      api.post = originalPost;
      api.delete = originalDelete;
      store.clearFavorites();
    }
  });

  it('triggers branded popup dialogs and toasts without native browser modals', () => {
    toast.success('Order updated');
    assert.equal(usePopupStore.getState().toast?.type, 'success');
    assert.equal(usePopupStore.getState().toast?.message, 'Order updated');

    let confirmed = false;
    popup.confirm({
      title: 'Cancel Order?',
      message: 'Confirm cancellation',
      destructive: true,
      onConfirm: () => {
        confirmed = true;
      },
    });

    const activePopup = usePopupStore.getState().popup;
    assert.equal(activePopup?.title, 'Cancel Order?');
    assert.equal(activePopup?.destructive, true);
    activePopup?.onPrimaryPress?.();
    assert.equal(confirmed, true);
    usePopupStore.getState().hidePopup();
    usePopupStore.getState().hideToast();
  });

  it('generates canonical SEO URLs and avoids native confirm/prompt/alert regressions', () => {
    assert.equal(seoLib.canonicalUrl('/customer/home'), 'https://tastifyy.in/customer/home');
    assert.equal(
      seoLib.restaurantSeoPath('The Spice Grill & Cafe', '123e4567-e89b-12d3-a456-426614174000'),
      '/restaurant/the-spice-grill-cafe--123e4567-e89b-12d3-a456-426614174000'
    );

    const homeSrc = readFileSync(resolve(process.cwd(), 'src/pages/customer/Home.tsx'), 'utf8');
    assert.equal(homeSrc.includes('canonicalPath="/customer/home"'), true);

    const checkoutSrc = readFileSync(resolve(process.cwd(), 'src/pages/customer/Checkout.tsx'), 'utf8');
    assert.equal(/rzp\.on\('payment\.failed'[\s\S]{0,400}setLoading\(false\)/.test(checkoutSrc), true);

    const adminSrc = readFileSync(resolve(process.cwd(), 'src/pages/admin/Dashboard.tsx'), 'utf8');
    assert.equal(/\bwindow\.(confirm|prompt|alert)\(/.test(adminSrc), false);
    assert.equal(/\balert\(/.test(adminSrc), false);
  });

  it('enforces role isolation routes, safe Google logout on clearAuth, and restaurant pincode lookup', async () => {
    const authMod = await viteServer.ssrLoadModule('/src/store/authStore.ts');
    assert.equal(authMod.getDefaultHomeForRole('customer'), '/customer/home');
    assert.equal(authMod.getDefaultHomeForRole('restaurant_partner'), '/restaurant/dashboard');
    assert.equal(authMod.getDefaultHomeForRole('delivery_partner'), '/delivery/dashboard');
    assert.equal(authMod.getDefaultHomeForRole('admin'), '/admin/dashboard');

    useCartStore.getState().addItem(
      { menu_item_id: 'i-1', name: 'Dosa', price: 80, quantity: 1 },
      'rest-z'
    );
    authMod.useAuthStore.getState().clearAuth();
    assert.equal(authMod.useAuthStore.getState().user, null);
    assert.equal(useCartStore.getState().items.length, 0);

    const customerLoginSrc = readFileSync(resolve(process.cwd(), 'src/pages/customer/Login.tsx'), 'utf8');
    assert.equal(customerLoginSrc.includes("role: 'customer'"), true);

    const geocodeMod = await viteServer.ssrLoadModule('/src/lib/geocode.ts');
    const sakoliPin = await geocodeMod.lookupIndianPincodeAddress('441802');
    assert.equal(sakoliPin.ok, true);
    assert.equal(sakoliPin.address.city, 'Sakoli');
    assert.equal(sakoliPin.address.state, 'Maharashtra');
    assert.equal(sakoliPin.address.pincode, '441802');

    const badPin = await geocodeMod.lookupIndianPincodeAddress('123');
    assert.equal(badPin.ok, false);

    const activeOrderMod = await viteServer.ssrLoadModule('/src/store/activeOrderStore.ts');
    assert.equal(
      activeOrderMod.isTrackableCustomerOrder({ status: 'pending', payment_method: 'card', payment_status: 'processing' }),
      false
    );
    assert.equal(
      activeOrderMod.isTrackableCustomerOrder({ status: 'pending', payment_method: 'cod', payment_status: 'pending' }),
      true
    );
    assert.equal(
      activeOrderMod.isTrackableCustomerOrder({ status: 'restaurant_confirmed', payment_method: 'upi', payment_status: 'success' }),
      true
    );

    const checkoutSrc2 = readFileSync(resolve(process.cwd(), 'src/pages/customer/Checkout.tsx'), 'utf8');
    assert.equal(checkoutSrc2.includes('/payment-failed'), true);

    const landingSrc = readFileSync(resolve(process.cwd(), 'src/pages/Landing.tsx'), 'utf8');
    assert.equal(landingSrc.includes('to="/admin"'), false);

    const webLocMod = await viteServer.ssrLoadModule('/src/store/locationStore.ts');
    const webKm = webLocMod.calculateWebDistanceKm(
      { latitude: 21.0833, longitude: 79.9833 },
      { latitude: 21.095, longitude: 79.995 }
    );
    assert.ok(typeof webKm === 'number' && webKm > 1 && webKm < 3);
    assert.equal(
      webLocMod.findMatchingWebAddress(
        [{ id: 'a-1', address_line: 'Ganesh Ward, Sakoli', pincode: '441802', latitude: 21.0834, longitude: 79.9834 }],
        { pincode: '441802', coords: { latitude: 21.0833, longitude: 79.9833 } }
      )?.id,
      'a-1'
    );
  });

  it('performs single-flight refresh rotation across concurrent 401 responses', async () => {
    storageMap.set('token', 'expired.access.token');
    storageMap.set('refresh_token', 'valid.refresh.token');

    let refreshCalls = 0;
    const originalRefreshAdapter = refreshClient.defaults.adapter;
    refreshClient.defaults.adapter = async (config) => {
      refreshCalls += 1;
      const parsed = typeof config.data === 'string' ? JSON.parse(config.data) : config.data;
      assert.equal(parsed.refresh_token, 'valid.refresh.token');
      await new Promise((r) => setTimeout(r, 20));
      return {
        data: {
          success: true,
          session: {
            access_token: 'fresh.access.token',
            refresh_token: 'fresh.refresh.token',
          },
        },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      };
    };

    const originalAdapter = api.defaults.adapter;
    api.defaults.adapter = async (config) => ({
      data: { ok: true, authHeader: config.headers?.Authorization },
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    });

    try {
      const rejectedHandler = api.interceptors.response.handlers[0].rejected;
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          rejectedHandler({
            isAxiosError: true,
            config: { url: `/customer/orders/${idx}`, method: 'get', headers: {} },
            response: { status: 401 },
          })
        )
      );

      assert.equal(refreshCalls, 1);
      assert.equal(storageMap.get('token'), 'fresh.access.token');
      assert.equal(storageMap.get('refresh_token'), 'fresh.refresh.token');
      for (const res of results) {
        assert.equal(res.data.authHeader, 'Bearer fresh.access.token');
      }
    } finally {
      refreshClient.defaults.adapter = originalRefreshAdapter;
      api.defaults.adapter = originalAdapter;
      storageMap.clear();
    }
  });

  it('enforces private-route noindex metadata, robots.txt disallow rules, and Vercel sitemap rewrites', () => {
    const protectedRouteSrc = readFileSync(resolve(process.cwd(), 'src/components/ProtectedRoute.tsx'), 'utf8');
    assert.equal(protectedRouteSrc.includes('<SeoMetadata'), true);
    assert.equal(/\bnoindex\b/.test(protectedRouteSrc), true);

    const seoMetadataSrc = readFileSync(resolve(process.cwd(), 'src/components/SeoMetadata.tsx'), 'utf8');
    assert.equal(seoMetadataSrc.includes("noindex ? 'noindex,follow' : 'index,follow'"), true);

    const robotsTxt = readFileSync(resolve(process.cwd(), 'public/robots.txt'), 'utf8');
    for (const disallowed of [
      'Disallow: /admin',
      'Disallow: /delivery',
      'Disallow: /onboarding',
      'Disallow: /customer/checkout',
      'Disallow: /customer/favorites',
      'Disallow: /customer/home',
      'Disallow: /restaurant/dashboard',
    ]) {
      assert.equal(robotsTxt.includes(disallowed), true, `Missing ${disallowed} in robots.txt`);
    }
    assert.equal(robotsTxt.includes('Sitemap: https://tastifyy.in/sitemap.xml'), true);

    const vercelConfig = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));
    const sitemapRewrite = vercelConfig.rewrites.find((r) => r.source === '/sitemap.xml');
    const shardRewrite = vercelConfig.rewrites.find((r) => r.source === '/sitemaps/:file');
    assert.equal(Boolean(sitemapRewrite?.destination?.endsWith('/api/seo/sitemap.xml')), true);
    assert.equal(Boolean(shardRewrite?.destination?.endsWith('/api/seo/sitemaps/:file')), true);
  });
});
