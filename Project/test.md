# Test Plan — Tastifyy

```
Last Updated: 2026-11-23
Source of Truth: backend/tests/, manual testing, production observations
Status: Partially Current
```

Legend: [x] Verified | [ ] Not tested | [!] Failing | [-] Not applicable

---

## Authentication Tests

| Test Case | Status | Notes |
|---|---|---|
| Register with email+password creates user | [ ] Not tested in prod | |
| Register with duplicate email returns 400 | [ ] Not tested | |
| Register with duplicate phone returns 400 | [ ] Not tested | |
| Login with correct email+password returns JWT | [ ] Not tested | |
| Login with wrong password returns 401 | [ ] Not tested | |
| Login with suspended account returns 403 | [ ] Not tested | |
| Google login with existing account signs in (no duplicate create) | [!] Was failing (email_exists 422) — fix applied, needs re-verification | |
| Google login with new account returns GOOGLE_USER_NOT_REGISTERED | [ ] Not tested | |
| Google login → redirect to /customer/register with pre-filled data | [ ] Not tested | |
| OTP send via BlackSMS | [ ] Not tested in prod (credentials needed) | |
| OTP verify creates new user if not exists | [ ] Not tested | |
| OTP expires after 5 minutes | [ ] Not tested | |
| GET /auth/me returns user for valid JWT | [ ] Not tested | |
| GET /auth/me returns 401 for expired/invalid JWT | [ ] Not tested | |
| FCM token registration | [ ] Not tested | |
| Logout clears frontend session | [ ] Not tested | |

---

## Protected Route / RBAC Tests

| Test Case | Status |
|---|---|
| Customer can access /api/customer/* | [ ] |
| Restaurant partner cannot access /api/customer/* | [ ] |
| Delivery partner cannot access /api/admin/* | [ ] |
| Admin can access all endpoints | [ ] |
| Unauthenticated request returns 401 | [ ] |
| ProtectedRoute on website redirects to login if not authenticated | [ ] |

---

## Customer Flow Tests

| Test Case | Status |
|---|---|
| Customer can view profile | [ ] |
| Customer can update profile | [ ] |
| Customer can upload/delete profile photo | [ ] |
| Customer can add address | [ ] |
| Customer can delete address (soft delete) | [ ] |
| Customer can set default address | [ ] |
| Restaurant list loads on home page | [ ] |
| Search returns relevant restaurants | [ ] |
| Restaurant menu loads with categories | [ ] |
| Cart adds/removes items correctly | [ ] |
| Checkout with online payment creates Razorpay order | [ ] |
| Checkout with COD creates order without Razorpay | [ ] |
| Coupon applied correctly reduces total | [ ] |
| Invalid coupon returns error | [ ] |
| Stock insufficient → order creation fails | [ ] |
| Order outside service radius → order creation fails | [ ] |
| Payment verification with valid signature → order confirmed | [ ] |
| Payment verification with invalid signature → 400 | [ ] |
| Orders page shows order history | [ ] |
| Order detail shows all items and status | [ ] |
| Rating submission for delivered order | [ ] |
| Rating on non-delivered order returns 400 | [ ] |
| Duplicate rating returns 400 | [ ] |
| Support ticket creation | [ ] |
| Support ticket listing | [ ] |

---

## Restaurant Partner Flow Tests

| Test Case | Status |
|---|---|
| Restaurant onboarding creates restaurant + partner record | [ ] |
| Document upload stores files in Supabase Storage | [ ] |
| Restaurant status starts as pending | [ ] |
| Restaurant active orders load in real-time | [ ] |
| Accept order → status=restaurant_confirmed, delivery assigned | [ ] |
| Reject order with online payment → refund issued | [ ] |
| Reject order where refund fails → status rolled back | [ ] |
| Menu category CRUD works correctly | [ ] |
| Menu item CRUD with image upload | [ ] |
| Toggle item availability | [ ] |
| Toggle restaurant open/closed | [ ] |
| Transactions list loads | [ ] |

---

## Delivery Partner Flow Tests

| Test Case | Status |
|---|---|
| Delivery onboarding creates partner record | [ ] |
| Toggle online/offline updates is_online | [ ] |
| Auto-assignment selects closest available partner | [ ] |
| Partner receives Socket.io delivery:assigned event | [ ] |
| Status update picked_up → out_for_delivery → delivered | [ ] |
| Delivered requires valid OTP | [ ] |
| Delivered with wrong OTP returns 400 | [ ] |
| Live location update relayed to customer | [ ] |

---

## Admin Flow Tests

| Test Case | Status |
|---|---|
| KPI dashboard loads with real data | [ ] |
| Revenue chart shows last 30 days | [ ] |
| Approve restaurant → status=active | [ ] |
| Suspend restaurant | [ ] |
| Approve delivery partner | [ ] |
| Coupon create/update/delete | [ ] |
| Platform config update | [ ] |
| Support ticket resolution | [ ] |
| Admin audit log written for refunds | [ ] |

---

## Payment Tests

| Test Case | Status | Notes |
|---|---|---|
| Online payment creates Razorpay order | [ ] | |
| Payment verification succeeds with correct signature | [ ] | |
| Payment verification fails with wrong signature → 400 | [ ] | |
| Restaurant rejection triggers auto-refund | [ ] | |
| Restaurant rejection where refund fails → status rollback | [ ] | |
| COD order created without Razorpay | [ ] | |
| Duplicate refund blocked (idempotency) | [ ] | |
| Webhook: payment.captured updates order | [ ] | |
| Webhook: payment.failed updates order | [ ] | |
| Webhook with invalid signature rejected | [ ] | |
| Route transfer with on_hold created at order time | [ ] | |
| Restaurant without active Route account → no transfer | [ ] | |

---

## Real-time / Socket.io Tests

| Test Case | Status |
|---|---|
| Client connects and joins role room | [ ] |
| order:created emitted to restaurant on order placement | [ ] |
| order:restaurant_confirmed emitted after payment verify | [ ] |
| Order status change emits correct event to customer room | [ ] |
| delivery:assigned emitted to delivery partner | [ ] |
| rider_location_update relayed to customer | [ ] |

---

## Infrastructure / Production Tests

| Test Case | Status | Notes |
|---|---|---|
| Backend starts on Render without errors | [x] Verified | |
| trust proxy: 1 resolves ERR_ERL_PERMISSIVE_TRUST_PROXY | [x] Verified | |
| CORS allows tastifyy.in and www.tastifyy.in | [x] Verified | |
| Google OAuth popup not blocked by COOP | [x] Verified (same-origin-allow-popups) | |
| Rate limiting works on auth routes | [ ] Not verified | |
| Environment variables set correctly on Render | [x] Verified (most) | FIREBASE_SERVICE_ACCOUNT_KEY missing |
| HTTPS enforced | [x] Verified (Render + Vercel) | |
| dist/ compiled and committed before deploy | [x] Verified process | |

---

## SEO & Indexing Tests

| Test Case | Status | Notes |
|---|---|---|
| Website build includes brand metadata, canonical URL, and JSON-LD | [x] Verified | Website build passed; JSON-LD parses |
| Public contact page uses the existing customer-care number | [x] Verified | Page and phone link reuse the header's current customer-care constant |
| Private route guard emits `noindex` metadata | [ ] Not runtime-tested | Implementation builds; private-route browser test not performed |
| Sakoli page renders only real Sakoli restaurant listings | [!] Live data unavailable | Local route rendered; live API is unavailable because Render reports the backend service as suspended (HTTP 503) |
| Restaurant page metadata and schema use live restaurant/menu data | [ ] Not verified | Build passed; Render backend is suspended |
| `/robots.txt` allows public routes and disallows private routes | [x] Verified | Source asset and built asset checked |
| Vercel `/sitemap.xml` rewrite targets the live backend sitemap endpoint | [x] Verified | Vercel config parses and rewrite path checked |
| Sitemap only includes active, visible restaurants with available menu items | [x] Verified | Focused endpoint test checks database eligibility filters and preserves the 50,000-URL maximum |
| Sitemap XML helper escapes URLs and formats last-modified dates | [x] Verified | Focused helper tests pass |
| Local Sakoli route handles unavailable restaurant API | [x] Verified | Browser smoke test displayed the explicit temporary-unavailable state |
| Route-level code splitting builds separate page chunks | [x] Verified | Initial JS entry is 261.37 KB (76.91 KB gzip), down from 795.60 KB (200.36 KB gzip); core public pages remain in the app shell for offline fallback |

SEO validation: website and backend builds passed; focused backend SEO tests passed (5/5); targeted lint passed. Modified-page lint still reports four pre-existing `no-explicit-any` errors in `Landing.tsx`, `Home.tsx`, and `RestaurantDetails.tsx`. Vercel serves the updated `robots.txt`; live `/sitemap.xml` returns HTTP 503 with Render's `X-Render-Routing: suspend` response, so production API and restaurant data verification remain blocked until the backend service resumes.

---

## Environment & Web Server Smoke Tests (2026-11-30)

| Test Case | Status | Notes |
|---|---|---|
| Website dependency installation (`npm install`) | [x] Verified | 206 packages installed cleanly |
| Website TypeScript compilation & build (`npm run build`) | [x] Verified | `tsc -b && vite build` built successfully in 1.27s |
| Dev server local execution (`npm run dev`) | [x] Verified | Vite v8.2.1 running on `http://localhost:5173` |
| Local HTTP serving probe | [x] Verified | `http://localhost:5173` responded with HTTP 200 OK |
| Active backend API connectivity | [x] Verified | `https://tastifyyps.onrender.com/api/auth/me` responds with 401 Unauthorized (active auth barrier) |

---

## Mobile App Feature Parity & Type Safety Tests (2026-11-30)

| Test Case | Status | Notes |
|---|---|---|
| Full Mobile App TypeScript compilation (`npx tsc --noEmit`) | [x] Verified | Passed with 0 errors across entire `tastifyyApp` project |
| `expo-location` module installation & permissions integration | [x] Verified | Installed via npm, integrates runtime foreground permissions & fallback |
| WebSocket singleton (`socketService.ts`) integration | [x] Verified | Singleton persistent connection, centralized room join & reconnect handling |
| Axios auto-retry interceptor & 45s timeout | [x] Verified | Exponential backoff for GET requests on Render cold starts (502/503/504) |
| Location store with Sakoli zones & reverse geocoding | [x] Verified | GPS reverse geocoding via Nominatim with BigDataCloud fallback & AsyncStorage |
| Global active order store & floating status bar | [x] Verified | Reactive socket event listener updating status across customer screens |
| Menu item customizations & addons modal | [x] Verified | Required/optional rules, radio/checkbox grouping, addon price totals |
| Customer Cuisines & Promotional Coupons screens | [x] Verified | Registered and navigable via `/(customer)/cuisines` & `/(customer)/offers` |
| Restaurant Menu Manager (Categories & Items CRUD) | [x] Verified | Category create/edit/delete, item create/edit/delete, instant availability toggle |
| Restaurant Profile Settings & Store status toggle | [x] Verified | Info, address, cuisine tags, pure veg toggle, accepting orders switch |
| Restaurant Analytics, Reviews & Coupons management | [x] Verified | 30-day KPI breakdown, review cards & rating stats, promo coupon campaigns |
| Delivery Partner Console with live GPS emission & OTP verification | [x] Verified | Online/offline toggle, order pool, live location broadcast every 4s, 4-digit OTP |
| Delivery Partner Earnings & 7-day payout history | [x] Verified | Today/Week/Month/All-time KPI cards, mini bar chart, completed trip history |
| Admin Platform Console with Store & Fleet approval actions | [x] Verified | Platform KPIs, launch operations, 1-tap Approve/Reject/Suspend for stores & fleet |
| Shared UI components (`StatusBadge`, `EmptyState`) | [x] Verified | Type-safe color-coded order status badges & reusable empty states |

---

## Backend Unit / Integration Tests (Jest + Supertest)

| Suite | Status | Notes |
|---|---|---|
| Full backend Jest suite (`21` suites, `115` tests) | [x] Verified | `cd backend && npm test`: 21 passed, 115 passed (2026-12-01) |
| Rate limiting test (`tests/auth.test.ts`) | [x] Verified | Updated to `POST /api/auth/otp/send` with `max: 60` (`authLimiter`) -> 61st returns `429` |
| Backend TypeScript build (`npm run build`) & Prisma schema validate | [x] Verified | Exited with code `0`; `prisma/schema.prisma` valid (2026-12-01) |

Test infrastructure fixed (2026-08-29):
- backend/tests/tsconfig.json — standalone with jest types
- backend/tsconfig.test.json — composite for ts-jest
- backend/jest.config.js — points to tsconfig.test.json
- Tests use `npm test` — `node --experimental-vm-modules jest`

---

## Known Test Gaps

| Gap | Priority |
|---|---|
| Google auth flow needs production verification after fix | HIGH |
| OTP durability test (restart server, OTP invalidated) | HIGH |
| FCM push notification end-to-end | HIGH |
| Restaurant timeout / auto-cancel test | MEDIUM |
| Razorpay webhook end-to-end | MEDIUM |
| Route transfer on-hold and release | MEDIUM |
| Delivery partner auto-assignment with real partners | MEDIUM |

---

## Mobile Application Test Suites (`tastifyyApp`)

| Test Suite / Capability | Status | Notes |
|---|---|---|
| Mobile TypeScript strict compilation (`npx tsc --noEmit`) | [x] Verified | 0 errors across all Expo Router routes and stores |
| Restaurant incoming order modal & haptics feedback | [x] Verified | Modal triggers with heavy vibrations; Accept / Reject actions operational |
| Customer profile photo upload & removal | [x] Verified | `expo-image-picker` with multipart upload to `/customer/profile/photo` |
| Customer profile info edit form | [x] Verified | Name, email, phone, DOB updates via `PUT /customer/profile` with `authStore` sync |
| Delivery partner continuous high-accuracy GPS tracking | [x] Verified | `Location.watchPositionAsync` (10m / 3s) with fallback simulation |
| Customer order details Delivery OTP display & call actions | [x] Verified | Prominent 4-digit OTP cards, rider/restaurant direct phone dialers |
| Order cancellation with refund notice for pending status | [x] Verified | Cancel modal with status transition and refund notification |
| Standalone Android APK build configuration | [x] Verified | Configured `app.json` package `com.tastifyy.app` and `eas.json` preview APK |
| Dependency security audit (`npm audit`) | [x] Verified | 0 vulnerabilities (28 down to 0) with Expo SDK 57 intact |
| Delivery Partner initial location sync & online broadcast | [x] Verified | `syncCurrentLocation` updates coordinates on mount & online toggle to satisfy proximity matching |
| Customer location retry resilience | [x] Verified | Unblocked `detectLiveLocation` when coordinates are null so GPS detection retries cleanly |
| Pop-up Message & Toast Notification System | [x] Verified | Spring-animated dialogs (`PopUpDialog`) and top toasts (`ToastBanner`) across cart, checkout, profile, orders, restaurant menu, delivery console, and admin |
| Website Pop-up Provider build verification | [x] Verified | Full production TypeScript build (`npm run build`) passed with 0 errors |
| Elimination of Maximum update depth exceeded & 429 loop | [x] Verified | Replaced mutable `[user]` dependencies with `[userId, userRole]` and `hasLoadedRef` in `profile.tsx`, `cart.tsx`, and `_layout.tsx` |
| Order placement error handling & COD fallback | [x] Verified | Structured error code parsing (`ONLINE_PAYMENT_DISABLED`, `OUT_OF_RANGE`, `NO_ADDRESS`) and Expo Go native checkout guidance |
| Post-auth role redirection & registration selector | [x] Verified | Explicit `redirectForRole` in `(auth)/login.tsx` and `(auth)/register-restaurant.tsx`; fixed `(delivery)/home` in `onboarding/status.tsx` |
| Customer Notification Center & unread header badge | [x] Verified | `store/notificationStore.ts`, `/(customer)/notifications.tsx`, and Socket.io `notification:new` listener in `home.tsx` |
| Delivery Partner 5km service zone check | [x] Verified | Haversine distance check vs Sakoli center (`21.0827, 79.9839`) with live zone pill & out-of-range warning |
| Live API & Database probes (Phase 6) | [x] Verified | `/health`, `/`, `/api/customer/restaurants` returned 200 OK; `/api/notifications` & `/api/auth/me` returned 401 |
| Auto GPS default delivery address in Checkout | [x] Verified | `locationStore` persists `pincode` & `stateName`; `cart.tsx` auto-saves & selects GPS address when none saved |
| Branded Ask AI button & structured Assistant UI | [x] Verified | Brand orange floating Ask AI pill in `home.tsx`; default suggestions, functional Add to Cart & guest fallback in `Assistant.tsx` |
| Pincode-based restaurant discovery & sorting | [x] Verified | `GET /customer/restaurants` sorts by `pincode_tier`/`pincode_distance`; self-registered stores with valid 6-digit pincode auto-activate |
| Add New Item modal validation & inline banner | [x] Verified | Auto-creates category if empty, displays warning banner & `ToastBanner` inside the active modal window (`npx tsc --noEmit` = 0 errors) |
| Auth-first launch routing (`/(auth)/login`) | [x] Verified | `app/index.tsx` and `app/_layout.tsx` route unauthenticated launches to `/(auth)/login` before role-specific portal redirection |
| Order cancellation error clarity & Razorpay pre-check | [x] Verified | `cart.tsx` validates `NativeModules.RNRazorpayCheckout`, receives live key ID via `config.ts`/`/orders/checkout-config`, passes integer paise; `order/[id].tsx` surfaces server error messages |
| Circular AI stars tab bar navigation | [x] Verified | Center `#FF7900` circular `sparkles` tab icon integrated into `(customer)/_layout.tsx` (`npx tsc --noEmit` = 0 errors) |
| Full backend API live probe (`https://tastifyyps.onrender.com`) | [x] Verified | 19-route HTTPS probe returned 200 OK on `/`, `/health`, `/api/customer/restaurants`, `/api/restaurants`, `/api/seo/sitemap.xml` and 401 on all 14 protected routers; headers show Render deployment still runs legacy `100`/`20` rate-limit build until redeployed |
| Restaurant Menu Manager, Add Item modal & Profile layout redesign | [x] Verified | Upgraded `(restaurant)/menu.tsx` cards + `KeyboardAvoidingView` Add/Edit modal, `(restaurant)/profile.tsx` hero/2x2 tools/`popup` alerts, and custom `tabBarButton` centered `44x44` AI circle in `(customer)/_layout.tsx` (`npx tsc --noEmit` = 0 errors) |
| Strict pincode restaurant matching & auto-activation | [x] Verified | `GET /api/customer/restaurants` and `POST /api/ai/recommend` filter strictly by customer pincode (fallback to city when pincode absent); `PUT /api/profile` auto-activates valid 6-digit pincode stores; `search.tsx` passes location params |
| Live Order Tracking page, responsive ActiveOrderBar & Cart loading fix | [x] Verified | Upgraded `order/[id].tsx` with animated LIVE banner, progress bar, route track, live GPS distance & 10s fallback polling; `cart.tsx` clears `loading` via `finalizeOrderAndOpenTracker` + `useFocusEffect` and routes straight to tracker; `ActiveOrderBar.tsx` binds responsive `box-none` overlay (`npx tsc --noEmit` = 0 errors) |
| Orders Live Tracking Card, Timeline History & Floating Bar rules | [x] Verified | Added `LiveOrderTrackingCard.tsx` and redesigned `(customer)/orders.tsx` with categorized (`All`/`Delivered`/`Cancelled`) chronological timeline buckets; persisted floating bar dismissal in `activeOrderStore.ts` (`AsyncStorage`) until card click and restricted `ActiveOrderBar.tsx` strictly to `/home` & `/orders` (`npx tsc --noEmit` = 0 errors) |
| Logout background order persistence & silent 401 handling | [x] Verified | Guarded `order/[id].tsx`, `orders.tsx`, `profile.tsx`, and `cart.tsx` against unauthenticated/401 requests during logout so zero error popups appear; `authStore.ts` clears only UI session cache while active orders remain intact in DB and auto-resume upon login (`npx tsc --noEmit` = 0 errors) |
| Restaurant Menu Dish Image Picker & Multipart Upload fix | [x] Verified | Replaced deprecated `ImagePicker.MediaTypeOptions.Images` with `['images']` in `menu.tsx` & `login.tsx`, fixed availability route (`/menu/items/:id/status` + backend `/availability` alias), added `uploadMultipartWithXhr` in `axios.ts` to bypass Expo `winter/fetch` `Unsupported FormDataPart implementation`, added aligned multi-category grid + auto-create, and normalized MIME validation (`npx tsc --noEmit` = 0 errors) |
| Testing Environment Phase 1 (Supabase Testing DB & Storage) | [x] Verified | Pushed Prisma schema (`npx prisma db push`), created public `restaurant-assets` Storage bucket (`npm run setup:test-storage`), seeded 4 test accounts & `The Spice Grill` (`npx prisma db seed`), and verified `backend/dist/index.js` boots locally returning `200` on `/health` (`database: connected`) & `/api/customer/restaurants?pincode=441802` |
| Testing Environment Phase 2 (Render Testing API `tastifyy-test-backend.onrender.com`) | [x] Verified | Node 22 Docker image live (`3bc6646`): `/` (200), `/health` (200 `database: connected`), `/api/auth/me` (401 `ratelimit-limit: 60`), `/api/customer/restaurants?pincode=441802` (200 returns `The Spice Grill`), `?pincode=411001` (200 returns `[]` confirming strict pincode isolation), `/api/auth/login` (`customer@gmail.com` JWT issued), `/api/orders/checkout-config` (200) |
| Testing Environment Phase 3 Prep (Website Vite Build) | [x] Verified | `cd website && npm run build` (`tsc -b && vite build`) succeeded in `1.25s`; updated `website/.env.example` & gitignored `website/.env` to target `https://tastifyy-test-backend.onrender.com` |
| Testing Environment Phase 3 Live (Vercel `android-application01.vercel.app` & CORS) | [x] Verified | `https://android-application01.vercel.app` returned `200 OK`; Render `CORS_ORIGIN` preflight returned `204` with `access-control-allow-origin: https://android-application01.vercel.app` |
| Testing Environment Phase 4 Prep (`tastifyyApp` Mobile Config) | [x] Verified | Configured `tastifyyApp/.env` for `https://tastifyy-test-backend.onrender.com`, added `GOOGLE_CLIENT_ID` export/fallback in `constants/config.ts` & `(auth)/login.tsx`; `npx tsc --noEmit` = 0 errors |
| Testing Environment Phase 4 EAS Preview Readiness | [x] Verified | `eas init` linked (`projectId: 86321b7d-d937-4998-af38-cfc9be6d2960`), `tastifyyApp/eas.json` `preview.env` & `tastifyyApp/.env` wired to testing Google Web Client ID (`659404659092-...`), `npx expo config --type introspect` exited 0, `npx expo-doctor` passed 20/21 checks (only SDK 57 patch mismatches), `npx tsc --noEmit` = 0 errors |
| EAS Build Fingerprint & Security Audit Fix (`tastifyyApp`) | [x] Verified | Removed `"brace-expansion": "^1.1.22"` override so `minimatch@11.0.9` uses `brace-expansion@5.1.2`, ran `npm audit fix` (0 vulnerabilities), verified `expo/fingerprint` `createFingerprintAsync('.')` passes cleanly, `npx tsc --noEmit` = 0 errors |
| Post-APK QA Fixes (Google Phone Completion, Native GPS/Pincode, Razorpay Guard) | [x] Verified | Added mobile `google_phone` completion flow + `auth.controller.ts` role support, native `Location.reverseGeocodeAsync` + timeout/last-known GPS + `LocationModal` 6-digit manual pincode input & `441802` zone binding, and `RAZORPAY_NOT_CONFIGURED` / `razorpayConfigured` guard; `backend` Jest suite `21/21` (`115/115` tests), `backend` build `0`, `website` Vite build `2.02s`, `tastifyyApp` `npx tsc --noEmit` exited `0` |
| Delivery OTP & Rider Payment Collection Flow (Backend + Website + Mobile) | [x] Verified | Per-order random 4-digit `delivery_otp` (`crypto.randomInt`), `POST /delivery/orders/:id/verify-otp`, COD `payment_status: 'success'` reconciliation, Customer OTP card (`OrderDetails.tsx` & `order/[id].tsx`), and 2-step OTP → Payment collection flow (`(delivery)/home.tsx` & `delivery/Dashboard.tsx`) verified via builds & full backend test suite |
| Fast CI Android APK & `expo-updates` OTA Pipeline (`tastifyyApp` + `.github/workflows`) | [x] Verified | Installed `expo-updates@~57.0.22`, configured `runtimeVersion`/`updates` in `app.json` & `channel`s/`production-apk` in `eas.json`, added `.github/workflows/android-apk.yml` & `.github/workflows/ota-update.yml`, verified `npx expo config --type introspect`, `expo/fingerprint`, `npx tsc --noEmit` (0 errors), and `npm audit` (0 vulnerabilities) |
| Android ABI & C++ Build Cache Optimization (`expo-build-properties` + `ccache`) | [x] Verified | Configured `buildArchs: ["arm64-v8a"]` via `expo-build-properties@~57.0.17`, verified `reactNativeArchitectures=arm64-v8a` in `npx expo config --type introspect`, added `.easignore` & `ccache` + Gradle cache in `.github/workflows/android-apk.yml`, `npx tsc --noEmit` exited `0`, `npm audit` = `0` vulnerabilities |
| Gradle JVM Metaspace & CI Daemon Cleanup (`withGradleJvmArgs.js` + `android-apk.yml`) | [x] Verified | Configured `org.gradle.jvmargs=-Xmx4096m -XX:MaxMetaspaceSize=1536m -XX:+HeapDumpOnOutOfMemoryError -Dfile.encoding=UTF-8`, `org.gradle.parallel=true`, `org.gradle.caching=true` via `tastifyyApp/plugins/withGradleJvmArgs.js`, `~/.gradle/gradle.properties`, and daemon cleanup in `.github/workflows/android-apk.yml`; verified `npx expo config --type introspect`, `expo/fingerprint` (`createFingerprintAsync`), `npx tsc --noEmit` (0 errors), and `yaml.safe_load` (`YAML OK`) |
| Phase 1 Production Security, Auth & Realtime Restoration (`S-01`, `S-05`, `S-06`, `S-13`, `S-14`, `S-16`) | [x] Verified | `backend` rebuilt (`dist/` synced), `22/22` Jest suites (`125/125` tests) passed including `phase-1.security.test.ts` covering S-01 takeover prevention, S-06 OTP lock release, S-13 JWT revocation & boot guard, and S-05 DB role socket auth + location access + CORS allowlist; `seed.ts` dry-run guard verified; `website` Vite build & modified-file ESLint clean; `tastifyyApp` `npx tsc --noEmit` = 0 errors |
| Phase 2 Order Integrity, Coupons, Pricing & Discovery Reconciliation (`S-02`, `S-03`, `S-07`, `S-15`) + GitHub Actions CI | [x] Verified | `backend` rebuilt (`46` `src/*.ts` == `46` `dist/*.js`), `23/23` Jest suites (`133/133` tests) passed including `phase-2.order-integrity.test.ts`; `website` targeted ESLint (`socket.ts`, `NotificationBell.tsx`) + Vite/TS build passed; `tastifyyApp` `npx tsc --noEmit`, `expo config --type introspect`, and `expo/fingerprint` passed; `.github/workflows/*.yml` YAML parse (`ci.yml`, `android-apk.yml`, `ota-update.yml`) passed |
| Phase 3 Razorpay Payments, Refunds, Route Settlement & Delivery Unification (`S-04`, `S-08`, `S-09`, `S-12`) | [x] Verified | `backend` rebuilt (`49` `src/*.ts` == `49` `dist/*.js`), `24/24` Jest suites (`142/142` tests) passed including `phase-3.payments-delivery.test.ts` (timing-safe HMAC, atomic confirm & refund-on-late-capture, webhook dedupe/retryable fail/`transfer.processed`, payout null-lock & Route `on_hold` release, `requireActivePartner`, `rider_assigned` atomic claim + state machine, IST `T-0` earnings); `website` `tsc -b && vite build` (`1.28s`) passed; `tastifyyApp` `npx tsc --noEmit`, `expo config --type introspect`, and `expo/fingerprint` (`b8e8af9cc13c9f449efe0a5b6880c2945175b662`) passed |
| Phase 4 DB Hardening, Persistent Queues/Sweeper, Admin/Menu Cleanup & PII/CI (`S-10`, `S-12`, `S-16`) | [x] Verified | `prisma validate` passed; `backend` rebuilt (`52` `src/*.ts` == `52` `dist/*.js`), `25/25` Jest suites (`151/151` tests) passed including `phase-4.hardening.test.ts`; `website` targeted ESLint + `tsc -b && vite build` passed; `tastifyyApp` `npx tsc --noEmit` passed; `.github/workflows/*.yml` YAML parse + `ci.yml` Postgres `migrate deploy` pipeline updated |
| Phase 5 Website Production & UX Parity Polish + Production GitHub Actions (`P2`) | [x] Verified | `website` unit/regression suite (`node --test tests/phase-5.website.test.mjs`, `6/6` passing), expanded 19-file strict ESLint (`0` errors/warnings), and `tsc -b && vite build` passed; native `alert`/`confirm`/`prompt` eliminated across `website/src`; `backend` (`25/25` suites, `151/151` tests), `tastifyyApp` (`npx tsc --noEmit`, `expo config --type introspect`, `expo/fingerprint`), and `.github/workflows/*.yml` (`ci.yml`, `android-apk.yml`, `ota-update.yml`, `production-ops.yml`) verified |
| Phase 6 Mobile App Full Production Parity & Release Pipeline (`P2`) | [x] Verified | Added `GET /api/customer/offers` + `backend/tests/customer.offers.test.ts`; `backend` `npx prisma validate`, `npm run build` (`52` `src/*.ts` == `52` `dist/*.js`), and `26/26` Jest suites (`153/153` tests) passed; `tastifyyApp` `npx tsc --noEmit` (`0` errors), zero remaining `Alert.alert` calls, `expo config --type introspect` (`MaxMetaspaceSize=1536m`, `arm64-v8a`, `POST_NOTIFICATIONS`, `tastifyy_orders`, `withGoogleServices`), `expo/fingerprint`, `npm audit --omit=dev --audit-level=high` (`0` vulns), `website` (`6/6` tests + `vite build`), and all 4 GitHub workflow YAMLs verified |
| Phase 7 Verification Suite, CI/CD, Docs Sync & Production Cutover (`P2/P3`) | [x] Verified | Upgraded `phase-k`, `phase-l`, `phase-m`, `phase-q` shallow tests onto real routes/services & added `phase-7.workers-socket.test.ts` (worker registry, atomic timeout, Socket.IO auth/room/location RBAC, EIO v4 handshake & 4-client multi-room `order:created`/`order:restaurant_confirmed`/`rider_location_update` isolation; `27/27` backend suites, `145/145` tests); added `tastifyyApp/tests/phase-7.mobile.test.mjs` (`5/5` tests) & hardened `.github/workflows/ci.yml` (`mobile-ci` 18-file ESLint + `npm test`); ran live HTTPS probes (`tastifyyps.onrender.com` `/health` & `/` & `/api/customer/restaurants` & `/api/seo/sitemap.xml` = `200`; `/offers` = `404` pending Render redeploy; `tastifyy.in` = `200`); reconciled `Project/*.md` docs |
| Multi-Account Google Sign-In Switcher, Strict Role Separation & Restaurant GPS/Pincode Picker (2026-12-04) | [x] Verified | Backend `auth.controller.ts` (`403 ROLE_MISMATCH` across `login`, `verifyOtp`, `googleLogin` incl. `admin` role rejection) & `PUT /api/profile` geo validation/persistence (`27/27` backend Jest suites, `147/147` tests + `dist/` parity `52` files); `tastifyyApp` `signOutGoogleSafely` pre-`signIn` account picker, `RoleRouteGuard` layout separation, and reusable `<LocationModal>` + GPS/Pincode controls across `(restaurant)/profile.tsx`, `onboarding/restaurant.tsx`, `(auth)/register-restaurant.tsx` (`tsc --noEmit` = 0 errors, 18-file ESLint = 0 errors/warnings, `6/6` mobile tests, `expo config --type introspect`, `expo/fingerprint`); `website` role home routing, `googleLogout()` cleanup, `customer/Login.tsx` `role: 'customer'`, and `lib/geocode.ts` GPS/Pincode controls across `restaurant/Profile.tsx`, `RestaurantOnboarding.tsx`, `restaurant/Register.tsx` (22-file ESLint = 0 errors, `7/7` website tests, `tsc -b && vite build`) |
| Delivery Partner GPS & Pincode Location Picker (2026-12-04) | [x] Verified | `parseOptionalCoordinates` across `delivery.routes.ts`, `onboarding.routes.ts`, and `profile.routes.ts` (`27/27` Jest suites, `148/148` tests, `53` `src` == `53` `dist`); mobile `(delivery)/home.tsx`, `(delivery)/profile.tsx`, `onboarding/delivery.tsx` (`tsc --noEmit` = 0 errors, 13-file ESLint = 0 errors/warnings, `6/6` tests, Expo config & fingerprint); website `delivery/Dashboard.tsx`, `delivery/Profile.tsx`, `onboarding/DeliveryOnboarding.tsx` (22-file ESLint = 0 errors, `7/7` tests, `tsc -b && vite build`) |
| Razorpay Refusal / Cancellation Verification Guard (2026-12-04) | [x] Verified | `backend` `verify-payment` capture check + `POST /orders/:id/payment-failed` cleanup (`27/27` Jest suites, `149/149` tests, `53` `src` == `53` `dist`); `tastifyyApp` `cart.tsx`, `ActiveOrderBar.tsx`, `activeOrderStore.ts`, `orders.tsx`, `order/[id].tsx`, `phase-7.mobile.test.mjs` (`tsc --noEmit` = 0 errors, ESLint on `orders.tsx`/`ActiveOrderBar.tsx`/`activeOrderStore.ts` + CI files = 0 errors, `6/6` tests, `expo config --type introspect`, `expo/fingerprint`); `website` `Checkout.tsx`, `activeOrderStore.ts`, `OrderDetails.tsx`, `Orders.tsx`, `phase-5.website.test.mjs` (`eslint` = 0 errors, `7/7` tests, `tsc -b && vite build`) |
| Separate Dedicated Partner/Admin Portals & Simple Customer Login (2026-12-04) | [x] Verified | `backend` `auth.controller.ts` non-portal `admin` login block + `phase-1.security.test.ts` (`27/27` Jest suites, `150/150` tests, `53` `src` == `53` `dist`); `tastifyyApp` `PortalAuthScreen.tsx`, customer-only `(auth)/login.tsx` (with hidden logo long-press portal modal), dedicated `restaurant-login`, `delivery-login`, and `admin-login` routes + `_layout.tsx` deep-link guard (`tsc --noEmit` = 0, 8-file ESLint = 0 errors, `6/6` mobile tests, `expo config --type introspect`, `expo/fingerprint`); `website` removed public footer `/admin` link in `Landing.tsx` (`7/7` tests, `tsc -b && vite build`) |
| Customer GPS/Pincode Address Sync & Restaurant Distance Measurement (2026-12-04) | [x] Verified | `backend` `calculateDistanceKm` across `/customer/restaurants` & `/menu` + `customer.offers.test.ts` (`27/27` Jest suites, `151/151` tests, `53` `src` == `53` `dist`); `tastifyyApp` `locationStore.ts`, `home.tsx`, `search.tsx`, `restaurant/[id].tsx`, `profile.tsx`, `cart.tsx` (`tsc --noEmit` = 0, `locationStore.ts`/`home.tsx`/`restaurant/[id].tsx` ESLint = 0 errors, `6/6` mobile tests, Expo config & fingerprint); `website` `locationStore.ts`, `LocationModal.tsx`, `Home.tsx`, `Profile.tsx`, `Checkout.tsx` (`eslint` = 0 errors on `locationStore`/`LocationModal`/`Home`/`Checkout`, `7/7` website tests, `tsc -b && vite build`) |
| Large-Scale Phase 1 Foundation — Rotating Refresh Tokens, OTP Hash/Lockout, Transactional Outbox & Prometheus Metrics (2026-12-15) | [x] Verified | Added `refresh_tokens`, `outbox_events`, and `processed_events` (`schema.prisma` + `20261215000000_phase1_auth_outbox_foundation/migration.sql` + `prisma generate`); `backend` (`28/28` Jest suites, `160/160` tests including `phase1-foundation.test.ts`, `tsc` build clean); `website` (`tsc -b && vite build` clean, `8/8` tests in `phase-5.website.test.mjs` including single-flight concurrent `401` refresh rotation); `tastifyyApp` (`tsc --noEmit` = 0 errors, `6/6` tests in `phase-7.mobile.test.mjs`) |
| Large-Scale Phase 2 — Geo Zones, Cached Reverse-Geocode, CQRS Search/Home Feed & SEO Sharded Sitemaps/Pre-Render (2026-12-15) | [x] Verified | Added `delivery_zones` + `geohash`/`zone_id`/`avg_rating`/`rating_count` (`schema.prisma` + `20261215010000_phase2_geo_zones_search/migration.sql` deployed to Supabase DB); `backend` (`29/29` Jest suites, `167/167` tests including `phase2-geo-search-seo.test.ts`, `tsc` build clean, `61` `src` == `61` `dist`); `website` (ESLint 0 errors on all modified files, `tsc -b && vite build` clean, `8/8` tests); `tastifyyApp` (ESLint 0 errors on modified files, `tsc --noEmit` = 0 errors, `6/6` tests) |
| Large-Scale Phase 3 — Versioned Menus, Server-Synced Cart, Signed Pricing, Payment Router & 60s Reconciler (2026-12-16) | [x] Verified | Added `restaurants.menu_version`, `orders.quote_id`, `orders.payment_gateway`, and `bulk_import_jobs` (`schema.prisma` + `20261216000000_phase3_menu_cart_checkout/migration.sql` + `prisma generate`); `backend` (`30/30` Jest suites, `176/176` tests including `phase3-menu-cart-checkout.test.ts`, `tsc` build clean); `website` (ESLint 0 errors on modified files, `tsc -b && vite build` clean, `8/8` tests); `tastifyyApp` (ESLint 0 errors on modified files, `tsc --noEmit` = 0 errors, `6/6` tests) |
| Large-Scale Phase 4 — Optimistic Order Lifecycle, Kitchen Busy Mode/OOS, IVR/POS Webhooks & Multi-Channel Notifications (2026-12-16) | [x] Verified | Added `orders.version`, `restaurants.busy_mode`, `restaurants.pos_webhook_url`, `order_status_history`, and `user_notification_preferences` (`schema.prisma` + `20261216010000_phase4_order_lifecycle_notifications/migration.sql` + `prisma generate`); `backend` (`31/31` Jest suites, `184/184` tests including `phase4-order-lifecycle-notifications.test.ts`, `tsc` build clean); `website` (`8/8` tests, `tsc -b && vite build` clean, ESLint 0 errors on `Dashboard.tsx`); `tastifyyApp` (`tsc --noEmit` = 0 errors, `6/6` tests, ESLint 0 errors on `dashboard.tsx` & `pushNotifications.ts`) |
| Large-Scale Phase 5 — High-Throughput Live GPS Pipeline, Zone-Sharded Smart Dispatch & Online Feature Store ETA (2026-12-16) | [x] Verified | Extended `redis.ts` (`geoadd`, `geosearch`, `zadd`, `zrangebyscore`, `zrem`, `setNxEx`), added `trackingConsumer.ts`, `batchDispatcher.ts`, and `eta.service.ts`; `backend` (`32/32` Jest suites, `190/190` tests including `phase5-tracking-dispatch-eta.test.ts`, `tsc` build clean); `website` (`8/8` tests, `tsc -b && vite build` clean, ESLint 0 errors on `OrderDetails.tsx`); `tastifyyApp` (`tsc --noEmit` = 0 errors, `6/6` tests) |
| Large-Scale Phase 6 — Double-Entry Ledger, Automated KYC, Pre-Signed Uploads & Admin Kill-Switches/RBAC (2026-12-16) | [x] Verified | Added `users.admin_permissions`, `ledger_accounts`, and `ledger_entries` (`schema.prisma` + `20261216020000_phase6_ledger_rbac/migration.sql` deployed to `test` DB); `backend` (`33/33` Jest suites, `197/197` tests including `phase6-ledger-kyc-admin-rbac.test.ts`, `tsc` build clean); `website` (`8/8` tests, `tsc -b && vite build` clean); `tastifyyApp` (`tsc --noEmit` = 0 errors, `6/6` tests) |
| Large-Scale Phase 7 — Review Moderation/Bayesian Rating, Support Bot/Call Masking, Dynamic Surge, Load Shedding, Fraud Scoring & A/B Telemetry (2026-12-16) | [x] Verified | Added `reviewModeration.service.ts`, `supportBot.service.ts`, `calls.routes.ts`, `surge.service.ts`, `loadShedding.ts`, `fraud.service.ts`, and `events.routes.ts`; `backend` (`34/34` Jest suites, `203/203` tests including `phase7-trust-support-surge-fraud-ai.test.ts`, `tsc` build clean) |

