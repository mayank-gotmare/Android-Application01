# Phase 3 — Menu, Cart, Pricing & Checkout

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phase 1 (`REDIS_URL`, `outbox_events`), Phase 2 (PostGIS Zones)  
> **Target SLOs:** Menu load `p99 < 200 ms`; Order placement `p99 < 1 s`; Zero price-tampering or duplicate charges.

---

## 1. Feature 3.1 — Versioned Menus, Stock & Async Bulk Import

### 1.1.1 Current State vs. Target
- **Current:** `GET /api/customer/restaurants/:id/menu` queries `Restaurant`, `MenuCategory`, `MenuItem`, and `MenuItemCustomization` from PostgreSQL on every request. `POST /api/menu/bulk-import` parses CSV synchronously in the request thread.
- **Target:** Versioned immutable menu blobs (`menu:{id}:v{n}`) in Redis/CDN + write-through `stock:{id}` Redis hash + background CSV import worker.

### 1.1.2 Database & Redis Schema
- **Prisma (`Restaurant`):** Add `menu_version Int @default(1)`.
- **Redis Keys:**
  - `menu:{restaurant_id}:v{version}` → full JSON payload of categories, items, variants, and add-ons (TTL `86400s`, CDN-cacheable).
  - `menu:ver:{restaurant_id}` → current integer version.
  - `stock:{restaurant_id}` → Redis Hash `{ [item_id]: available_qty_or_flag }`.

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Menu Read Path (`controllers/menu.controller.ts` / `routes/customer.routes.ts`):**
   - Read `ver = GET menu:ver:{id}` → fetch `menu:{id}:v{ver}` → `HGETALL stock:{id}` → overlay live `is_available` / `stock_quantity` in memory.
2. **Menu Write Path:**
   - Inside `prisma.$transaction`, update item/category, increment `restaurant.menu_version`, emit `menu.updated` to `outbox_events`, and rebuild `menu:{id}:v{newVer}` + `HSET stock:{id}`.
3. **Atomic Stock Reservation:**
   - On `POST /api/orders`, decrement PostgreSQL `stock_quantity` (`WHERE stock_quantity >= qty`) AND sync `HINCRBY stock:{id} itemId -qty` after commit.
4. **Async CSV Bulk Import:**
   - `POST /api/menu/bulk-import` uploads CSV to Storage, creates a `BulkImportJob` record, enqueues job, and returns `202 Accepted { job_id }`; `GET /api/menu/bulk-import/:jobId` reports progress and row errors.

### 1.1.4 Verification & Exit Criteria
- [ ] Menu read p99 `< 200 ms` with Redis hit rate `> 95%`.
- [ ] Concurrent checkout test on `stock_quantity = 1` succeeds for 1 user and returns `409 OUT_OF_STOCK` for the second.

---

## 2. Feature 3.2 — Server-Synced Cart & Signed Pricing Engine

### 2.1.1 Current State vs. Target
- **Current:** Cart lives only in client `localStorage` (`website`) / `AsyncStorage` (`tastifyyApp`). Pricing is computed ad-hoc during `POST /api/orders`.
- **Target:** Server-synced Redis cart (`cart:{user_id}`), standalone Pricing Engine (`POST /api/cart/price`) issuing HMAC-signed `quote_id` (10-min TTL), and atomic Redis coupon budgets.

### 2.1.2 Redis Schema
- `cart:{user_id}` → JSON `{ restaurant_id, items: [{ menu_item_id, qty, option_ids }], menu_version, updated_at }`, TTL `604800s` (7 days).
- `quote:{quote_id}` → JSON `{ user_id, restaurant_id, address_id, coupon_id, breakdown, items_snapshot, expires_at }`, TTL `600s` (10 min).
- `coupon:budget:{coupon_id}` → remaining budget / uses integer (decremented atomically via `DECR`).

### 2.1.3 Backend Implementation (`backend/src/`)
1. **Cart Endpoints (`routes/cart.routes.ts`):**
   - `GET /api/cart` — returns synced cart, flagging any items whose price/availability changed since `menu_version`.
   - `PUT /api/cart` — validates single-restaurant rule, item existence, and customization constraints; saves to Redis.
2. **Pricing Engine (`POST /api/cart/price`):**
   - Inputs: `{ address_id, coupon_code?, tip_amount? }`.
   - Computes: `item_subtotal`, `packaging_charges`, `delivery_fee` (from PostGIS zone + distance), `platform_fee`, `tax_amount` (GST), `discount_amount` (via `coupon.service.ts`), `grand_total`.
   - Generates `quote_id = UUID` + HMAC-SHA256 signature over `(quote_id, user_id, grand_total, expires_at)` and stores snapshot in Redis `quote:{quote_id}`.
3. **Coupon Budget Guard:**
   - On order creation, atomically decrement `coupon:budget:{coupon_id}` in Redis (if `< 0`, `INCR` back and reject `COUPON_DEPLETED`).

### 2.1.4 Web & Mobile Implementation
- Update `useCartStore` (`website/` & `tastifyyApp/`) to sync with `GET/PUT /api/cart` when authenticated.
- Update `Checkout.tsx` / `cart.tsx` to call `POST /api/cart/price` on address/coupon/tip change and submit `quote_id` to `POST /api/orders`.

### 2.1.5 Verification & Exit Criteria
- [ ] Adding an item on Mobile appears in Web cart on refresh.
- [ ] Modifying `grand_total` on client or replaying an expired `quote_id` fails with `400 INVALID_QUOTE`.

---

## 3. Feature 3.3 — Checkout, Multi-Gateway Payments & Reconciliation

### 3.1.1 Current State vs. Target
- **Current:** `POST /api/orders` creates Razorpay order directly; `verify-payment` confirms; `sweeper.ts` cancels unpaid orders after 30m.
- **Target:** Payment Router with multi-gateway failover, 24h Redis `Idempotency-Key` response cache, Saga compensation, and active **60s Payment Reconciliation Poller**.

### 3.1.2 Backend Implementation (`backend/src/`)
1. **Payment Gateway Abstraction (`services/paymentRouter.service.ts`):**
   - Interface `PaymentGatewayAdapter { createOrder, verifySignature, fetchStatus, refund }`.
   - Primary: `RazorpayAdapter`; Secondary: `CashfreeAdapter` / `PayUAdapter` with circuit breaker (failover if 5xx rate > 10% over 1m).
2. **Idempotency Middleware (`middlewares/idempotency.ts`):**
   - Reads `Idempotency-Key` header; if `idem:{user_id}:{key}` exists in Redis, immediately returns cached `{ status, body }` (24h TTL).
3. **Active Reconciliation Poller (`jobs/paymentReconciler.ts`):**
   - Every 60s, queries `orders WHERE payment_method != 'cod' AND payment_status IN ('pending', 'processing') AND created_at < now() - interval '2 minutes'`.
   - Calls `gateway.fetchStatus(razorpay_order_id)`:
     - If `captured` and order still `pending` → promote to `restaurant_confirmed` + emit outbox event.
     - If `captured` and order already `cancelled` → immediately trigger `processRefund()` (late-capture auto-refund).
     - If `failed` or > 15m abandoned → mark `cancelled`, restore stock, and release coupon budget.

### 3.1.3 Verification & Exit Criteria
- [ ] Dropping `/api/payment/webhook` in staging still confirms paid orders within 60–120s via `paymentReconciler.ts`.
- [ ] Late-captured payment on an expired order triggers automatic refund without manual intervention.
