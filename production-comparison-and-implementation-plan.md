# Tastifyy Production vs. Current App Comparison & Implementation Plan

**Baseline Reviewed:** `nkskilledge-code/tastifyyPS` @ `eaf52fa` & live `tastifyy.in` (`Production System Design & Reconciliation Report`, 2026-12-02)  
**Target Workspace:** `c:\Projects\android-application01` @ `11d00e3` (forked from initial snapshot `303bcd3`, with 31 subsequent commits across 101 files)  
**Goal:** Achieve full production parity and operational reliability on our application without regressing features already improved in this fork.

---

## Executive Summary

Our repository (`303bcd3`) was originally branched from the same codebase snapshot (`eaf52fa` theme & branding) and then evolved ahead in **mobile parity, CI/CD, OTP flow, and QA fixes** across 31 commits (`303bcd3..11d00e3`). Comparing both systems reveals three distinct buckets of work:

1. **Where Our App Is Already Ahead of Production (`eaf52fa`):**
   - Cryptographically random 4-digit delivery OTP generation (`order.routes.ts:395`) plus a 2-step rider OTP verification endpoint (`POST /api/delivery/orders/:id/verify-otp`) and COD `payment_status: 'success'` reconciliation on delivery.
   - Mobile app features that the production report flags as missing/shell: `(restaurant)/analytics.tsx`, `reviews.tsx`, `coupons.tsx`, `(customer)/notifications.tsx` + bell badge, wired `(admin)/dashboard.tsx` (4 tabs), `support.tsx`, `Assistant.tsx`, `cuisines.tsx`, `offers.tsx`, `PopUpMessage` feedback dialogs, socket `auth.token` handshake (`tastifyyApp/api/socket.ts`), Android package/bundle identifiers (`com.tastifyy.app`), `eas.json` profiles, `expo-updates` OTA workflow, and fast `arm64-v8a` GitHub Actions APK builds.
   - `backend` Node 22 Docker/Render blueprint (`Dockerfile`, `render.yaml`), higher rate-limit thresholds (`1000` global / `60` auth per 15 min) with unthrottled `/` and `/health`, Razorpay missing-secret `503` guard + clean `"Transaction Unsuccessful"` error popups, and `website/.env.example` / `config.ts` pointing away from legacy `tastifyy-ivyy` / old URLs.

2. **Divergences / Regressions in Our Repo vs. Production (`tastifyy.in`):**
   - **Admin Approval Bypass (`onboarding.routes.ts`, `profile.routes.ts`):** Our repo auto-activates restaurants immediately when a 6-digit pincode is present — `POST /onboarding/restaurant/submit` (`L175-186`) even reactivates `suspended`/`rejected` stores, bypassing Production's admin-vetting gate.
   - **Strict Exact-Pincode Filter (`customer.routes.ts:506-507`):** Drops nearby pincodes (`tier 1`) and same-city restaurants (`tier 2`) instead of ranking by pincode tier/radius like Production.
   - **Over-Broad Customer Cancellation (`order.routes.ts:769-797`):** Allows customers to cancel `restaurant_confirmed`/`preparing` orders (and even send `rejected` on `pending`), whereas Production protects kitchens once accepted.
   - **Multi-Role Google Signup (`auth.controller.ts:426-429`) & Broken Reference Writes (`onboarding.routes.ts:335-385`):** Document upload handlers write non-existent Prisma columns (`fssai_license_url`, `pan_card_url`, `id_proof_url`, etc.).

3. **Shared Critical Defects Still Unfixed From Production (`S-01` through `S-16` + UI Mismatches):**
   - Nearly all core auth, socket, queue, payment, coupon, settlement, DB index/migration, and cross-client API path bugs (`S-01`, `S-03`, `S-04`, `S-05`, `S-06`, `S-07`, `S-08`, `S-09`, `S-10`, `S-11`, `S-12`, `S-13`, `S-14`, `S-15`, `tastifyyApp` `/orders/apply-coupon` 404, `website` Admin `/payment/payout` 404) exist untouched in our codebase today and must be fixed cleanly across phased rollouts.

---

## 1. Side-by-Side Platform Comparison Matrix

| Domain / Area | Actual Production (`tastifyyPS@eaf52fa` / `tastifyy.in`) | Current Application (`Android-Application01@11d00e3`) | Parity & Readiness Gap |
|---|---|---|---|
| **Branding & Design Tokens** | `#FF7900` / `#269B24` / `#FFF5E8` live (`index.css`); `Project/design.md` stale (`#E86A22`) | Same `#FF7900` / `#269B24` / `#FFF5E8` in `website/src/index.css` & `tastifyyApp/constants/theme.ts`; `Project/design.md` still mixed | Low — confirm token update in `Project/design.md` |
| **Hosting & Runtime** | Vercel `tastifyy.in` (`bom1`), Render `tastifyyps.onrender.com` (Node 20), `100`/`20` req/15m | Testing stack (`android-application01.vercel.app`, `tastifyy-test-backend.onrender.com`), Node 22 Docker/Render blueprint, `1000`/`60` req/15m | Aligned infra; configure production envs/domain when cutting over |
| **Auth Takeover (`S-01`)** | `register` resets existing Supabase user's password on `email_exists` before Prisma check | **Same bug present** (`auth.controller.ts:224-243`) | **CRITICAL (`P0`)** |
| **OTP Lock (`S-06`) & Security** | `verificationLocks` leaks on wrong/expired OTP; `Math.random` OTP | **Same bug present** (`auth.controller.ts:72-105`, lock leaks before `try/finally`); `sendOtp` still uses `Math.random` | **HIGH (`P0`)** |
| **Delivery OTP (`S-02`)** | Hardcoded `'0001'`; leaked in order payloads | Random `crypto.randomInt(1000, 10000)` (`order.routes.ts:395`) + `/verify-otp`; **still leaked** in `restaurant/active`, `PUT /:id/status`, `admin/orders`, `delivery/orders/history` | **CRITICAL (`P0`)** — strip leaks & hash/rate-limit |
| **Realtime Sockets (`S-05`)** | JWT carries `role: "authenticated"` so `join`/`join_restaurant` fail; `update_location` unauthenticated; wildcard `*` CORS; mobile opens sockets without token | **Same JWT `role: "authenticated"` bug in `socket.ts:22-53`**, same unauthenticated `update_location` (`L60-67`), same `*` CORS fallback (`L12-14`), same broken `NotificationBell` raw socket (`L76` stale `tastifyy.onrender.com`). **Mobile `api/socket.ts` DOES pass `auth.token`.** | **HIGH (`P0`)** — live rooms dead until fixed |
| **JWT & Logout (`S-13`)** | Two different fallback secrets; 7d tokens; `logout` passes custom JWT to Supabase | **Same issues** (`jwt.ts:3`, `passport.ts:30`, `auth.controller.ts:160,418`) | **MEDIUM (`P0/P1`)** |
| **Order Input Validation (`S-03`)** | Untrusted `quantity`, foreign customization options, `PaymentMethod` unvalidated | **Same gaps** + `dbItem.is_deleted` unchecked + `payment_method === undefined` sets `payment_status='processing'` | **HIGH (`P0`)** |
| **Coupons (`S-07`)** | `POST /orders` omits limits/scope/cap; partners can create `platform`-funded coupons; mobile calls 404 `/orders/apply-coupon` | **Same gaps** (`order.routes.ts:277-305`, `coupon.routes.ts:55`, `cart.tsx:60` calling `/orders/apply-coupon`) | **HIGH (`P0/P1`)** |
| **Tax & Checkout Summary** | Backend `0.02`; Docs `0.05`; Tax hidden in Checkout UI | Backend & `website` & `cart.tsx` use `0.02`, **while `tastifyyApp/store/cartStore.ts:118` uses `0.05`**; Tax hidden in both UIs | **HIGH (`P1`)** — align math & display |
| **Payments & Webhook Races (`S-09`)** | Conditional guards missing on `verify-payment`/webhook; `verify-payment` misses `cancelOrderTimeout`; first `payment.failed` cancels; unpaid orders reach kitchens; `!timingSafeEqual` | **Same gaps** (`order.routes.ts:493-549`, `payment.controller.ts:334-474`); **plus** `payment.controller.ts` lacks missing-key guards that `order.routes.ts` has | **HIGH (`P1`)** |
| **Settlement & Payouts (`S-08`)** | Route `on_hold` never released; `payoutWorker` is stub; Admin UI calls 404 `/payment/payout`; 7-day mock `paid` status; earnings ignore discount share | **Same gaps** + `DeliveryAssignment.payout_status` null-lock SQL bug (`payment.controller.ts:218-225`) | **HIGH (`P1`)** |
| **Delivery Lifecycle (`S-04`)** | Auto-assign (Model A) vs Manual pull (Model B) bypass state machine; pending riders can claim/view PII | **Same gaps** + `delivery.routes.ts` checks neither `partner.status === 'active'` nor `order.status` on `/accept`; jumps straight to `out_for_delivery` (`L269`), breaking UI status steps; `history` leaks `delivery_otp` | **HIGH (`P0/P1`)** |
| **Queues, OTP Store & Seed (`S-10`, `S-14`)** | In-memory `MemoryQueue` & `MemoryRedis`; `bullmq`/`ioredis` unused; `admin_id:'system'` fails FK; `seed.ts` unguarded | **Same gaps**; `seed.js` is also stale (`303bcd3`) | **MEDIUM/HIGH (`P0/P1`)** |
| **Database Schema & Drift** | Missing secondary indexes, missing FKs (`DeliveryPartner`, `RestaurantPartner`), 0 CHECK constraints, no baseline migration, `restaurant_location_change_requests` drift | **Same gaps** + `render.yaml:8` calls `npx prisma migrate deploy` which will fail on a fresh DB without baseline; `onboarding.routes.ts:335-385` writes non-existent KYC columns | **HIGH (`P1/P2`)** |
| **Restaurant Onboarding & Discovery** | Admin approval required (`pending` -> `approved`); all active restaurants discoverable | **Our repo regressed:** 6-digit pincode auto-approves stores (even `suspended`/`rejected` on resubmit); `customer.routes.ts:506` filters out nearby pincodes | **HIGH (`P1`)** — restore vetting & proximity |
| **Website Defects (`website/`)** | Admin `/payment/payout` 404; Delivery checks `ready_for_pickup` / no GPS / `.items`; `OrderDetails` lacks Cancel + mock `setTimeout` support; `Checkout` `payment.failed` leaves spinner | **Same defects** except `Delivery/Dashboard.tsx` & `OrderDetails.tsx` updated for 2-step OTP (`verify-otp`) & `"Transaction Unsuccessful"` popup (`Checkout.tsx`) | **HIGH (`P1/P2`)** |
| **Mobile App (`tastifyyApp/`)** | Partial restaurant/admin shell; no push client; `/apply-coupon` 404; no Route/hours/variants/CSV | **Significantly expanded** (Notification Center, Analytics/Reviews/Coupons, Admin 4-tab console, Support, Assistant, CI/OTA), **still has** `/apply-coupon` 404, `offers.tsx`/`coupons.tsx` `Alert.alert`, missing Route KYC/Hours/Logo-Cover/Variants-CSV/Favorites/Full Admin tabs/Push client (`expo-notifications` / FCM) | **MEDIUM (`P1/P2`)** |

---

## 2. Critical Reconciliation Deltas to Resolve

Before diving into code, note these 5 specific behavioral conflicts between **Production (`tastifyy.in`)** and **Our App**:
1. **Onboarding Auto-Approval (`onboarding.routes.ts`, `profile.routes.ts`):** Currently any 6-digit pincode activates a restaurant, allowing suspended/rejected stores to reactivate themselves on `POST /onboarding/restaurant/submit`. Must restore admin approval gating (`pending` -> Admin `approve`).
2. **Exact-Pincode Exclusion (`customer.routes.ts:506-507`):** Currently discards restaurants outside the exact string `targetPincode`, breaking cross-pincode deliveries inside `service_radius_km`. Must revert to radius + tier sorting.
3. **Delivery Status Transition Mismatch:** `/delivery/orders/:id/accept` forces `status: 'out_for_delivery'`, while Mobile `(delivery)/home.tsx` expects `ready -> picked_up -> out_for_delivery` and Website `delivery/Dashboard.tsx` checks `ready_for_pickup` and reads `.items`. Must align both backend and both clients on `rider_assigned -> picked_up -> out_for_delivery -> delivered`.
4. **Tax Rate Split (`2%` vs `5%`):** `backend/src/routes/order.routes.ts`, `website/src/store/cartStore.ts`, and `tastifyyApp/app/(customer)/cart.tsx` use `0.02`, whereas `tastifyyApp/store/cartStore.ts` and `Project/payments.md` use `0.05`, and neither Checkout UI shows the tax line item.
5. **Customer Cancellation Scope (`order.routes.ts:769-797`):** Production has no customer cancel; our app currently allows customer cancel on `preparing` orders and `rejected` transitions. Must restrict customer cancellation strictly to `status === 'pending'` with `status = 'cancelled'`.

---

## 3. Detailed Phase-Wise Implementation Plan

### Phase 1 — Emergency Security, Auth & Realtime Restoration (`P0` / Immediate)
**Objective:** Close critical account takeover, OTP lockout, realtime blackout, and destructive seed vulnerabilities.

1. **Eliminate Registration Account Takeover (`S-01`) — `backend/src/controllers/auth.controller.ts`:**
   - Normalize `email` to lowercase/trimmed across `register`, `login`, `googleLogin`.
   - Before calling Supabase in `register`, check `prisma.user.findFirst({ where: { OR: [{ email }, { phone }] } })` and return `409 DUPLICATE` immediately.
   - Remove the `supabase.auth.admin.updateUserById(foundUser.id, { password, email_confirm: true })` block on `email_exists`; return `409 ACCOUNT_EXISTS` instead. Orphan repair belongs in an admin-only CLI script.
   - Guard `googleLogin` (`auth.controller.ts:448-454`) with `if (!payload?.email_verified) return 401` and validate `requestedRole` safely on `P2002`.
2. **Fix OTP Lock Leak & Randomness (`S-06`, `S-16`) — `backend/src/controllers/auth.controller.ts`:**
   - Replace hardcoded `Math.random()` OTP generation in `sendOtp` (`L40`) and dummy passwords (`L121, L479`) with `crypto.randomInt(100000, 1000000).toString()` / `crypto.randomBytes(24).toString('hex')`.
   - Move `verificationLocks.add(phone)` **inside** the `try` block of `verifyOtp` so `finally { verificationLocks.delete(phone); }` executes on every invalid/expired/too-many-attempts return and error.
3. **Unify JWT Secret & Session Hygiene (`S-13`) — `backend/src/utils/jwt.ts`, `config/passport.ts`, `controllers/auth.controller.ts`, `index.ts`:**
   - Centralize `JWT_SECRET` in `utils/jwt.ts`; **throw at startup** if `NODE_ENV === 'production'` and `JWT_SECRET` is unset or `< 32` chars (eliminating mismatched fallbacks `'fallback-secret-key'` vs `'fallback_development_secret'`).
   - Add a `jti` claim + in-memory/Redis revocation check on `logout` (`authenticate` middleware on `POST /auth/logout`, verify in `passport.ts`).
4. **Fix Socket.IO Auth, CORS & Spoofing (`S-05`) — `backend/src/socket.ts`, `website/src/components/NotificationBell.tsx`, `website/src/api/socket.ts`:**
   - In `socket.ts` connection middleware, query `prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true, is_active: true } })` so `authenticatedUser.role` reflects the real DB role (instead of JWT `'authenticated'`) and rejects inactive users.
   - Check `dbUser.is_active` inside `findRestaurantPartner` (`utils/restaurantPartner.ts`).
   - Restrict `socket.on('update_location')` strictly to `authenticatedUser?.role === 'delivery_partner'` and verify an active `DeliveryAssignment` linking that rider (`DeliveryPartner.user_id === authenticatedUser.id`) to `data.orderId` & `data.customerId`.
   - Remove the `origin: '*'` fallback in `socket.ts:12-14` by sharing the explicit allow-list from `index.ts`.
   - Refactor `website/src/components/NotificationBell.tsx` to subscribe via shared `socketService` (removing duplicate `io()` and stale `https://tastifyy.onrender.com` fallback), and update `website/src/api/socket.ts` `connect()` to emit `join` even if already connected.
5. **Guard Seed & Clean Artifacts (`S-14`) — `backend/prisma/seed.ts`, `prisma/seed.js`, `backend/tests/`:**
   - Mirror `scripts/launch-reset.ts`: refuse execution in `seed.ts` unless `--execute` and `CONFIRM_SEED=YES` are present and `NODE_ENV !== 'production'`.
   - Delete stale `backend/prisma/seed.js*`, `seed.d.ts*`, and compiled `backend/tests/auth.test.{js,d.ts,map}` artifacts.

---

### Phase 2 — Order Integrity, Coupons, Pricing & Discovery Reconciliation (`P0/P1`)
**Objective:** Harden `POST /orders`, fix client coupon 404s, stop OTP leakage, reconcile tax/pricing, and restore production vetting & discovery behavior.

1. **Close OTP Data Leaks & Lock Attempts (`S-02`) — `backend/src/routes/order.routes.ts`, `delivery.routes.ts`, `admin.routes.ts`:**
   - Define an explicit Prisma `omit` / DTO projection stripping `delivery_otp` from `GET /orders/restaurant/active`, `PUT /orders/:id/status` responses for non-customers, `GET /admin/orders`, and `GET /delivery/orders/history`. Only customer endpoints (`/orders/my-orders`, `/orders/customer/:id`, `/orders/:id` response) return `delivery_otp`.
   - Enforce `/^\d{4}$/` format validation + per-order OTP verification attempt cap (`max 5`) in both `POST /delivery/orders/:id/verify-otp` and `PUT /orders/:id/status`.
2. **Harden Order Creation Validation (`S-03`, `S-15`) — `backend/src/routes/order.routes.ts`:**
   - Enforce positive finite integers (`Number.isInteger(q) && q >= 1 && q <= 50`) for all item quantities.
   - Check `dbItem.is_deleted === false` cleanly and remove unused `firstItem` query.
   - Constrain customization option lookups with `{ id: { in: optionIds }, is_available: true, customization: { menu_item_id: dbItem.id } }`, reject unknown/missing options (`options.length !== optionIds.length`), and enforce `is_required` / `!is_multi_select` constraints per customization group.
   - Validate `payment_method` against `['upi', 'card', 'net_banking', 'wallet', 'cod']` **before** calling Razorpay, and fix default assignment so omitted `payment_method` sets `cod` + `payment_status: 'pending'` (never `'processing'`).
   - Require valid non-`(0,0)` coordinates on delivery addresses (block `(0,0)` placeholder addresses from bypassing `service_radius_km`).
   - Validate `food_rating`, `restaurant_rating`, `delivery_rating` as integers `1..5` in both `POST /orders/:id/rate` and `POST /reviews` (and restrict `GET /reviews/...` ownership).
3. **Unify Coupon Validation, Security & Client Endpoint (`S-07`) — `backend/src/services/coupon.service.ts` (new), `order.routes.ts`, `coupon.routes.ts`, `tastifyyApp/app/(customer)/cart.tsx`:**
   - Extract shared `validateAndCalculateCoupon({ code, customerId, restaurantId, itemSubtotal })` enforcing: uppercase code normalization, `is_active`, date window, `restaurant_id` scope, `min_order_value`, `max_uses_per_user`, `max_uses_total`, `max_discount_cap`, and `Math.min(discount, itemSubtotal)`.
   - Call it inside `POST /orders` `prisma.$transaction` AND persist a `CouponRedemption` row (`schema.prisma:564-576`).
   - Force `funded_by: 'restaurant'` (plus validate numeric bounds & dates) for partner-created coupons in `POST /coupons` (`coupon.routes.ts:55`); reserve `'platform'` / `'shared'` for admin endpoints.
   - Fix **confirmed 404 bug** in `tastifyyApp/app/(customer)/cart.tsx:60`: change `api.post('/orders/apply-coupon', ...)` to `api.post('/orders/validate-coupon', { code: couponCode, restaurant_id, item_subtotal: itemTotal })`.
4. **Reconcile Tax, Delivery Fees, Customer Cancellation & Onboarding/Discovery Deltas:**
   - **Tax & Checkout UI Alignment:** Standardize tax rate across `order.routes.ts`, `website/src/store/cartStore.ts`, `tastifyyApp/store/cartStore.ts`, and `tastifyyApp/app/(customer)/cart.tsx` (per user choice: 2% or 5%), align `DELIVERY_BASE_FEE`/`DELIVERY_PER_KM_FEE` usage between `/checkout-config` and `POST /orders`, allow `PLATFORM_FEE = 0` (`?? 5` instead of `|| 5`), and display the Tax row in Checkout/Cart Bill Summary.
   - **Restore Production Onboarding Gating (`onboarding.routes.ts`, `profile.routes.ts`):** Remove 6-digit pincode auto-activation so submitted stores wait in `pending` until admin approves (`PATCH /admin/restaurants/:id/approve`), block `suspended`/`rejected` self-reactivation, add `authenticate` + role guard preventing `admin` downgrade, fix `profile.routes.ts:101` (`description` overwriting `owner_name`), remove writes to non-existent Prisma columns (`fssai_license_url`, etc.), and sync `is_open` + `operating_status`.
   - **Fix Strict Pincode Exclusion (`customer.routes.ts`, `ai.routes.ts`, `restaurant.controller.ts`):** Keep pincode-tier sorting (`tier 0/1/2`) and radius filtering instead of dropping nearby pincodes (`L506-507`), filter `is_deleted: false` and all active/approved/visible/open flags consistently in `restaurant.controller.ts` + `ai.routes.ts`, remove empty keyword wildcard bug in `ai.routes.ts`, apply `getPublicUrl()`, and unify unrated restaurant rating (`0` vs `4.2` vs `null`).
   - **Restrict Customer Cancellation (`order.routes.ts:769-797`):** Restrict customer actor to transitioning `'pending' -> 'cancelled'` only (cannot cancel accepted/preparing orders or pass `'rejected'`), and fix `L921` `/restaurant_confirmed|preparing|ready/` regex bug.

---

### Phase 3 — Razorpay Payments, Refunds, Route Settlement & Delivery Unification (`P1`)
**Objective:** Make payment verification race-safe, implement automated payouts & Route transfer release, and unify Model A/B delivery flows across backend, web, and mobile.

1. **Harden Payment Verification, Webhooks & Active Kitchen Visibility (`S-09`, `S-16`) — `order.routes.ts`, `payment.controller.ts`:**
   - Switch Razorpay HMAC checks (`order.routes.ts:510`, `payment.controller.ts:336`) to `crypto.timingSafeEqual`.
   - Guard `verify-payment` and `payment.captured`/`order.paid` webhook with atomic conditional update (`where: { id, payment_status: { notIn: ['success', 'refunded'] }, status: 'pending' }`), call `cancelOrderTimeout(order.id)`, enqueue `assignmentQueue` + `notificationQueue` + WhatsApp alert upon confirmation, and emit `order:restaurant_confirmed` to `customer`, `restaurant`, and `admin` rooms (deprecate dead `order:status_update` / `order:accepted` mismatch).
   - Hide unpaid online orders (`payment_method !== 'cod' && payment_status !== 'success'`) from `GET /orders/restaurant/active` and defer restaurant socket/WhatsApp notification until payment confirmation so kitchens never prepare unpaid orders.
   - Update `payment.failed` webhook to record failed attempt without prematurely cancelling the order while Razorpay retry/5-min timeout remains valid; fix `transfer.processed` lookup to match either `razorpay_payment_id` or `razorpay_order_id`; handle `refund.processed` / `refund.failed` webhook events; add webhook event deduplication; add missing `RAZORPAY_KEY_*` env guards to all `payment.controller.ts` handlers.
2. **Implement Settlement, Payout Worker, Route Release & Admin Path (`S-08`) — `payment.controller.ts`, `workers.ts`, `order.routes.ts`, `website/src/pages/admin/Dashboard.tsx`:**
   - Fix `DeliveryAssignment.payout_status` null-lock SQL bug (`payment.controller.ts:218-225`) using `OR: [{ payout_status: null }, { payout_status: { notIn: ['success', 'processing'] } }]` and reset `razorpay_contact_id` / `razorpay_fund_account_id` whenever a rider edits bank/UPI details (`S-12`).
   - Extract `triggerPayoutForAssignment(assignmentId)` into a dedicated payout service (`backend/src/services/payout.service.ts`) and wire both `payoutWorker` (`workers.ts:97-128`) and `POST /admin/payouts/:id/retry` (blocking `'processing'`, appending retry sequence to `X-Payout-Idempotency`).
   - Implement Razorpay Route `on_hold` transfer release (`PATCH /v1/transfers/${razorpay_transfer_id}` `{ on_hold: 0 }`) triggered safely when order reaches `delivered`.
   - Replace the mock `daysOld > 7` logic and omitted `restaurant_discount_share` in `GET /orders/restaurant/transactions` (`order.routes.ts:691-697`) with real `razorpay_transfer_id` / settlement tracking and `order.restaurant_transfer`.
   - Fix **confirmed 404 bug** in `website/src/pages/admin/Dashboard.tsx:1243`: change `/payment/payout` -> `/payments/payout` and surface `refund_failed` orders in Admin UI with retry support.
3. **Unify Delivery Assignment, State Machine & Partner Dashboard (`S-04`) — `delivery.routes.ts`, `assignment.service.ts`, `order.routes.ts`, `website/src/pages/delivery/Dashboard.tsx`, `tastifyyApp/app/(delivery)/home.tsx`:**
   - Enforce `partner.status === 'active'` middleware across **all** `delivery.routes.ts` endpoints (blocking `pending`/`suspended`/`rejected` partners from seeing addresses or claiming work).
   - Strip internal financial/Razorpay fields cleanly in `sanitizeOrderForRider`.
   - Fix `POST /delivery/orders/:id/accept` (`delivery.routes.ts:249-318`): enforce order status in `['restaurant_confirmed', 'preparing', 'ready']`, execute atomic claim `updateMany({ where: { id, delivery_partner_id: null } })`, transition to **`'rider_assigned'`** (not `'out_for_delivery'`), emit `delivery:assigned` + `order:rider_assigned`, configure minimum base rider earning when `freeDeliveryEnabled` is active so Model A doesn't yield ₹0, and clear/update `DeliveryAssignment.status` whenever an order is `cancelled`/`rejected`/`delivered` via `PUT /orders/:id/status`.
   - Enforce valid `allowedTransitions` in `PATCH /delivery/orders/:id/status` (`rider_assigned -> picked_up -> out_for_delivery -> delivered`), trigger OTP SMS & notifications on `out_for_delivery`/`picked_up`, and prevent `POST /delivery/location` from forcing offline/suspended partners back `is_online: true`.
   - Fix `Asia/Kolkata` timezone helpers across `delivery.routes.ts`, `analytics.routes.ts`, and `admin.routes.ts`, including today's `T-0` bar in `GET /delivery/earnings` `chartData`.
   - Update `website/src/pages/delivery/Dashboard.tsx` (`ready_for_pickup` -> `ready`/`rider_assigned`, `.items` -> `.order_items`, add live location watcher) and `tastifyyApp/app/(delivery)/home.tsx` (`rider_assigned -> picked_up -> out_for_delivery` buttons).

---

### Phase 4 — Database Hardening, Persistent Queues, Admin Cleanup & Observability (`P1/P2`)
**Objective:** Make DB schema reproducible, eliminate volatile in-memory state, fix duplicate/IDOR backend routes, and harden PII/operational reliability.

1. **Prisma Schema, Baseline Migration, Indexes & Constraints (`backend/prisma/`):**
   - Reconcile `restaurant_location_change_requests` in `schema.prisma` (add Prisma model + `LocationChangeRequestStatus` or remove cleanly via migration) and absorb `add_variant_addon_columns.sql`.
   - Generate a clean reproducible migration path (`prisma/migrations/` baseline + additive migration) so `render.yaml`'s `npx prisma migrate deploy` works on fresh environments cleanly.
   - Add missing FK relations (`DeliveryPartner.user_id -> User`, `Restaurant.approved_by`, make `AdminAuditLog.admin_id` nullable so `orderTimeoutWorker` writes `admin_id: null` with `details: { actor: 'system' }` instead of crashing on UUID `'system'`), and convert `DeliveryAssignment.status` / `WhatsAppNotificationLog.status` to safe constraints.
   - Add missing secondary `@@index`es on `orders`, `order_items`, `menu_items`, `menu_categories`, `addresses`, `restaurants`, `ratings`, `notifications`, `delivery_assignments`, `support_tickets`, `admin_audit_logs`, plus SQL `CHECK` constraints (`rating 1..5`, `quantity > 0`, `price >= 0`, `stock_quantity >= 0`).
2. **Replace In-Memory Queues & Volatile OTP Store (`S-10`) — `utils/memoryQueue.ts`, `utils/redis.ts`, `jobs/`:**
   - Add an immediate DB-driven cron/interval sweeper (every 60s) querying expired `pending` orders (`created_at < now - timeout`), pending `WhatsAppNotificationLog` retries (`next_retry_at <= now`), and retryable `refund_failed` rows so restarts on Render never strand orders.
   - Wire `REDIS_URL` with the already-installed `bullmq` + `ioredis` (plus Postgres fallback if Redis is absent in testing) for durable OTPs (`verifyOtp`), retry-backed queues (`sms`, `refund`, `payout`, `whatsapp-alert`), and Socket.IO Redis adapter for horizontal scaling.
3. **Fix Duplicate Routes, IDORs, Hardcoded Alerts & PII (`S-12`, `S-16`) — `admin.routes.ts`, `menu.routes.ts`, `review.routes.ts`, `whatsapp.service.ts`, `sms.service.ts`:**
   - Remove the 4 shadowed duplicate restaurant routes in `admin.routes.ts:422-491` (preserving pagination, `approved_by`/`approved_at`, and `rejection_reason`), whitelist/validate `PUT /admin/config` keys, prevent `PATCH /admin/support/:id/resolve` from cancelling `delivered` orders and ensure stock restore + timeout cancel + socket events on support cancellation.
   - Add restaurant ownership checks on `PATCH /menu/variants/options/:optionId/status`, `PUT/DELETE /menu/addons/:groupId`, `DELETE /menu/items/:itemId/variants/:groupId`, and exclude soft-deleted items in `DELETE /menu/categories/:id` & `restaurant.controller.ts`.
   - Remove hardcoded WhatsApp numbers (`whatsapp.service.ts:4`) into `AdminConfig`/env; ensure `sms.service.ts` fails cleanly in `NODE_ENV === 'production'` when `BLACKSMS_*` credentials are missing (and stops logging OTPs); make `launch-status` report real queue/socket/Redis health (`admin.routes.ts`).
   - Add application-level encryption (or field masking on list endpoints) for PAN/bank account/UPI columns, move KYC uploads (`utils/storage.ts` bucket `documents`) to private signed URLs, and add `GET /health` uptime monitoring + structured JSON error logging (e.g. Sentry / pino).

---

### Phase 5 — Website Production & UX Parity Polish (`P2`)
**Objective:** Close all remaining website UI bugs, SEO inconsistencies, and customer/partner UX gaps vs. mobile & live expectations.

1. **Customer Web Fixes — `website/src/pages/customer/`, `store/`:**
   - Fix `Checkout.tsx:255-261` (`setLoading(false)` inside `rzp.on('payment.failed')`) and display the Tax line in Bill Summary.
   - Upgrade `OrderDetails.tsx`: add Customer Cancel Order button (`status === 'pending'`, calling `PUT /orders/:id/status`), replace mock `setTimeout` in `handleSupportSubmit` with real `POST /api/support`, add `order:rider_assigned` / `order:picked_up` / `order:out_for_delivery` / `rider_location_update` socket subscriptions, and expand timeline stages.
   - Sync `website/src/store/activeOrderStore.ts` (`rider_assigned`, `picked_up`, `out_for_delivery` + localStorage dismissal persistence).
   - Fix `Home.tsx:265` canonical path (`/customer/home`), wire customer Favorites UI (`/customer/favorites`), and handle `401` token cleanup cleanly in `website/src/api/axios.ts`.
2. **Admin & Restaurant Web Fixes — `website/src/pages/admin/Dashboard.tsx`, `restaurant/Dashboard.tsx`:**
   - Replace native `window.confirm` / `window.prompt` / `alert` calls in `admin/Dashboard.tsx` with Tastifyy's `PopUpMessage` system (`website/src/store/popupStore.ts`).
   - Include `rider_assigned` and `picked_up` in `restaurant/Dashboard.tsx:114` `readyOrders` filter so ready orders don't disappear upon rider claim.

---

### Phase 6 — Mobile App Full Production Parity & Release Pipeline (`P2`)
**Objective:** Bring `tastifyyApp` to 100% feature parity with the website across Restaurant, Admin, Customer, and Push Notifications, and ready store release builds.

1. **Push Notifications & Release Config — `tastifyyApp/`:**
   - Install `expo-notifications`, wire Android FCM `google-services.json`, request push permission on auth, and register tokens with `POST /api/auth/fcm-token`.
   - Configure `eas.json` `"production"` and `"production-apk"` environment variables cleanly via EAS Secrets/Env for production Render (`tastifyyps.onrender.com`), live Razorpay key, and production Google OAuth client ID (remove test-only `rzp_test_mock` default risk).
2. **Restaurant Mobile Parity — `tastifyyApp/app/(restaurant)/`, `onboarding/restaurant.tsx`:**
   - Add 3-step Razorpay Route onboarding (`/payments/linked-account`, `/stakeholder`, `/product-config`) and PAN/bank settings.
   - Add Operating Hours editor (`PUT /profile/hours`), Logo/Cover image upload & delete (`/profile/logo`, `/cover`), Menu Variants & Add-ons builders, CSV Bulk Import (`/menu/bulk-import`), and Item Duplicate (`/menu/items/:id/duplicate`).
   - Upgrade `(restaurant)/analytics.tsx` with period selector (`today`, `7d`, `30d`, `custom`) + item breakdown, and replace `Alert.alert` in `(restaurant)/coupons.tsx` & `(customer)/offers.tsx` with `usePopupStore` + add `valid_until` picker.
3. **Admin & Customer/Delivery Cleanup — `tastifyyApp/app/(admin)/dashboard.tsx`, `(customer)/`, `(delivery)/`:**
   - Add Website parity tabs (`Users`, `Payouts` + retry/trigger, `Support Tickets` resolve, `Audit / WhatsApp Alerts`, `System Config`, `Profile`) to `(admin)/dashboard.tsx`.
   - Wire Customer Favorites toggle, live `/coupons` / offers integration, Tax row display in `cart.tsx`, and remove dead stub `app/(delivery)/dashboard.tsx`.

---

### Phase 7 — Verification Suite, CI/CD, Docs Sync & Production Cutover (`P2/P3`)
**Objective:** Verify end-to-end correctness with real integration tests, automated CI checks, reconciled documentation, and safe dashboard cutover.

1. **Test Suite Upgrade & Automated CI (`.github/workflows/ci.yml`):**
   - Rewrite mock-only tests (`phase-k`, `phase-l`, `phase-m`, `phase-q`, `workers`, `socket`) to exercise real routes, transactions, coupon limits, socket room authorization, OTP rate/lockout, and conditional payment state transitions; add API integration suite against a test Postgres instance (`prisma migrate deploy`) + Vitest smoke tests for `website`.
   - Add `.github/workflows/ci.yml` on PR/push: `backend` (`tsc --noEmit`, `jest`, `npm run build && git diff --exit-code dist/`), `website` (`npm run lint`, `tsc -b`, `vite build`), `tastifyyApp` (`expo lint`, `npx tsc --noEmit`).
2. **Reconcile `Project/*.md` (`single-source-of-truth` & `design-fidelity`):**
   - Update `Project/design.md` (`#FF7900` / `#269B24` / `#FFF5E8` once approved), `Project/apis.md` (singular `/api/payment/webhook`, tax rate, actual endpoints), `Project/payments.md`, `Project/functionality.md`, `Project/architecture.md`, `Project/database.md`, `Project/memory.md`, and `Project/test.md`.
3. **Dashboard & Production Cutover Checklist (Must Verify Outside Repo):**
   - **Supabase:** Inspect Auth audit logs for anomalous `updateUserById` events (from `S-01`) and rotate admin/partner passwords after Phase 1 deploy; confirm `documents` bucket is private (with signed URLs); verify `pg_dump` backup & PITR.
   - **Render:** Confirm `NODE_ENV=production`, strong `JWT_SECRET` (32+ chars), exact `CORS_ORIGIN`, `RAZORPAY_*`, `BLACKSMS_*`, `WHATSAPP_*`, `REDIS_URL`, `FIREBASE_SERVICE_ACCOUNT_KEY`; move off sleeping free tier (or enable uptime monitor) before launch traffic.
   - **Vercel (`tastifyy.in` & testing):** Verify `/sitemap.xml` rewrite points to active production API host (`tastifyyps.onrender.com`), COOP headers active, and `VITE_*` public vars match environment.
   - **Razorpay & Route Reconciliation:** Confirm webhook URL is `https://<api-host>/api/payment/webhook`, enable `payment.captured`, `payment.failed`, `order.paid`, `transfer.processed`, `payout.*`, `account.*`, `refund.*`; audit and settle any existing `on_hold` Route transfers accumulated prior to Phase 3.
   - **Live Socket Smoke Test:** Connect authenticated customer + restaurant + delivery sessions via `socket.io-client` and verify room join logs and realtime `order:created` / `order:restaurant_confirmed` / `rider_location_update` delivery.

---

## Key Decisions Needed Before Starting Phase 1

1. **Tax Rate:** Standardize on **2%** (currently in backend/website/mobile `cart.tsx`) or **5%** (currently in `Project/apis.md` + `payments.md` + `tastifyyApp/store/cartStore.ts`)?
2. **Restaurant Onboarding Gating:** Restore **strict admin approval** before new/resubmitted restaurants go live (matching Production `tastifyy.in`), or keep auto-approval only for testing?
3. **Pincode vs Radius Discovery:** Switch from strict single-pincode equality filtering (`customer.routes.ts:506`) back to **pincode-tier priority sorting + radius filtering**?
4. **Delivery Flow & Base Pay:** Unify on pull-claim + full state machine (`rider_assigned -> picked_up -> out_for_delivery -> delivered`) with a minimum rider base payout even when `FREE_DELIVERY_ENABLED=true`?
5. **Design Doc Update & Target Environment:** Confirm updating `Project/design.md` from `#E86A22`/`#FFF8F5` to the live `#FF7900`/`#FFF5E8` tokens, and confirm implementing Phases 1–7 against the **Testing branch/environment first** (`tastifyy-test-backend.onrender.com`) before production cutover.
