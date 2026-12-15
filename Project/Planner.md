# Tastifyy — Large-Scale Production System Design & Engineering Planner

> **Purpose:** End-to-end engineering blueprint to evolve **Tastifyy** from its current monolith (`backend/`, `website/`, `tastifyyApp/`) into a high-availability, horizontally scalable, production-grade food delivery platform.  
> **Baseline:** [features.md](file:///c:/Projects/android-application01/Project/features.md)  
> **Reference Architecture:** Large-scale Zomato-class food delivery & discovery design.

---

## 1. Current Baseline vs. Target Production Scale

| Dimension | Current State (v2.0 Monolith) | Target Production Scale |
|---|---|---|
| **Compute** | Single Node.js/Express service on Render (`backend/src/index.ts`) | Stateless microservices / modular workers on Kubernetes (EKS/GKE) with HPA + pre-scaling |
| **Database** | Single Supabase PostgreSQL instance (`schema.prisma`) | Sharded PostgreSQL (Orders, Ledger), Read Replicas, Elasticsearch (Search), Cassandra (Tracking/Reviews/Notifs) |
| **Cache & Queues** | Optional `REDIS_URL` + BullMQ with in-memory fallback + 60s `sweeper.ts` | Managed Redis Cluster (Cache, Cart, Sessions, GEO, Rate Limits, Coupon Budgets) + Kafka Event Bus |
| **Real-Time** | Single-node Socket.IO (`socket.ts`) | Horizontally scaled WebSocket / MQTT Gateway backed by Redis Pub/Sub & Kafka |
| **Availability SLO** | Best-effort single-region | **99.99%** on ordering, payment, and live tracking paths; multi-AZ synchronous DB replicas |
| **Latency SLOs** | Cold-start sensitive (45s client timeout) | Search **p99 < 300 ms**, Menu **p99 < 200 ms**, Order placement **p99 < 1 s**, Location fan-out **< 2–3 s** |
| **Throughput Targets** | Regional (Sakoli launch) | **300–1,000+ orders/s** peak, **25 K search QPS**, **100 K+ rider GPS writes/s** |

---

## 2. Target High-Level Architecture

```mermaid
flowchart TB
    subgraph Clients
        WEB[Website / PWA - Next/React]
        MOB[Mobile App - Expo React Native]
        POS[Restaurant POS / Partner Web]
        RDR[Rider App]
    end

    WEB & MOB & POS & RDR --> CDN[CDN - Media & Versioned Menus]
    WEB & MOB & POS & RDR --> LB[Global LB / WAF / GeoDNS]
    LB --> GW[API Gateway - Auth, Rate Limit, Routing]
    LB --> WSG[WebSocket / MQTT Gateway]

    GW --> AUTH[User & Auth Service]
    GW --> GEO[Location & Zone Service]
    GW --> SRCH[Search & Discovery]
    GW --> MENU[Restaurant & Menu Service]
    GW --> CART[Cart & Pricing Engine]
    GW --> ORD[Order Service]
    GW --> PAY[Payment & Ledger Service]
    GW --> DISP[Dispatch Service]
    GW --> TRK[Tracking Service]
    GW --> SUP[Support & Review Service]

    ORD <--> K[(Kafka Event Bus)]
    PAY <--> K
    DISP <--> K
    TRK <--> K
    MENU <--> K

    K --> NOTIF[Notification Service]
    K --> ETA[ETA & ML Service]
    K --> FRD[Fraud Service]
    K --> IDX[Search Indexer]
    K --> PAYOUT[Settlement & Payout Batch]

    IDX --> ES[(Elasticsearch)]
    SRCH --> ES
    ORD --> PG_O[(Sharded PostgreSQL)]
    PAY --> PG_L[(PostgreSQL Ledger)]
    TRK --> RG[(Redis GEO)]
    TRK --> CAS[(Cassandra - History & Reviews)]
    CART --> RC[(Redis Cluster)]
    MENU --> RC
```

**Core Architectural Principles**
1. **CQRS for Discovery:** Writes go to PostgreSQL; CDC / Kafka events update Elasticsearch and Redis so search never hits the transactional OLTP DB.
2. **Transactional Outbox + Saga:** Every order/payment state change writes an `outbox` row in the same ACID transaction before publishing to Kafka.
3. **Zone-Based Partitioning:** Cities and delivery zones (polygons in PostGIS + Geohash/H3) isolate dispatch, surge, and tracking load.
4. **Hot-Path Isolation:** Rider GPS pings bypass PostgreSQL completely (MQTT/HTTP → Kafka → Redis GEO + Cassandra).

---

## 3. Feature-by-Feature Large-Scale System Design

### 3.1 Authentication, Sessions & Security
- **Current:** Email/password, BlackSMS OTP (5m TTL in Redis/memory), Google OAuth, custom HS256 JWT + Redis logout blacklist, AES-256-GCM `piiCrypto.ts`.
- **Target Large-Scale Design:**
  - **Token Architecture:** Short-lived Access JWT (**15 min**) + revocable, rotating Refresh Token (**30 days**) stored server-side per device.
  - **OTP Hardening:** Hash OTPs in Redis (`otp:{phone}`), enforce max 3–5 attempts with exponential lockout, and apply multi-dimensional rate limits (phone + IP + device fingerprint) to block SMS pumping.
  - **Device Binding & Risk:** Capture device fingerprint on login/verify and emit `user.login` events to the Fraud Service.
  - **Secrets & Compliance:** Migrate keys to KMS / Vault with automated rotation; enforce PCI-DSS tokenisation (zero raw card PAN storage) and DPDP Act PII retention/masking policies.

### 3.2 Location, Zones & Address Management
- **Current:** GPS/Nominatim/BigDataCloud reverse-geocode, `api.postalpincode.in`, hardcoded Sakoli `DELIVERY_ZONES`, Haversine distance.
- **Target Large-Scale Design:**
  - **Geo Hierarchy:** `Country → City → Zone (PostGIS Polygon) → Geohash (precision 6–7) / H3 → Lat/Lng`.
  - **Serviceability Engine:** Point-in-polygon lookup in PostGIS + Redis-cached zone metadata (`zone_state:{zone_id}`) checking active hours, rain/surge throttling, and rider availability.
  - **Reverse-Geocode Cache:** Cache geocoding provider responses in Redis by rounded `(lat, lng)` (5-decimal precision) to cut external Maps API costs and latency.

### 3.3 Restaurant Discovery, Search & Home Feed
- **Current:** `GET /customer/restaurants` and `GET /restaurants/search` querying PostgreSQL directly.
- **Target Large-Scale Design:**
  - **Indexing Pipeline:** Debezium CDC or domain events (`restaurant.updated`, `menu.updated`) → Kafka → Search Indexer → **Elasticsearch** denormalised documents (restaurant + top dishes + cuisines + `geo_point` + Bayesian rating).
  - **Real-Time Overlays:** Fast-changing flags (`is_open`, `busy_mode`, item stock) stored in Redis and merged at query time without full re-indexing.
  - **Search Capabilities:** Edge n-gram autocomplete, fuzzy typo tolerance, culinary synonyms, nested dish search, cursor-based pagination, and Redis query caching (`search:{geohash6}:{filter_hash}`, 30–60s TTL).
  - **Home Feed:** Precomputed collections (`Top Rated`, `Trending`, `Under ₹200`) per geohash cell (`feed:{geohash6}:{hour}`) + ML re-ranking at request time.

### 3.4 Restaurant Page, Menu, Variants & Stock
- **Current:** `GET /customer/restaurants/:id/menu` from PostgreSQL; CSV bulk import; `stock_quantity` on `MenuItem`.
- **Target Large-Scale Design:**
  - **Versioned Menu Blobs:** On menu mutation, bump `menu_version` and store immutable JSON blob at `menu:{restaurant_id}:v{n}` in Redis/CDN (zero stale reads).
  - **Write-Through Stock Hash:** Store item availability in Redis hash `stock:{restaurant_id}` for sub-ms reads and atomic `DECR` / `HINCRBY` during checkout.
  - **Async Bulk Import:** Offload CSV/OCR menu imports to a background worker with validation reports and automatic search re-indexing.

### 3.5 Cart & Pricing Engine
- **Current:** Client-persisted Zustand cart (`localStorage` / `AsyncStorage`), `POST /orders/validate-coupon`, fee calculation inside `POST /orders`.
- **Target Large-Scale Design:**
  - **Server-Synced Cart:** Persist `cart:{user_id}` in Redis (7-day TTL) for seamless Web ↔ Mobile sync, re-validating prices against the latest `menu_version` on every mutation.
  - **Signed Price Quotes (`quote_id`):** `POST /v1/cart/price` returns a full breakdown (`item_total`, `packaging`, `delivery_fee`, `platform_fee`, `GST`, `tip`, `discount`, `grand_total`) plus a cryptographically signed `quote_id` (10-min TTL). `POST /v1/orders` accepts `quote_id` to eliminate client price tampering.
  - **Atomic Coupon Budgets:** Track global campaign budgets via `DECR coupon:{id}:budget` in Redis and record funding splits (`platform` vs `restaurant`) for settlement.

### 3.6 Checkout, Payments, Refunds & Reconciliation
- **Current:** Razorpay Checkout + COD, `idempotency_key` on `Order`, `/api/payment/webhook`, `processRefund()` with rollback, `sweeper.ts` 30m cleanup.
- **Target Large-Scale Design:**
  - **Order Placement Saga:**
    1. Deduplicate via `Idempotency-Key` (24h response cache in Redis + DB unique constraint).
    2. Validate `quote_id`, stock, and serviceability → create order (`PAYMENT_PENDING`).
    3. Reserve coupon budget → create gateway payment intent.
    4. Confirm **only** via signed server-side webhook or active gateway polling (reconciliation job every 60s for orders stuck > 10m).
  - **Multi-Gateway Failover:** Abstract payment gateways behind a Payment Router with health-based routing and circuit breakers.
  - **Double-Entry Ledger:** Every capture, refund, fee, and tax writes balanced debit/credit rows in `ledger_entries` (PostgreSQL).
  - **Idempotent Refunds:** Keyed by `(order_id, refund_type)`; supports instant wallet credit or original-source gateway refund, plus daily 3-way reconciliation (Gateway ↔ Ledger ↔ Bank).

### 3.7 Order Lifecycle State Machine & Kitchen Display
- **Current:** 10-state `OrderStatus` enum, Socket.IO Kanban board, 10m timeout sweeper.
- **Target Large-Scale Design:**
  - **Centralised Optimistic-Locked Transitions:** `UPDATE orders SET status=?, version=version+1 WHERE id=? AND version=?` + append-only `order_status_history` + `outbox` event in one DB transaction.
  - **Delay Queues:** Replace polling intervals with partitioned delay queues (Kafka/Redis ZSET) for 3–5m restaurant auto-reject, payment expiry, and rider-not-found escalation.
  - **Unmissable Partner Alerts:** WebSocket + FCM high-priority ring + **IVR automated voice call fallback** if unacknowledged after 60s.
  - **Kitchen Controls:** Busy mode (auto-adjusts prep time & search ETA), out-of-stock substitution/partial-refund prompt, and POS webhook APIs for chain restaurants.

### 3.8 Delivery Partner Dispatch & Assignment
- **Current:** `assignment.service.ts` Haversine nearest-first + available pool pull-claim (`>= ₹20` / `DELIVERY_BASE_FEE`).
- **Target Large-Scale Design:**
  - **Zone-Sharded Dispatchers:** One Kafka partition / dispatcher per `zone_id` to eliminate cross-zone lock contention.
  - **Just-In-Time Dispatch:** Schedule dispatch at `now + prep_time − estimated_rider_travel` so riders don't wait idle and food doesn't sit cold.
  - **Batch & Bipartite Matching:** Every few seconds, match unassigned orders × candidate riders (`Redis GEOSEARCH` 2–5 km) using a weighted cost function (`travel_time`, `|arrival - ready_time|`, `idle_fairness`, `acceptance_rate`, `batching_bonus`) solved via Hungarian / min-cost flow.
  - **Order Stacking:** Combine 2 orders from the same/nearby restaurant heading in a compatible direction within an ETA penalty threshold.
  - **Concurrency & Fallbacks:** Acquire `SET rider_lock:{id} order_id NX EX 30` before sending an offer; on timeout/reject, widen radius, add surge rider pay, or escalate to ops.

### 3.9 Real-Time Order Tracking & Live GPS
- **Current:** Socket.IO `update_location` → `rider_location_update` + `POST /api/delivery/location`.
- **Target Large-Scale Design:**
  - **High-Throughput Ingestion:** Rider app batches/streams pings over **MQTT or lightweight HTTP** (adaptive 3–5s interval) → Kafka `rider.location` (partitioned by `rider_id`).
  - **Dual Sink:**
    - **Hot Path:** Tracking Service updates `GEOADD riders:{zone}` + `HSET rider:{id}` in Redis and publishes to `order:{order_id}` on Redis Pub/Sub → WebSocket Gateway → Customer App.
    - **Cold Path:** Async consumer writes GPS trail to **Cassandra** (30–90 day TTL) for distance-pay verification, dispute resolution, and ETA training.
  - **GPS Hygiene:** Map-matching / Kalman smoothing to snap to roads and filter impossible speed jumps / mock-location spoofing.
  - **Graceful Fallback:** Client automatically falls back to `GET /orders/{id}/location` polling (5–10s) if WebSocket disconnects.

### 3.10 ETA Prediction
- **Current:** Static `avg_preparation_time_mins` + Haversine distance.
- **Target Large-Scale Design:**
  - **Decomposed ML Pipeline:** `ETA = confirm_time + prep_time + rider_to_rest + wait_time + rest_to_cust + last_mile`.
  - **Online Feature Store (Redis):** Serves real-time restaurant queue depth, live zone traffic, weather, and rider speed profiles to a low-latency model server (GBDT/Deep model).
  - **Promised vs. Live ETA:** Promised ETA (with buffer) locked at checkout; Live ETA recomputed on every state transition and GPS ping.

### 3.11 Multi-Channel Notifications
- **Current:** `Notification` table, Socket.IO `notification:new`, Firebase FCM (`notification.service.ts`), BlackSMS, WhatsApp backup logs.
- **Target Large-Scale Design:**
  - **Priority Separation:** Dedicated Kafka consumers & worker pools for **Transactional** (order/OTP/refund — zero throttling) vs. **Marketing** (batched, quiet-hours aware).
  - **Idempotency & Preferences:** Dedupe via `notif:{event_id}:{channel}` in Redis; enforce user opt-outs and quiet hours.
  - **Channel Fallback:** Push (FCM/APNs) → SMS/WhatsApp fallback on delivery receipt failure; live ongoing notification / Live Activities for active tracking.

### 3.12 Ratings, Reviews & Moderation
- **Current:** `Rating` model (food, restaurant, delivery ratings + text/tags/photos).
- **Target Large-Scale Design:**
  - **Storage:** Partition reviews in **Cassandra** by `(restaurant_id, created_at DESC)`; upload photos directly to S3/Storage via pre-signed URLs.
  - **Async Moderation:** ML profanity/image-safety + fake-review burst/graph detection before transitioning `PENDING_MODERATION → PUBLISHED`.
  - **Bayesian Aggregation:** Stream `review.published` to incrementally update `(sum, count)` and compute a **Bayesian average** so low-count 5.0 stores don't outrank high-volume 4.6 stores.

### 3.13 Customer Support & Number Masking
- **Current:** `SupportTicket` CRUD + Admin resolution modal with optional refund.
- **Target Large-Scale Design:**
  - **Self-Serve Bot First:** Order-context chatbot checks deterministic policy rules + user fraud score to auto-issue instant refunds/coupons for verified missing/late items.
  - **Agent CRM & Number Masking:** Escalated tickets route to skill-based queues with full order timeline & rider GPS path; integrate virtual-number telephony masking so customer, rider, and restaurant never expose personal phone numbers.

### 3.14 Payouts, Razorpay Route & Ledger Settlement
- **Current:** Razorpay Route 4-step onboarding + `on_hold` transfer release; RazorpayX automated rider payouts (`payout.service.ts`).
- **Target Large-Scale Design:**
  - **Double-Entry Accounting:** All settlements driven by `ledger_entries` rather than ad-hoc order column sums.
  - **Batch Settlement Engine:** Daily/weekly scheduled job aggregates `item_total + packaging − commission − restaurant_discount_share − TDS/TCS − fault_penalties + adjustments`, generates GST invoices, and triggers idempotent bank/Route payouts.
  - **Reconciliation:** Automated daily matching of Gateway settlements ↔ Ledger ↔ Bank statements, flagging discrepancies to Finance Ops.

### 3.15 Surge / Dynamic Fees & Peak Handling
- **Current:** Static `AdminConfig` (`FREE_DELIVERY_ENABLED`, `DELIVERY_BASE_FEE`).
- **Target Large-Scale Design:**
  - **Real-Time Zone State:** Stream job (Flink / Kafka Streams) computes `demand / supply` ratio, average assignment latency, and weather per zone every 1–2 minutes → writes `zone_state:{zone_id}` to Redis.
  - **Multi-Sided Throttling:** Automatically adjusts customer delivery fees, shrinks delivery radius, increases rider surge pay, and throttles overloaded kitchens.
  - **Load Shedding:** Under extreme spikes, shed non-critical features first (AI recommendations, review photos, analytics sampling) while protecting `login → cart → checkout → payment → tracking`.

### 3.16 Fraud & Abuse Detection
- **Current:** Basic `idempotency_key`, coupon usage limits, and admin user blocking.
- **Target Large-Scale Design:**
  - **Real-Time Scoring (< 50 ms):** Evaluate device fingerprint, IP/address graph, payment instrument reuse, and velocity on checkout/coupon apply.
  - **Threat Mitigations:** Disable COD for high-risk orders; flag refund-abuse accounts; detect rider mock-GPS / distance inflation; cluster-detect fake reviews and restaurant self-ordering.

### 3.17 Onboarding & KYC (Restaurant & Delivery)
- **Current:** Multi-step Web/Mobile wizards + Supabase Storage uploads + manual Admin approval.
- **Target Large-Scale Design:**
  - **Automated Verification:** Pre-signed direct-to-storage uploads + third-party API verification (FSSAI, PAN, GST, Driving Licence, RC, bank penny-drop) before queuing exceptions for ops review.
  - **Activation Event:** `restaurant.activated` / `rider.activated` triggers search indexing, new-partner discovery boost, and dispatch pool registration.

### 3.18 Admin Console, Config & Audit
- **Current:** 10-tab Admin Dashboard, `AdminConfig`, `AdminAuditLog`, signed KYC URLs.
- **Target Large-Scale Design:**
  - **Dynamic Config & Kill Switches:** Back `AdminConfig` with Redis/etcd pub-sub for instant feature flags (e.g., disable online payments, enable surge, shed recommendations) without redeploying.
  - **Immutable Audit & RBAC:** Stream `AdminAuditLog` to append-only cold storage with granular ops roles (Support Agent vs. Finance Ops vs. Super Admin).

### 3.19 AI Assistant (FoodieBot) & Personalisation
- **Current:** `POST /api/ai/recommend` deterministic intent parser + DB query (+ optional `GEMINI_API_KEY`).
- **Target Large-Scale Design:**
  - **Two-Stage Retrieval & Ranking:** Candidate generation (geohash trending + collaborative filtering + two-tower embeddings in a vector DB) → Learning-to-Rank model (CTR × conversion, ETA, price affinity) → LLM conversational wrapper for natural-language queries.
  - **Experimentation:** Built-in A/B testing framework logging impressions, clicks, and conversions to the data lake.

### 3.20 Web SEO, Local Discovery & PWA
- **Current:** Client-rendered Vite SPA (`SeoMetadata.tsx`, `/food-delivery-in-sakoli`, `/restaurant/:seoSlug`), Vercel `/sitemap.xml` rewrite, `sw.js`.
- **Target Large-Scale Design:**
  - **SSR / Edge Rendering:** Migrate public discovery pages (`/`, `/food-delivery-in-*`, `/restaurant/*`) to SSR/ISR (e.g., Next.js or edge pre-rendering) so search crawlers receive full HTML + JSON-LD without JS execution.
  - **Sharded Sitemaps:** Split `/sitemap.xml` into sitemap index files by city/category as restaurant count scales past 50 K URLs.

---

## 4. Feature-Wise Phase-by-Phase Implementation Plan

Each phase below is organized **by feature**, detailing the exact **Backend/DB**, **Web/Mobile**, and **Exit Criteria** deliverables needed to take Tastifyy to large-scale production.

---

### Phase 1 — Foundation: Auth Hardening, Outbox & Observability

#### 1.1 Feature: Authentication, Sessions & Security Hardening
- **Goal:** Eliminate SMS pumping, token replay, and cold-start session drops.
- **Backend & DB:**
  - Provision managed Redis (`REDIS_URL`) so OTPs, BullMQ queues, and JWT revocation survive restarts.
  - Add `refresh_tokens` table (`token_hash`, `user_id`, `device_id`, `expires_at`, `revoked_at`) in `backend/prisma/schema.prisma`.
  - Update `auth.controller.ts` & `utils/jwt.ts`: issue **15-min Access JWT** + **30-day rotating Refresh Token**; hash OTPs in Redis (`otp:{phone}`) with max 5 attempts + exponential lockout; rate-limit by `(phone, IP, device_id)`.
  - Enforce `PII_ENCRYPTION_KEY` via KMS/secrets manager and verify `piiCrypto.ts` coverage on all bank/PAN/Aadhaar fields.
- **Web & Mobile:**
  - Update `website/src/api/axios.ts` and `tastifyyApp/api/axios.ts` interceptors to transparently refresh expired 15-min access tokens via `POST /api/auth/refresh` (with single-flight promise lock).
  - Pass `device_id` header on login/OTP verify.
- **Exit Criteria:** Refresh rotation tested under concurrent 401s; OTP brute-force locked after 5 wrong tries; zero raw OTPs in Redis.

#### 1.2 Feature: Transactional Outbox & Production Observability
- **Goal:** Guarantee zero lost domain events and full request/order traceability.
- **Backend & DB:**
  - Add `outbox_events` (`id`, `aggregate_type`, `aggregate_id`, `topic`, `payload`, `status`, `created_at`, `published_at`) and `processed_events` (`event_id`, `consumer_group`, `processed_at`) to `schema.prisma`.
  - Upgrade `utils/logger.ts` to emit structured JSON logs with `trace_id`, `user_id`, and `order_id`.
  - Expose Prometheus `/metrics` endpoint (RPS, p95/p99 latency, DB pool, queue lag) and synthetic `/health` checks.
- **Exit Criteria:** Every order/payment mutation writes an `outbox_events` row in the same ACID transaction; OpenTelemetry/Prometheus metrics scraped cleanly.

---

### Phase 2 — Geo, Discovery, Search & SEO

#### 2.1 Feature: Location, PostGIS Zones & Address Serviceability
- **Goal:** Replace hardcoded Sakoli zones with scalable city/polygon serviceability.
- **Backend & DB:**
  - Enable PostGIS extension; add `zones` table (`id`, `city_id`, `name`, `polygon` geometry, `is_active`, `surge_multiplier`) and `geohash` column on `addresses` & `restaurants`.
  - Build `Location/Geo Service` module: point-in-polygon zone lookup, Redis-cached reverse-geocoding (`geocode:{lat5}:{lng5}`), and zone-level serviceability API.
- **Web & Mobile:**
  - Update `LocationModal` (`website/` & `tastifyyApp/`) and `locationStore.ts` to consume dynamic `GET /api/customer/zones` instead of hardcoded `DELIVERY_ZONES`.
- **Exit Criteria:** Point-in-polygon lookup < 10 ms; reverse-geocoding cache hit rate > 80%.

#### 2.2 Feature: Restaurant Discovery, Search & Home Feed (CQRS)
- **Goal:** Sub-300 ms search and home feed decoupled from OLTP PostgreSQL.
- **Backend & DB:**
  - Stand up **Elasticsearch** cluster with `restaurants_v1` index (restaurant + nested top dishes + `geo_point` + Bayesian rating).
  - Build **Search Indexer** worker consuming `restaurant.updated` / `menu.updated` outbox events.
  - Upgrade `customer.routes.ts` & `restaurant.routes.ts` (`/restaurants/search`, `/customer/restaurants`) to query Elasticsearch with Redis caching (`search:{geohash6}:{filter_hash}`, 30–60s TTL) + Redis overlay for `is_open` / stock.
  - Add geohash-cached Home Feed endpoint (`GET /api/customer/feed`) with edge n-gram autocomplete and typo tolerance.
- **Web & Mobile:**
  - Wire `Search.tsx` / `search.tsx` to autocomplete suggestions, cursor pagination, and multi-facet filters (`veg`, `rating >= 4`, `fast_delivery`, `offers`).
- **Exit Criteria:** Search p99 < 300 ms at 1,000+ QPS load test; zero search queries hitting primary PostgreSQL.

#### 2.3 Feature: Web SEO, Local Discovery & PWA
- **Goal:** Instant crawlable HTML + JSON-LD for all public discovery pages.
- **Web (`website/`):**
  - Add SSR / edge pre-rendering (or Vite SSR / Next.js migration for public routes `/`, `/food-delivery-in-*`, `/restaurant/:seoSlug`) so crawlers receive full HTML + `Restaurant`/`Menu`/`FAQPage` JSON-LD without JS.
  - Update `seo.controller.ts` to support sharded sitemap indexes (`/sitemap-index.xml`, `/sitemap-cities-*.xml`) when URLs scale.
- **Exit Criteria:** `curl` on `/restaurant/:seoSlug` returns complete HTML metadata and JSON-LD; Lighthouse SEO >= 95.

---

### Phase 3 — Menu, Cart, Pricing & Checkout

#### 3.1 Feature: Versioned Menus, Stock & Async Bulk Import
- **Goal:** Sub-200 ms menu reads and race-free inventory tracking.
- **Backend & DB:**
  - Add `menu_version` integer to `Restaurant` in `schema.prisma`.
  - On any `menu.routes.ts` mutation, increment `menu_version`, publish `menu:{restaurant_id}:v{n}` JSON blob to Redis/CDN, and sync `stock:{restaurant_id}` Redis hash.
  - Offload `POST /api/menu/bulk-import` CSV parsing to a background queue worker with row-level error reporting.
- **Web & Mobile:**
  - `RestaurantDetails.tsx` & `restaurant/[id].tsx` fetch versioned menu + real-time stock overlay.
- **Exit Criteria:** Menu load p99 < 200 ms; concurrent checkouts on last-item stock never oversell (`stock_quantity >= 0`).

#### 3.2 Feature: Server-Synced Cart & Signed Pricing Engine
- **Goal:** Cross-device cart persistence and tamper-proof checkout pricing.
- **Backend & DB:**
  - Add `GET/PUT /api/cart` backed by Redis `cart:{user_id}` (7-day TTL) validating items against current `menu_version`.
  - Build `POST /api/cart/price` returning full breakdown (`item_total`, `packaging`, `delivery_fee`, `platform_fee`, `GST`, `tip`, `discount`, `grand_total`) + HMAC-signed `quote_id` (10-min TTL).
  - Move coupon global budget tracking to atomic Redis `DECR coupon:{id}:budget` with DB fallback.
- **Web & Mobile:**
  - Sync `useCartStore` with `/api/cart` on login/change; pass `quote_id` from `Checkout.tsx` / `cart.tsx` into `POST /api/orders`.
- **Exit Criteria:** Price tampering on `POST /api/orders` rejected (`400 INVALID_QUOTE`); cart syncs seamlessly between Web and Mobile.

#### 3.3 Feature: Checkout, Multi-Gateway Payments & Reconciliation
- **Goal:** 99.99% checkout reliability with zero stranded payments.
- **Backend & DB:**
  - Introduce **Payment Router** abstraction in `paymentLifecycle.service.ts` supporting Razorpay primary + secondary gateway failover with circuit breakers.
  - Store `Idempotency-Key` responses in Redis (24h TTL) + DB unique constraint.
  - Implement active **60s Payment Reconciliation Poller** for `PAYMENT_PENDING` orders > 10m (polling gateway status API if webhook was missed, auto-refunding if order already expired).
  - Enforce Saga compensation on checkout failure (cancel order → release coupon → refund capture).
- **Exit Criteria:** Simulated webhook drop recovers via 60s poller; duplicate `Idempotency-Key` returns cached response without double charge.

---

### Phase 4 — Order Lifecycle, Kitchen Display & Notifications

#### 4.1 Feature: Optimistic-Locked Order State Machine & Kitchen Display
- **Goal:** Eliminate race conditions on concurrent order transitions and missed kitchen orders.
- **Backend & DB:**
  - Add `version` (Int) on `Order` and `order_status_history` table (`order_id`, `from_status`, `to_status`, `actor_id`, `actor_role`, `reason`, `created_at`) in `schema.prisma`.
  - Refactor `order.routes.ts` `PUT /:id/status` to use optimistic locking (`WHERE id=? AND version=?`) + atomic outbox write.
  - Replace `setInterval` timers with **partitioned delay queues** for 3–5m restaurant auto-reject and rider escalation.
  - Add **IVR Automated Voice Call fallback** if a restaurant does not acknowledge a new order within 60s; add `busy_mode` toggle and POS webhook support.
- **Web & Mobile:**
  - Update Restaurant `Dashboard.tsx` / `dashboard.tsx` with `busy_mode` control and out-of-stock item substitution flow.
- **Exit Criteria:** Concurrent accept + cancel returns deterministic `409 CONFLICT` on the losing transition; 100% of transitions recorded in `order_status_history`.

#### 4.2 Feature: Multi-Channel Notification Engine
- **Goal:** Guarantee transactional alerts never get delayed behind marketing campaigns.
- **Backend & DB:**
  - Split `notificationQueue` into `notifications.transactional` (high-priority) and `notifications.marketing` (rate-limited, quiet-hours aware).
  - Add Redis deduplication `notif:{event_id}:{channel}` and delivery-receipt tracking with automatic Push → SMS/WhatsApp fallback on failure.
- **Web & Mobile:**
  - Support live ongoing Android notification / progress bar for active orders in `tastifyyApp/utils/pushNotifications.ts`.
- **Exit Criteria:** Transactional push/SMS delivered in < 3s even under 10x marketing blast load; zero duplicate notifications on Kafka retry.

---

### Phase 5 — Real-Time Tracking, Smart Dispatch & ETA

#### 5.1 Feature: High-Throughput Live GPS & Order Tracking
- **Goal:** Support 100 K+ rider GPS writes/s without touching PostgreSQL.
- **Backend & DB:**
  - Introduce **Kafka** (`rider.location` topic partitioned by `rider_id`) + lightweight MQTT/batched-HTTP ingestion endpoint (`POST /api/delivery/location/batch`).
  - Tracking Consumer writes `GEOADD riders:{zone}` + `HSET rider:{id}` in **Redis GEO**, fans out `rider_location_update` via **Redis Pub/Sub** to horizontally scaled **Socket.IO / WebSocket Gateway** nodes, and streams history to **Cassandra** (90-day TTL).
  - Add GPS outlier/spoofing filter (drop impossible speed jumps) and road-snapping/smoothing.
- **Web & Mobile:**
  - Update `tastifyyApp/app/(delivery)/home.tsx` to batch GPS pings adaptively (3–5s moving, 30s idle); add 5–10s HTTP polling fallback in `OrderDetails.tsx` / `order/[id].tsx` when WebSocket drops.
- **Exit Criteria:** End-to-end rider ping → customer screen latency < 2.5s; zero GPS writes to PostgreSQL.

#### 5.2 Feature: Zone-Sharded Smart Dispatch
- **Goal:** Minimise rider wait time and food cold time via global batch optimisation.
- **Backend & DB:**
  - Partition `assignment.service.ts` by `zone_id` (one dispatcher worker per zone).
  - Implement **Just-In-Time Dispatch** (`now + prep_time − travel_time`) and **5-second Batch Bipartite Matching** (Hungarian / min-cost flow) over `Redis GEOSEARCH` candidates using weighted cost (`travel_time`, `|arrival - ready_time|`, `idle_fairness`, `acceptance_rate`, `batching_bonus`).
  - Support **Order Stacking** (2 compatible orders within ETA threshold) and atomic `SET rider_lock:{id} order_id NX EX 30` offer locking.
- **Web & Mobile:**
  - Update Delivery Dashboard (`Dashboard.tsx` / `home.tsx`) to display stacked multi-stop pickup/dropoff routes.
- **Exit Criteria:** Zero double-assignments under concurrent dispatch; measurable reduction in rider wait time at restaurant.

#### 5.3 Feature: ML ETA Prediction
- **Goal:** Accurate promised and live ETAs using real-time kitchen and traffic signals.
- **Backend & DB:**
  - Stand up **Online Feature Store (Redis)** tracking restaurant queue depth, historical prep times, zone speed, and weather.
  - Deploy ETA prediction service (GBDT model) called during discovery (`Search`), checkout (`Promised ETA`), and tracking (`Live ETA`), logging predicted vs. actual to Data Lake.
- **Exit Criteria:** Live ETA updates dynamically on every state change and GPS ping; MAE tracked in observability dashboards.

---

### Phase 6 — Financial Ledger, Payouts, Onboarding & Admin

#### 6.1 Feature: Double-Entry Ledger & Automated Settlement
- **Goal:** Audit-grade financial accuracy for all money movements.
- **Backend & DB:**
  - Add `ledger_accounts` and `ledger_entries` (`txn_id`, `account_id`, `debit`, `credit`, `currency`, `order_id`, `created_at`) in `schema.prisma`.
  - Record balanced double-entry rows on every capture, commission, GST, discount split, refund, and payout.
  - Build daily/weekly **Batch Settlement Worker** computing `item_total + packaging − commission − restaurant_discount_share − TDS/TCS − penalties`, generating GST invoices, and executing idempotent Razorpay Route / RazorpayX payouts + 3-way reconciliation.
- **Web & Mobile:**
  - Upgrade Restaurant `Transactions.tsx` / `transactions.tsx` and Delivery `Earnings.tsx` / `earnings.tsx` to render ledger-backed statements and downloadable invoices.
- **Exit Criteria:** Sum of all `debit` equals sum of all `credit` across the ledger (`invariant = 0`); 3-way reconciliation mismatches < 0.01%.

#### 6.2 Feature: Automated Partner Onboarding & KYC
- **Goal:** Scale partner onboarding from manual review to automated verification.
- **Backend & DB:**
  - Move document uploads to **pre-signed direct-to-storage URLs**.
  - Integrate automated KYC verification APIs (FSSAI, PAN, GST, Driving Licence, RC, bank penny-drop) before flagging exceptions to Admin ops.
- **Exit Criteria:** Valid KYC applications auto-verified in < 60s; zero large binary uploads proxied through Express API.

#### 6.3 Feature: Admin Kill-Switches, Dynamic Config & RBAC
- **Goal:** Instant operational control during incidents and granular staff permissions.
- **Backend & DB:**
  - Back `AdminConfig` with Redis Pub/Sub for instant propagation of kill-switches (`ONLINE_PAYMENT_ENABLED`, `SURGE_ENABLED`, `SHED_RECOMMENDATIONS`).
  - Split `admin` role into granular RBAC permissions (`support_agent`, `finance_ops`, `catalog_ops`, `super_admin`) with immutable `AdminAuditLog` streaming to cold storage.
- **Web & Mobile:**
  - Update Admin Dashboard tabs to respect granular permissions and expose live kill-switches.
- **Exit Criteria:** Kill-switch toggle propagates to all API instances in < 1s without restart.

---

### Phase 7 — Trust, Support, Personalisation & Peak Scale

#### 7.1 Feature: Ratings, Reviews & Async Moderation
- **Goal:** High-volume tamper-resistant reviews with fair restaurant rankings.
- **Backend & DB:**
  - Migrate high-volume `ratings` reads/writes to **Cassandra** partitioned by `(restaurant_id, created_at DESC)` with S3 pre-signed photo uploads.
  - Add async moderation pipeline (profanity/image safety + fake-review burst detection) and streaming **Bayesian average** aggregator updating Elasticsearch.
- **Exit Criteria:** Unverified orders blocked from rating; spam reviews quarantined before publication.

#### 7.2 Feature: Customer Support Bot & Number Masking
- **Goal:** Instant self-serve resolution for common issues and full phone privacy.
- **Backend & DB:**
  - Build order-context support bot checking policy rules + fraud score for instant refund/coupon resolution; route complex cases to skill-based Agent CRM.
  - Integrate **virtual-number telephony masking** for customer ↔ rider ↔ restaurant calls.
- **Web & Mobile:**
  - Replace direct `tel:` phone exposure in `OrderDetails.tsx` / `home.tsx` with masked call bridge endpoint (`POST /api/calls/bridge`).
- **Exit Criteria:** > 50% of missing/late-item tickets auto-resolved within policy; zero personal phone numbers exposed in tracking UI.

#### 7.3 Feature: Dynamic Surge Pricing & Load Shedding
- **Goal:** Protect platform stability and marketplace balance during rain, festivals, and dinner peaks.
- **Backend & DB:**
  - Stream job computes `demand / supply` ratio per zone every 1–2m → updates `zone_state:{zone_id}` in Redis (adjusting delivery fee, radius, rider surge pay, and kitchen throttling).
  - Implement gateway-level **load shedding** (shedding recommendations, review photos, and analytics sampling before checkout/tracking).
- **Exit Criteria:** Surge updates reflect in Pricing & Search within 2m; checkout remains 200 OK under 5x synthetic spike.

#### 7.4 Feature: Real-Time Fraud & Abuse Detection
- **Goal:** Block coupon abuse, refund abuse, COD fraud, and GPS spoofing in < 50 ms.
- **Backend & DB:**
  - Build Fraud Scoring service evaluating device/IP/address/payment-instrument graphs on `/auth/otp`, `/cart/price`, `/orders`, and `/support`.
  - Auto-disable COD for high-risk orders and flag rider mock-GPS anomalies.
- **Exit Criteria:** Fraud check p99 < 50 ms on checkout path; multi-account coupon reuse blocked.

#### 7.5 Feature: FoodieBot AI & Personalised Recommendations
- **Goal:** High-converting personalised home feeds and conversational dish discovery.
- **Backend & DB:**
  - Capture `user.events` (impressions, clicks, orders) → Kafka → Data Lake → train two-tower embeddings + Learning-to-Rank model.
  - Upgrade `POST /api/ai/recommend` to combine vector retrieval, user affinity, and LLM intent parsing behind an A/B testing framework.
- **Exit Criteria:** Measurable CTR / conversion lift in A/B experiment over baseline heuristic.

#### 7.6 Feature: Multi-AZ / Multi-Region DR & Chaos Engineering
- **Goal:** 99.99% availability with zero data loss across zone/region failures.
- **Infrastructure:**
  - Shard `orders` PostgreSQL by `order_id` with `user_id` lookup index; deploy Multi-AZ synchronous replicas and Multi-Region DR.
  - Run automated **canary deployments** (1–5% traffic with auto-rollback on SLO breach) and quarterly **chaos game days** before peak events.
- **Exit Criteria:** Simulated AZ failure recovers with RPO ≈ 0 and RTO < 5 min.

---

## 5. Cross-Cutting Engineering Checklists

- **Idempotency:** `Idempotency-Key` on all mutating customer/partner APIs; unique constraints on `gateway_txn_id`, `(order_id, refund_type)`, and payout batch IDs; `processed_events` deduplication on Kafka consumers.
- **Observability & Alerting:** Track business SLOs in real time (orders/min per city, payment success %, restaurant acceptance %, rider assignment latency, ETA accuracy) alongside p50/p95/p99 infrastructure metrics.
- **Deployment Safety:** Backward-compatible DB migrations (`expand → migrate → contract`), canary rollouts (1–5% traffic with auto-rollback on SLO breach), and deployment freezes during peak events.
