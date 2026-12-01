# Memory / AI Engineering Context — Tastifyy

```
Last Updated: 2026-11-23
Purpose: Quick context for AI agents and new developers
```

---

## What is Tastifyy?

A food delivery platform (like Swiggy/Zomato) built in India. It connects Customers, Restaurants, and Delivery Partners on a single platform. Live at https://www.tastifyy.in.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Website | React 19 + Vite 8 + TypeScript, React Router v7, Zustand |
| Mobile App | Expo SDK 54, React Native, expo-router, Zustand |
| Backend | Node.js + Express (TypeScript), Socket.io |
| ORM | Prisma 7 |
| Database | Supabase PostgreSQL |
| Auth | Supabase Auth (user creation) + custom HS256 JWT (sessions) |
| Google OAuth | `google-auth-library` (server-side ID token verification) |
| Payments | Razorpay (checkout + Route + webhooks) |
| Push Notifications | Firebase FCM (partial production) |
| SMS | BlackSMS (OTP) |
| File Storage | Supabase Storage |
| Maps / Distance | Haversine formula (in-code, no Maps API currently) |
| Deployment | Render (backend), Vercel (website), Expo EAS (mobile) |

---

## Repository Structure

```
tastifyy/
├── backend/          → API server. Entry: src/index.ts. Compiled to dist/. Render runs dist/index.js
├── website/          → React web app. Entry: src/main.tsx. Deployed to Vercel.
├── tastifyyApp/      → Expo mobile app. Entry: app/_layout.tsx.
└── Project/          → THIS FOLDER. All documentation.
```

---

## Key Architectural Decisions

1. **Auth tokens:** Custom HS256 JWTs signed with `JWT_SECRET`. Supabase creates the user, but we issue our own JWT. Raw Supabase tokens are NOT sent to clients.
2. **Trust proxy:** `app.set('trust proxy', 1)` — required for Render (not `true`, use `1`)
3. **CORS + Google OAuth popup:** `crossOriginOpenerPolicy: same-origin-allow-popups` in Helmet
4. **Google login:** If user exists → sign in. If not → return 404 + `GOOGLE_USER_NOT_REGISTERED` → frontend redirects to register page
5. **Restaurant partner resolution:** Auth middleware stores `user.id`. Menu/order routes find the restaurant by `RestaurantPartner.phone === user.phone`
6. **Delivery assignment:** Haversine-based proximity matching, forced assignment (no partner consent in MVP)
7. **Payment flow:** Order creation → Razorpay order → client checkout → `/verify-payment` → auto-confirm → restaurant accepts → assignment
8. **OTP storage:** In-memory Map (NOT Redis) — lost on server restart (known issue)
9. **dist/ is committed** — Render cannot run `tsc` at build time in current config, so compiled JS must be committed

---

## Important File Locations

| File | Purpose |
|---|---|
| `backend/src/index.ts` | Server setup, middleware, route registration |
| `backend/src/config/passport.ts` | JWT strategy (HS256 + RS256 dual support) |
| `backend/src/middlewares/auth.ts` | authenticate, authorizeRole |
| `backend/src/routes/auth.routes.ts` | All auth endpoints |
| `backend/src/routes/order.routes.ts` | Order lifecycle (huge file) |
| `backend/src/controllers/auth.controller.ts` | Login, register, Google login |
| `backend/src/controllers/payment.controller.ts` | Razorpay Route, refunds, payouts |
| `backend/src/services/assignment.service.ts` | Delivery partner assignment |
| `backend/src/services/notification.service.ts` | FCM push |
| `backend/src/services/sms.service.ts` | BlackSMS OTP |
| `backend/src/socket.ts` | Socket.io init + room management |
| `backend/prisma/schema.prisma` | Database schema (source of truth) |
| `website/src/App.tsx` | All web routes + GoogleOAuthProvider wrapper |
| `website/src/store/authStore.ts` | Zustand auth state for website |
| `tastifyyApp/app/_layout.tsx` | Root layout + role-based routing for mobile |

---

## Current Known Issues (as of 2026-09-12)

| Issue | Severity | Status |
|---|---|---|
| OTP stored in-memory — not durable | HIGH | Known, not fixed |
| FCM push needs FIREBASE_SERVICE_ACCOUNT_KEY in production | HIGH | Missing from Render env |
| No restaurant order timeout/auto-cancel/auto-refund | HIGH | NOT IMPLEMENTED |
| Google auth fix (email_exists 422) applied | MEDIUM | Applied, needs prod verification |
| Delivery partner payout not automated | MEDIUM | DB ready, not triggered |
| Orphaned orders from failed payments never cleaned | MEDIUM | NOT IMPLEMENTED |
| COD payment_status never updated to reflect collection | LOW | Known gap |
| Notifications table exists but no frontend inbox | LOW | NOT IMPLEMENTED |

---

## Development Workflow

```
1. Edit TypeScript source in backend/src/
2. Run: cd backend && npm run build   (outputs to dist/)
3. Commit dist/ along with src/ changes
4. git push → triggers Render auto-deploy
5. Render runs: node dist/index.js
```

Website: Vercel auto-deploys from git push. No build step needed to commit.
Mobile: Built with EAS Build. OTA updates via Expo.

---

## Environment Variables Required

Backend (on Render):
- DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY, SUPABASE_JWKS_URL
- JWT_SECRET
- GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
- RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET, RAZORPAYX_ACCOUNT_NUMBER
- BLACKSMS_AUTH_KEY, BLACKSMS_SENDER_ID
- CORS_ORIGIN
- FIREBASE_SERVICE_ACCOUNT_KEY (Added for production)
- REDIS_URL (Added for BullMQ and OTP)

Website (on Vercel):
- VITE_GOOGLE_CLIENT_ID
- VITE_API_URL (backend URL)

---

## Changelog Summary (Recent)

| Date | Change |
|---|---|
| 2026-12-02 | Optimized Android APK CI build speed (`tastifyyApp`, `.github/workflows/android-apk.yml`): Installed `expo-build-properties@~57.0.17` (0 audit vulnerabilities) and configured `android.buildArchs: ["arm64-v8a"]` in `tastifyyApp/app.json` to skip compiling unused `armeabi-v7a`/`x86`/`x86_64` NDK ABIs (4x C++ compile reduction); added `tastifyyApp/.easignore`; upgraded `.github/workflows/android-apk.yml` to remove redundant pre-`eas` `npm ci`, install/cache `ccache` (`CMAKE_C_COMPILER_LAUNCHER=ccache`, `CMAKE_CXX_COMPILER_LAUNCHER=ccache`), cache `~/.android/build-cache`, and pass Gradle JVM/parallel/caching tuning (`-Xmx4096m`). Verified `npx expo config --type introspect` (`reactNativeArchitectures=arm64-v8a`), `expo/fingerprint`, `npx tsc --noEmit`, and `npm audit`. |
| 2026-12-01 | Fixed Razorpay cancellation raw JSON error & hardened Google Sign-In phone completion (`tastifyyApp`, `website`): (1) Replaced raw JSON `Cancelled | {"error":...}` popup on Razorpay dismiss/failure in `tastifyyApp/app/(customer)/cart.tsx` and `website/src/pages/customer/Checkout.tsx` with a clean `"Transaction Unsuccessful"` popup/alert and bound website Razorpay checkout `key` to backend `razorpay_key_id`; (2) Hardened `GOOGLE_USER_NOT_REGISTERED` detection in `tastifyyApp/app/(auth)/login.tsx` to also match 404 + Google response profile metadata fallback (`email`, `name`, `photo`). Verified `npx tsc --noEmit` (0 errors) and `website` Vite build. |
| 2026-12-01 | Combined Fast GitHub Actions APK Build + `expo-updates` OTA pipeline for `tastifyyApp`: (1) Installed `expo-updates@~57.0.22` (0 audit vulnerabilities, SDK 57 preserved), configured `runtimeVersion.policy: "appVersion"` (`1.0.0`) & `updates.url` in `tastifyyApp/app.json`, and added `channel` mapping (`development`, `preview`, `production-apk`, `production`) in `tastifyyApp/eas.json` + ignored `/build`, `/*.apk`, `/*.aab` in `tastifyyApp/.gitignore`; (2) Added `.github/workflows/android-apk.yml` (`eas build --local --non-interactive` on `ubuntu-latest` preserving remote EAS Android Keystore / Google Sign-In SHA-1 while bypassing Expo Free Tier queue) and `.github/workflows/ota-update.yml` (1–2 min JS/UI OTA pushes via `eas update --channel`). |
| 2026-12-01 | Upgraded Delivery OTP generation, Customer OTP visibility, and 2-Step Rider OTP → Payment completion flow across Backend, Website, and Mobile (`backend/src/routes/order.routes.ts`, `backend/src/routes/delivery.routes.ts`, `tastifyyApp/app/(delivery)/home.tsx`, `tastifyyApp/app/(customer)/order/[id].tsx`, `website/src/pages/customer/OrderDetails.tsx`, `website/src/pages/delivery/Dashboard.tsx`): (1) Replaced hardcoded `'0001'` `deliveryOtp` with per-order cryptographically random 4-digit OTPs (`crypto.randomInt(1000, 10000)`); (2) Masked `delivery_otp` from delivery partner payloads while returning `order_items`, `picked_up`, and `rider_assigned` states cleanly; (3) Added `POST /api/delivery/orders/:id/verify-otp` (Step 1 OTP validation + payment summary) and upgraded `PATCH /api/delivery/orders/:id/status` (Step 2) + `PUT /api/orders/:id/status` to record `payment_status: 'success'` on COD delivery, emit Socket.io status/payment events, enqueue SMS delivery OTPs & rider payout; (4) Added Customer Delivery OTP + payment status card on Website `OrderDetails.tsx` & Mobile `order/[id].tsx`, and built 2-Step Verify OTP → Collect/Confirm Payment → Deliver UI on Mobile `(delivery)/home.tsx` and Website `delivery/Dashboard.tsx`. |
| 2026-12-01 | Fixed post-APK QA issues across mobile, website, and backend (`tastifyyApp`, `website`, `backend` + rebuilt `backend/dist/`): (1) Implemented Google Sign-In phone completion (`google_phone` UI step + role selector) in `tastifyyApp/app/(auth)/login.tsx` catching `GOOGLE_USER_NOT_REGISTERED` and allowing validated role assignment (`customer`/`restaurant_partner`/`delivery_partner`) in `backend/src/controllers/auth.controller.ts` `googleLogin`; (2) Upgraded `tastifyyApp/store/locationStore.ts` to use native `Location.reverseGeocodeAsync` first (plus Nominatim + BigDataCloud enrichment), added 10s GPS timeout + `getLastKnownPositionAsync` + `hasServicesEnabledAsync` guards in mobile & `tastifyyApp/app/(delivery)/home.tsx`, fixed `setZone` to assign `441802`/`Sakoli`/`SAKOLI_COORDS` (in both mobile and `website/src/store/locationStore.ts`), added `setManualPincode` and a 6-digit Pincode input/Apply bar in `tastifyyApp/components/LocationModal.tsx`; (3) Exposed `razorpayConfigured` in `GET /orders/checkout-config`, returned structured `503 RAZORPAY_NOT_CONFIGURED` in `POST /orders` when `RAZORPAY_KEY_ID` or `RAZORPAY_KEY_SECRET` is unset, and handled `RAZORPAY_NOT_CONFIGURED` / `razorpayConfigured` cleanly in `tastifyyApp/app/(customer)/cart.tsx`. Verified `cd backend && npm run build && npm test` (21/21 suites, 115/115 tests), `cd website && npm run build`, and `cd tastifyyApp && npx tsc --noEmit`. |
| 2026-12-01 | Fixed EAS Build `Failed to compute project fingerprint` crash (`(0 , brace_expansion_1.expand) is not a function`): Removed the conflicting global `"brace-expansion": "^1.1.22"` override in `tastifyyApp/package.json` (`overrides`), which had downgraded `minimatch@11.0.9`'s required `brace-expansion@^5.0.12` (named `{ expand }` export) to v1. Reinstalled dependencies (`brace-expansion@5.1.2`) and ran `npm audit fix` (`cross-spawn` -> 0 vulnerabilities), added `"appVersionSource": "local"` to `tastifyyApp/eas.json`, and verified `require('expo/fingerprint').createFingerprintAsync(...)` passes cleanly (`a772fedb...`) with `npx tsc --noEmit` = 0 errors. |
| 2026-12-01 | Completed Phase 4 EAS Preview APK Setup (`tastifyyApp`): Ran `eas init` (projectId `86321b7d-d937-4998-af38-cfc9be6d2960`, owner `mayank15` in `tastifyyApp/app.json`), configured isolated testing Google Cloud OAuth Web Client ID (`659404659092-4sit9srf6eu77bmo6cnj78l1mu47lqdh.apps.googleusercontent.com`) in `tastifyyApp/eas.json` (`preview.env`) and `tastifyyApp/.env`, ran `npx expo config --type introspect` and `npx expo-doctor` (20/21 checks; 7 SDK 57 patch mismatches kept locked to `~57.0.22`), and verified `cd tastifyyApp && npx tsc --noEmit` (0 errors). |
| 2026-12-01 | Verified Phase 3 Live Testing Web (`https://android-application01.vercel.app` + Render `CORS_ORIGIN` preflight `204`) and prepared Phase 4 Mobile Testing: (1) Added `GOOGLE_CLIENT_ID` export/fallback (`1028956766177-qvoti5b218bob87h3gou6uieosbghii0.apps.googleusercontent.com`) in `tastifyyApp/constants/config.ts` and wired `GoogleSignin.configure({ webClientId: GOOGLE_CLIENT_ID })` in `tastifyyApp/app/(auth)/login.tsx`; (2) Pointed gitignored `tastifyyApp/.env` to `https://tastifyy-test-backend.onrender.com`; verified `cd tastifyyApp && npx tsc --noEmit` (0 errors). |
| 2026-12-01 | Verified Phase 2 Live Testing Backend (`https://tastifyy-test-backend.onrender.com`) and prepared Phase 3 (Vercel Testing Web): (1) Verified live Render endpoints: `/health` (200 `database: connected`), `/api/auth/me` (401 `ratelimit-limit: 60`), `/api/customer/restaurants?pincode=441802` (200 returning `The Spice Grill`), `?pincode=411001` (200 returning `[]`), seeded login + `checkout-config` (200); (2) Updated `website/.env.example` (replacing suspended `tastifyy-ivyy.onrender.com`) and gitignored `website/.env` to point to `https://tastifyy-test-backend.onrender.com` & `https://xayinirsrbllugvashqz.supabase.co`; verified `cd website && npm run build` (`1.25s`). |
| 2026-12-01 | Fixed Render Docker Startup Crash (`Node.js detected but native WebSocket not found` on Node v20.20.2): Upgraded `backend/Dockerfile` base images in both `builder` and `runner` stages from `node:20-alpine` to `node:22-alpine`, added `openssl` to Alpine runner and copied `prisma.config.*`, pinned `"engines": { "node": ">=22" }` in `backend/package.json`, and added `NODE_VERSION: "22"` to `render.yaml`. Verified `npm run build` and `npx prisma validate`. |
| 2026-12-01 | Completed Deployment Phase 1 (Isolated Testing Supabase Database & Storage): Normalized testing `SUPABASE_URL` (base URL without `/rest/v1/`) and URL-encoded `DATABASE_URL` password in gitignored `backend/.env`; ran `npx prisma db push`, `npm run setup:test-storage` (`restaurant-assets` bucket created public), and `npx prisma db seed` (`admin@gmail.com`, `restaurant@gmail.com`, `delivery@gmail.com`, `customer@gmail.com`, and `The Spice Grill`); verified `backend/dist/index.js` returns `200` on `/health` and `/api/customer/restaurants?pincode=441802`. Ready for Phase 2 (Render testing backend). |
| 2026-12-01 | Prepared Phase 1 Testing Database & Storage tooling: (1) Fixed `backend/prisma/seed.ts` so seeded restaurant sets `approval_status: 'approved'`, `account_status: 'active'`, `visibility_status: 'visible'`, `operating_status: 'open'` and Sakoli longitude `79.9667`; (2) Added `backend/scripts/setup-testing-storage.ts` and `npm run setup:test-storage` to automatically create/configure the public `restaurant-assets` Supabase Storage bucket for testing environments. Verified `npm run build` and `npx prisma validate`. |
| 2026-12-01 | Rewrote Deployment Implementation Plan (`deployment-implementation-plan.md`) from scratch for a fully **isolated Testing/Staging deployment** (`tastifyy-test-backend` on Render, separate test Supabase DB/Storage, separate test Vercel project, and EAS `preview` APK with test Razorpay keys), keeping the original `tastifyy.in` / `tastifyyps.onrender.com` production stack untouched until QA sign-off. Updated `render.yaml` (`name: tastifyy-test-backend`, `startCommand: npm start` to prevent `P3005`, `CORS_ORIGIN` sync:false) and `Project/phases.md`. |
| 2026-12-01 | Executed Deployment Phase 1 (Backend Production Sync Preparation on Render): (1) Ran `cd backend && npm run build` and `npx prisma validate` — exited with code 0; (2) Fixed stale `POST /api/auth/send-otp` 20-request test in `backend/tests/auth.test.ts` to match `/api/auth/otp/send` (`authLimiter` max 60) and verified full backend suite passes cleanly (`21 passed, 21 total` suites; `115 passed, 115 total` tests); (3) Documented all required backend env vars in `backend/.env.example` and added `render.yaml` (`rootDir: backend`, `buildCommand: npm install && npx prisma generate && npm run build`, `startCommand: npx prisma migrate deploy && npm start`, `healthCheckPath: /health`). |
| 2026-12-01 | Audited full repository & live production deployments (`Vercel`, `Render`, `Supabase`, `Expo EAS`), verified active vs. suspended endpoints (`tastifyyps.onrender.com` live vs `tastifyy-ivyy.onrender.com` suspended 503; live Render still on pre-update `ratelimit-limit: 20` build), updated `Project/architecture.md` & `Project/phases.md`, and created the 5-phase Deployment Implementation Plan artifact (`deployment-implementation-plan.md`). |
| 2026-12-01 | Fixed Item Availability Toggle 404 & Expo `Unsupported FormDataPart Implementation`: (1) Fixed `handleToggleAvailability` in `tastifyyApp/app/(restaurant)/menu.tsx` calling non-existent `/menu/items/:id/availability` instead of `/menu/items/:id/status`, and added `/items/:id/availability` alias in `backend/src/routes/menu.routes.ts` (`handleUpdateItemStatus`); (2) Replaced Expo `fetch` multipart upload (which rejects RN `{ uri, name, type }` objects in `expo/src/winter/fetch/convertFormData.ts`) with `uploadMultipartWithXhr` (`XMLHttpRequest`) in `tastifyyApp/api/axios.ts` and `menu.tsx`. Verified `npx tsc --noEmit` (0 errors) and rebuilt `backend/dist/`. |
| 2026-12-01 | Upgraded Menu Manager Dish Photo Upload (Native `fetch`) & Wrapped Category Grid (`tastifyyApp/app/(restaurant)/menu.tsx`, `backend/src/services/storage.service.ts`): (1) Switched dish photo `POST`/`PUT` `FormData` uploads in `menu.tsx` from Axios to React Native native `fetch` (and clean JSON when no image is picked) to eliminate Axios `1.21.1` React Native multipart failures on Add & Edit Dish; (2) Added `DEFAULT_CATEGORY_PRESETS` (`Starters`, `Main Course`, `Breads & Roti`, `Rice & Biryani`, `Fast Food`, `Chinese`, `South Indian`, `Desserts`, `Beverages`, `Combos`) + `+ Custom` inline option in a wrapped aligned flex grid inside the Dish modal, auto-creating selected preset categories in `/menu/categories` on save; (3) Normalized MIME types in `storage.service.ts` `validateFile` (`npx tsc --noEmit` = 0 errors). |
| 2026-12-01 | Fixed ImagePicker Deprecation & Dish Image Multipart Upload Errors: (1) Replaced deprecated `ImagePicker.MediaTypeOptions.Images` with `mediaTypes: ['images']` + gallery permission request in `tastifyyApp/app/(restaurant)/menu.tsx` and `app/(auth)/login.tsx`; (2) Updated `tastifyyApp/api/axios.ts` request interceptor to auto-remove hardcoded `Content-Type` on `FormData` and pass `transformRequest: (d) => d` so React Native XHR attaches proper `multipart/form-data; boundary=...`, and normalized `image/jpeg`/`image/png`/`image/webp` MIME types for `content://` URIs in `menu.tsx`; (3) Added `handleDishImageUpload` Multer JSON error handler and item rollback on storage upload failure in `backend/src/routes/menu.routes.ts` and rebuilt `backend/dist/`. Verified `npx tsc --noEmit` (0 errors). |
| 2026-12-01 | Ensured Background Order Continuity Across Customer Logout & Re-Login: (1) Guarded `tastifyyApp/app/(customer)/order/[id].tsx` and `orders.tsx` to skip/quietly ignore 401 responses when unauthenticated so logging out never triggers `"Failed to load order details"` or error popups, and added async socket rebinding after login; (2) Updated `tastifyyApp/store/authStore.ts` (`clearAuth`) to reset only in-memory UI session stores while leaving live database orders and persistent dismissal flags intact; (3) Reset `hasLoadedRef` guards on logout in `profile.tsx` and `cart.tsx` so addresses, profile data, and active background orders reload automatically upon signing back in (`npx tsc --noEmit` = 0 errors). |
| 2026-12-01 | Redesigned Customer Orders Page, Live Tracking Card & Page-Specific Persistent Floating Bar: (1) Created `tastifyyApp/components/LiveOrderTrackingCard.tsx` with animated `LIVE TRACKING` badge, mini progress bar, OTP pill & `Track Live` redirect to `/(customer)/order/[id]`; (2) Redesigned `tastifyyApp/app/(customer)/orders.tsx` to showcase active orders via `LiveOrderTrackingCard` above a categorized (`All`, `Delivered`, `Cancelled`) chronological timeline (`Today`, `Yesterday`, `Earlier This Week`, Month) with vertical rail nodes and receipt/help/rate actions; (3) Updated `tastifyyApp/store/activeOrderStore.ts` and `order/[id].tsx` so dismissing `ActiveOrderBar` persists `dismissed_active_order_id` in `AsyncStorage` until customer clicks `LiveOrderTrackingCard` (or places a new order); (4) Restricted `ActiveOrderBar.tsx` visibility exclusively to Home (`/home`) and Orders (`/orders`) screens. Verified `npx tsc --noEmit` (0 errors). |
| 2026-12-01 | Implemented Strict Pincode Filtering, Live Order Tracking Page & Cart Loading Fix: (1) Updated `backend/src/routes/profile.routes.ts` (`PUT /api/profile`) so restaurants updating a valid 6-digit pincode auto-activate for customer visibility; updated `backend/src/routes/customer.routes.ts`, `backend/src/routes/ai.routes.ts`, `tastifyyApp/app/(customer)/search.tsx`, and `home.tsx` to strictly match customer pincode and hide out-of-pincode/other-city stores; (2) Fixed the frozen cart payment spinner in `tastifyyApp/app/(customer)/cart.tsx` via `finalizeOrderAndOpenTracker` + `useFocusEffect`, updating `useActiveOrderStore` and navigating immediately to `/(customer)/order/[id]` with toast notification; (3) Redesigned `tastifyyApp/app/(customer)/order/[id].tsx` with an animated `LIVE UPDATES` status banner, stage progress bar, visual Restaurant → Rider → Customer route tracker with live GPS distance & Google Maps deep link, 10s fallback polling, and safe minimize/back return; (4) Hardened `tastifyyApp/components/ActiveOrderBar.tsx` and `store/activeOrderStore.ts` (`pointerEvents="box-none"`, async socket listener rebind, auto un-dismiss on new orders). Verified `npx tsc --noEmit` (0 errors) and rebuilt `backend/dist/`. |
| 2026-12-01 | Refined Restaurant & Customer Mobile Layouts & Alignment: (1) Replaced `Assistant` default tab item in `tastifyyApp/app/(customer)/_layout.tsx` with a custom `tabBarButton` (`aiTabSlot`) centering a `44x44` `#FF7900` circle + `sparkles` icon with zero text label; (2) Redesigned `tastifyyApp/app/(restaurant)/menu.tsx` Menu Manager (segmented pill mode switcher, uniform category filter pills, 2-column top dish card + balanced footer actions) and Add/Edit Item modal (`KeyboardAvoidingView`, top handle, sticky validation banner, photo + `Pure Veg`/`Non-Veg` tap pills row, bordered fields, pinned footer); (3) Redesigned `tastifyyApp/app/(restaurant)/profile.tsx` with Identity Hero + live store open/closed strip, 2x2 Partner Tools grid, symmetric 2-column form inputs, `KeyboardAvoidingView`, and unified `popup`/`toast` alerts (`npx tsc --noEmit` = 0 errors). |
| 2026-12-01 | Fixed auth-first launch navigation, Razorpay checkout key/Expo Go guard, order cancellation error handling, and centered Ask AI tab bar button: (1) Updated `tastifyyApp/app/index.tsx` and `tastifyyApp/app/_layout.tsx` to launch unauthenticated users on `/(auth)/login` (Customer, Restaurant, or Delivery) and route authenticated users by role; (2) Created `tastifyyApp/.env` with `EXPO_PUBLIC_RAZORPAY_KEY_ID`, updated fallback in `tastifyyApp/constants/config.ts` to live key `rzp_live_TZC1run9mBe0iI`, returned `razorpayKeyId`/`razorpay_key_id` from `backend/src/routes/order.routes.ts`, and added `NativeModules.RNRazorpayCheckout` pre-check + COD switch option + integer paise conversion in `tastifyyApp/app/(customer)/cart.tsx`; (3) Improved `handleCancelOrder` error extraction in `tastifyyApp/app/(customer)/order/[id].tsx` and verified via live HTTPS probes that `https://tastifyyps.onrender.com` still serves an older deployment (`ratelimit-limit: 100`) prior to customer cancel permission (`28fb19d`); (4) Replaced floating `Ask AI` pill in `home.tsx` with a centered circular `#FF7900` stars (`sparkles`) button without text in `(customer)/_layout.tsx` between `Search` and `Orders`. Verified `tastifyyApp` with `npx tsc --noEmit` (0 errors) and probed all 19 backend endpoints. |
| 2026-11-30 | Delivered GPS Default Checkout, Branded Ask AI Redesign, Pincode-Driven Discovery, and Add Item Modal Fix: (1) Saved `pincode` and `stateName` in `tastifyyApp/store/locationStore.ts` and updated `app/(customer)/cart.tsx` to display tracked live GPS as default delivery address and auto-save it seamlessly via `POST /customer/addresses` when no saved address exists; (2) Redesigned "Ask AI" floating button in `app/(customer)/home.tsx` with Tastifyy `#FF7900` brand styling and rebuilt `app/(customer)/Assistant.tsx` with a structured header, 6 quick suggestion chips, functional Add-to-Cart action, and live guest fallback; (3) Updated `backend/src/routes/onboarding.routes.ts`, `tastifyyApp/app/(auth)/register-restaurant.tsx`, and `app/onboarding/restaurant.tsx` to collect 6-digit Pincode with GPS auto-fill and immediately activate valid stores, and upgraded `GET /api/customer/restaurants` (`backend/src/routes/customer.routes.ts`) + `home.tsx` to prioritize/sort by Pincode proximity; (4) Fixed "Required Fields" failure in `app/(restaurant)/menu.tsx` by supporting inline category creation when none exist, switching category edits from `PATCH` to `PUT`, and rendering `modalAlertBanner` + `<ToastBanner />` directly inside active `<Modal>` overlays. Verified with `npx tsc --noEmit` (0 errors). |
| 2026-11-30 | Executed Post-Auth Role Redirection & Platform Completion Plan: (1) Added explicit `redirectForRole` navigation on login/signup and Google Sign-In in `tastifyyApp/app/(auth)/login.tsx`, plus a 3-role signup selector (`Customer`, `Restaurant`, `Delivery`); upgraded `app/(auth)/register-restaurant.tsx` to authenticate immediately, initialize restaurant onboarding, and route directly to `/(restaurant)/dashboard`; fixed delivery redirect path in `app/onboarding/status.tsx` to `/(delivery)/home`; (2) Built Customer Notification Center UI (`store/notificationStore.ts`, `app/(customer)/notifications.tsx`, registered in `(customer)/_layout.tsx`) and added a Notification Bell with real-time Socket.io unread badge in `app/(customer)/home.tsx`; (3) Added Haversine Sakoli 5km proximity zone indicator and out-of-range toast alert in `app/(delivery)/home.tsx`; (4) Fixed `PUT /api/orders/:id/status` in `backend/src/routes/order.routes.ts` to allow `'customer'` ownership cancellation and verified `orderTimeoutWorker` / `scheduleOrderTimeout` / `cancelOrderTimeout` lifecycle and EAS APK config; (5) Verified `npx tsc --noEmit` (0 errors) and ran live API health probes. |
| 2026-11-30 | Resolved infinite re-render loop, HTTP 429 rate limit storm, and order placement failures: (1) Root-caused 429 storm to `profile.tsx` where `useEffect` depended on `[user]`, and `fetchProfileData()` invoked `updateUser()`, mutating store state and triggering an infinite loop that fired 30+ requests/sec to `/customer/addresses` and exceeded React's maximum update depth; (2) Replaced `[user]` with primitive `[userId, userRole]` and `hasLoadedRef` guards in `profile.tsx`, `cart.tsx`, and `_layout.tsx`, preventing redundant route changes and API calls; (3) Updated backend `backend/src/index.ts` to unthrottle `/` and `/health`, and increased global rate limit threshold from `100` to `1000` requests per 15 minutes with structured JSON error payloads; (4) Upgraded `cart.tsx` order placement error handling to parse server error codes (`ONLINE_PAYMENT_DISABLED`, `OUT_OF_RANGE`, `NO_ADDRESS`, `RESTAURANT_CLOSED`) with actionable popups and automatic fallback to Cash on Delivery. |
| 2026-11-30 | Designed and implemented unified Pop-up Message and Toast Notification system across mobile app (`tastifyyApp`) and website (`website`) using existing color scheme (`#FF7900` / `#E86A22` primary, `#FFF5E8` warm cream, `#269B24` success, `#DC2626` danger, `#D97706` warning). Replaced static unstyled native `Alert.alert` calls across all key sections: (1) Created global `usePopupStore` (`store/popupStore.ts`) and root provider `PopUpProvider` (`components/ui/PopUpMessage.tsx`) with animated spring modal dialogs (`popup.confirm`, `popup.success`, `popup.error`, `popup.alert`) and top-floating banners (`toast.success`, `toast.error`, `toast.warning`, `toast.info`) integrated with `expo-haptics`; (2) Integrated popups across Customer Cart & Checkout (coupon applied/removed, order confirmed, clear cart, missing address, Expo Go notice), Restaurant Menu (`addItem` feedback, restaurant cart conflict replacement modal, dish CRUD toasts), Customer Order Details (confirm cancellation modal with refund notice, cancellation toast), Customer Profile (photo upload/delete, profile save, address CRUD, logout confirmation), Delivery Partner Console (live GPS sync toast, online/offline status, order accepted, delivery completed celebration), Restaurant Dashboard (order accepted/rejected/ready toasts with confirm modal), and Admin Console (store/driver approve & suspend confirm dialogs and toasts). Verified clean TypeScript compilations (`npx tsc --noEmit` and `npm run build` = 0 errors). |
| 2026-11-30 | Fixed Delivery Partner idle GPS location synchronization and Customer location detection in `tastifyyApp`: (1) Added `syncCurrentLocation()` in `app/(delivery)/home.tsx` triggering on mount and when toggling online, querying `Location.getCurrentPositionAsync` and posting to `POST /delivery/location` so `DeliveryPartner.current_latitude` is populated in DB for backend auto-assignment, with fallback to Sakoli coordinates on emulator/indoor failure and an in-app GPS status bar; (2) Removed blocking `locationRequestAttempted` flag check in `store/locationStore.ts` to allow auto-detection retries if coordinates are absent; (3) Verified zero TypeScript errors (`npx tsc --noEmit`). |
| 2026-11-30 | Fixed all 28 npm audit security vulnerabilities in `tastifyyApp` down to 0 vulnerabilities while strictly preserving Expo SDK 57 (`expo: ~57.0.22`, `expo-router: ~57.0.21`, `expo-location: ~57.0.24`). Resolved breaking peer dependency downgrades caused by `npm audit fix --force` using targeted non-breaking SemVer overrides for `@xmldom/xmldom`, `tar`, `brace-expansion`, `postcss`, `uuid`, `axios`, `decode-uri-component`, `follow-redirects`, `js-yaml`, `node-forge`, `shell-quote`, `minimatch`, `glob`, and `zod`. Verified clean build and full type check (`npx tsc --noEmit` = 0 errors). |
| 2026-11-30 | Completed major mobile application enhancements in `tastifyyApp`: (1) Added restaurant incoming order modal and heavy haptic feedback (`expo-haptics`) in `app/(restaurant)/dashboard.tsx` with instant Accept/Reject actions; (2) Added customer profile photo upload (`POST /customer/profile/photo`) and removal via `expo-image-picker` plus edit profile modal (`PUT /customer/profile`) in `app/(customer)/profile.tsx` synchronized with `authStore`; (3) Upgraded delivery partner live GPS to continuous native streaming using `Location.watchPositionAsync` in `app/(delivery)/home.tsx`; (4) Enhanced customer order details in `app/(customer)/order/[id].tsx` with prominent 4-digit Delivery OTP card, direct phone dialers for restaurant & rider, status timeline, and order cancellation with refund notice; (5) Configured standalone Android APK (`buildType: "apk"`) in `eas.json` and package `com.tastifyy.app` with permissions in `app.json`. Full TypeScript check passed cleanly (0 errors). |
| 2026-11-30 | Stopped infinite WebSocket reconnect loop on auth failure: removed forced client reconnect on `io server disconnect` in `api/socket.ts`; added automatic 401 response interceptor in `api/axios.ts` to purge expired tokens from `AsyncStorage` and cleanly disconnect socket; corrected delivery partner root route to `/(delivery)/home` in `app/_layout.tsx`. |
| 2026-11-30 | Fixed 403 Forbidden on address requests and strengthened WebSocket reliability: Added strict role-based guard `user.role === 'customer'` in `app/(customer)/cart.tsx` and `app/(customer)/profile.tsx` so non-customer roles (admins/restaurant partners/delivery partners) do not invoke customer-only address endpoints; enabled multi-transport fallback `['websocket', 'polling']` in `api/socket.ts` for Render proxy resilience; added auto-reconnection handling on server-initiated disconnects. |
| 2026-11-30 | Hardened Expo Go resilience in `tastifyyApp`: Added native module pre-check `isNativeGoogleSigninAvailable()` using `TurboModuleRegistry.get('RNGoogleSignin')` in `app/(auth)/login.tsx` before invoking any package require; exported `ErrorBoundary` from `app/(auth)/_layout.tsx` to prevent router undefined error boundary crashes; eliminated 401 Unauthorized errors in `app/(customer)/cart.tsx` and `app/(customer)/profile.tsx` by verifying authenticated user state before requesting `/customer/addresses`; provided guest checkout and guest profile CTAs to prompt sign in smoothly. Verified clean with `npx tsc --noEmit` (0 errors). |
| 2026-11-30 | Implemented complete Mobile App (`tastifyyApp`) feature parity with existing website across Customer, Restaurant Partner, Delivery Partner, and Admin platforms. Created singleton `socketService` (`api/socket.ts`), resilient Axios retry interceptor (`api/axios.ts`), cross-role auth sync (`store/authStore.ts`), live GPS reverse geocoding location store (`store/locationStore.ts`), global floating active order store and banner (`store/activeOrderStore.ts`, `components/ActiveOrderBar.tsx`), enhanced cart store (`store/cartStore.ts`) with addon customizations modal (`components/CustomizationModal.tsx`), Location selection modal (`components/LocationModal.tsx`), cuisines discovery screen (`app/(customer)/cuisines.tsx`), promotional offers screen (`app/(customer)/offers.tsx`), complete Restaurant Partner menu manager with category/item CRUD (`app/(restaurant)/menu.tsx`), restaurant profile settings (`app/(restaurant)/profile.tsx`), 30-day analytics dashboard (`app/(restaurant)/analytics.tsx`), customer reviews viewer (`app/(restaurant)/reviews.tsx`), coupon & promo code campaign manager (`app/(restaurant)/coupons.tsx`), Delivery Partner live GPS broadcast & console with OTP verification (`app/(delivery)/home.tsx`), Delivery Partner earnings & payout history (`app/(delivery)/earnings.tsx`), and comprehensive Admin dashboard console with store/fleet approvals (`app/(admin)/dashboard.tsx`). Created shared `StatusBadge` and `EmptyState` UI components. Full TypeScript verification (`npx tsc --noEmit`) passed with 0 errors. |
| 2026-11-30 | Initialized and verified website environment: installed dependencies via npm (206 packages), generated website/.env configuring active backend API (https://tastifyyps.onrender.com/api) and WebSocket endpoint, verified clean production TypeScript build (tsc -b && vite build), launched Vite dev server on http://localhost:5173, and verified local HTTP serving (HTTP 200 OK). Files touched: website/.env. |
| 2026-11-24 | Implemented seamless Google Sign-In phone completion (Option A): CustomerLogin smoothly transitions to a phone-prompt step on `GOOGLE_USER_NOT_REGISTERED` without redirect loops, and backend `googleLogin` creates user with phone + Google info. Recompiled backend dist and website production bundle; all 21 test suites passed. |
| 2026-11-24 | Updated backend API to `https://tastifyyps.onrender.com/api` and socket URL to `https://tastifyyps.onrender.com` across `website/.env`, `website/.env.example`, `axios.ts`, `socket.ts`, `vercel.json` sitemap proxy, and `tastifyyApp/constants/config.ts`. Increased Axios request timeout from 15s to 45s and added idempotent GET retry interceptor with exponential backoff to handle Render free-tier cold starts. Configured `Cross-Origin-Opener-Policy: same-origin-allow-popups` in `vercel.json` and `vite.config.ts` for Google OAuth popups. |
| 2026-11-23 | Added a public Contact page using only the existing customer-care number, linked it from About, included a ContactPoint on its ContactPage schema, and added Contact to the sitemap while preserving the 50,000-URL limit. |
| 2026-11-23 | Added the internal SEO intent map and Search Console setup steps; split non-core page routes into lazy-loaded chunks with a shared loading fallback while retaining core public pages in the app shell, reducing the entry bundle from 795.60 KB to 261.37 KB (200.36 KB to 76.91 KB gzip). |
| 2026-11-23 | Added public SEO metadata/schema, data-backed Sakoli discovery and restaurant detail metadata, crawler rules, and a database-backed sitemap; added focused sitemap tests and updated product/architecture/design documentation. Local builds passed; live sitemap/API verification is blocked because Render reports the backend service as suspended (HTTP 503). |
| 2026-11-01 | Implemented unified bottom cards across all post-login pages: Global Floating Cart Bar (live items count, subtotal, and Checkout link), Live Active Order Status Card (real-time order state, tracking button, and dismiss action), and dedicated Mobile Bottom Navigation bars for Customer, Restaurant Partner, Delivery Partner, and Admin |
| 2026-11-01 | Aligned customer live location fetching with Checkout logic: full detailed address reverse-geocoding via OpenStreetMap Nominatim with BigDataCloud fallback, dynamic city/locality detection (supporting any city e.g. Nagpur), customer saved default address synchronization on Home, and unconditional live location auto-fetch on mount |
| 2026-11-01 | Increased top padding (`pt-3.5`) and adjusted margins on the Cuisines scrolling container and Recommended horizontal carousel in customer Home to prevent active ring indicators and hover scale effects from clipping |
| 2026-11-01 | Restored live GPS location auto-detection on Customer Home (/customer/home), mounted location selectors in Customer Header (desktop chip + mobile sub-bar + LocationModal), added robust multi-tier reverse geocoding with BigDataCloud and OSM Nominatim, and re-enabled live distance calculation on restaurant cards |
| 2026-10-31 | Fixed Account tab vanishing on small mobile viewports (converted MobileNav to strict 4-column grid with user auth routing) and elevated AI bot above bottom navigation bar in both web and mobile app |
| 2026-10-31 | Removed Restaurant subtext from header, made Tastifyy logo text and all header icons (search, cart, menu, avatar) smaller and more compact |
| 2026-10-31 | Brought back scrolling windows: auto-sliding promotional offer carousel with touch/controls, horizontal dish scrolling window in cards, and recommended spots carousel |
| 2026-10-31 | Shifted AI FoodieBot button up higher (bottom-24 sm:bottom-28 z-[80]) and added universal scrollbar hiding utilities in index.css |
| 2026-10-31 | Fixed AI FoodieBot positioning above mobile bottom nav bar (z-[70], bottom-20) and resolved dish photos (prioritizing uploaded Supabase photos + dish-specific smart resolver) |
| 2026-11-01 | Re-positioned customer FoodieBot AI icon to the right side on mobile, decreased length of bottom cart and live order cards docked to the left side, preventing overlap |
| 2026-10-31 | Redesigned Customer Web Home, RestaurantCard, and MobileNav to match reference phone design with circular avatar, green Open badge, horizontal dynamic dish previews, and category filters |
| 2026-10-31 | Removed Delivering to location bar widget from customer Header (desktop + mobile) |
| 2026-10-31 | Began Mobile-First Homepage Overhaul matching reference UI (dynamic restaurant preview carousel) |
| 2026-09-13 | Implemented Redis + BullMQ infrastructure for background jobs |
| 2026-09-13 | Migrated OTP storage from in-memory Map to Redis for durability |
| 2026-09-13 | Fixed FCM push notifications production issue (using modular admin SDK) |
| 2026-09-13 | Added automatic order timeout cancellation and refund using BullMQ |
| 2026-09-13 | Automated delivery partner payouts on order delivery |
| 2026-09-13 | Built Customer Notification Inbox UI (bell + dropdown) |
| 2026-09-12 | Decided Redis + BullMQ for background job parallelization |
| 2026-09-12 | Fixed 401 errors: all auth flows now issue HS256 JWTs with JWT_SECRET |
| 2026-09-12 | Fixed Google login: returns 404 for new users instead of calling createUser() |
| 2026-09-12 | Set trust proxy: 1 to fix ERR_ERL_PERMISSIVE_TRUST_PROXY on Render |
| 2026-09-12 | Added /customer/register page + login/signup split on website |
| 2026-09-05 | Synced database.md with latest schema.prisma |
| 2026-08-29 | Fixed TypeScript test configuration (Jest types) |
| 2026-08-16 | Built customer web portal dashboard (Home.tsx) |
| 2026-08-15 | Full system implemented (Auth, Menu, Orders, Payments, Delivery, Admin) |
