# Phase 5 — Real-Time Tracking, Smart Dispatch & ETA

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phase 1 (`outbox_events`, Redis), Phase 2 (PostGIS Zones), Phase 4 (Order State Machine)  
> **Target SLOs:** Location ingestion `100 K+ writes/s` off PostgreSQL; customer tracking fan-out `< 2.5s`; zero double-assigned riders.

---

## 1. Feature 5.1 — High-Throughput Live GPS & Order Tracking

### 1.1.1 Current State vs. Target
- **Current:** Delivery app emits `update_location` over Socket.IO and calls `POST /api/delivery/location` (which writes `current_latitude` / `current_longitude` directly to PostgreSQL `delivery_partners`).
- **Target:** Decoupled **Location Pipeline**: MQTT / batched HTTP ingestion → **Kafka** (`rider.location` partitioned by `rider_id`) → **Redis GEO** (`GEOADD riders:{zone}`) + **Redis Pub/Sub** → horizontally scaled **WebSocket Gateway** + **Cassandra** (90-day TTL history). Zero GPS writes to PostgreSQL.

### 1.1.2 Storage & Redis Schema
- **Redis GEO & Hashes:**
  - `GEOADD riders:{zone_id} lng lat rider_id` (updated every 3–5s; stale riders > 60s pruned by sweeper).
  - `HSET rider:loc:{rider_id} lat {lat} lng {lng} speed {speed} bearing {bearing} ts {ts}` (TTL `120s`).
  - `HSET rider:active_order:{rider_id} order_id {order_id}` (set on pickup/assign, cleared on delivery).
- **Cassandra (`rider_location_history`):**
  - Partition key: `(rider_id, date_bucket)`, Clustering key: `ts DESC`, TTL: `7776000s` (90 days).

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Location Ingestion (`routes/delivery.routes.ts` / MQTT Broker):**
   - `POST /api/delivery/location/batch` accepts `{ pings: [{ lat, lng, speed, bearing, accuracy, ts }] }`.
   - Publishes pings directly to Kafka topic `rider.location` (partition key = `rider_id`).
2. **Tracking Consumer (`services/trackingConsumer.ts`):**
   - **GPS Hygiene:** Reject points with `accuracy > 100m` or impossible velocity (`> 120 km/h` between consecutive pings) to prevent GPS spoofing/glitches.
   - Updates `GEOADD riders:{zone_id}` and `rider:loc:{rider_id}` in Redis.
   - Looks up `rider:active_order:{rider_id}`; if active, publishes `{ order_id, lat, lng, bearing, live_eta_mins }` to Redis Pub/Sub channel `ws:order:{order_id}`.
   - Writes ping asynchronously to Cassandra in batches.
3. **Scaled WebSocket Gateway (`socket.ts`):**
   - Attach `@socket.io/redis-adapter` so multiple WebSocket nodes share rooms seamlessly.
   - Add `GET /api/orders/:id/location` polling endpoint reading `rider:loc:{rider_id}` from Redis for WebSocket-drop fallback.

### 1.1.4 Web & Mobile Implementation
- **Delivery (`tastifyyApp/app/(delivery)/home.tsx`):** Batch GPS pings every 3–5s while moving (`out_for_delivery`) and 30s when idle to conserve battery/data.
- **Customer (`website/src/pages/customer/OrderDetails.tsx`, `tastifyyApp/app/(customer)/order/[id].tsx`):** Subscribe to `rider_location_update` and fall back to `GET /api/orders/:id/location` every 8s if socket disconnects.

### 1.1.5 Verification & Exit Criteria
- [ ] Load test 10,000+ concurrent rider pings/s with zero PostgreSQL writes in `pg_stat_statements`.
- [ ] Impossible GPS jump (`> 120 km/h`) is filtered out before reaching customer map.

---

## 2. Feature 5.2 — Zone-Sharded Smart Dispatch

### 2.1.1 Current State vs. Target
- **Current:** `assignment.service.ts` queries PostgreSQL for all online riders and assigns the single nearest rider greedily; plus manual pull-claim pool.
- **Target:** Zone-sharded dispatchers using `Redis GEOSEARCH`, **Just-In-Time (JIT) dispatch**, **5-second batch bipartite matching** (Hungarian / min-cost flow), **order stacking**, and atomic `rider_lock`.

### 2.1.2 Redis Keys
- `rider:lock:{rider_id}` → `order_id`, `SET ... NX EX 30` (30s offer exclusivity lock).
- `dispatch:queue:{zone_id}` → Sorted Set of unassigned `order_id`s scored by `target_dispatch_ts`.

### 2.1.3 Backend Implementation (`backend/src/services/dispatch/`)
1. **JIT Scheduling:**
   - On `order.accepted` (with `prep_time_mins`), compute `target_dispatch_ts = now + prep_time_mins - avg_pickup_travel_mins` and add to `dispatch:queue:{zone_id}`.
2. **Zone-Sharded Batch Matcher (`batchDispatcher.ts`):**
   - Runs every 5s per `zone_id` (partitioned across workers so zones never contend).
   - Fetches due orders + candidate riders via `GEOSEARCH riders:{zone_id} FROMLONLAT ... BYRADIUS 5 km`.
   - Scores each `(order, rider)` pair:
     ```
     cost = w1 * travel_time_to_rest
          + w2 * abs(rider_arrival - food_ready_time)
          - w3 * rider_idle_minutes
          + w4 * (1 - rider_acceptance_rate)
          - w5 * batching_bonus
     ```
   - Solves min-cost bipartite assignment; acquires `SET rider:lock:{id} order_id NX EX 30` and emits `delivery:assigned` offer.
3. **Order Stacking:**
   - Allow matching an order to a rider already carrying 1 order from the same/nearby restaurant (`< 500m`) if dropoffs are in the same direction and combined ETA penalty `< 8 mins`.
4. **Escalation Fallback:**
   - If rejected/timed out after 30s, release lock, widen radius (`5 km → 8 km`), increment rider surge bonus, and re-queue.

### 2.1.4 Web & Mobile Implementation
- Update Delivery Dashboard (`website/src/pages/delivery/Dashboard.tsx`, `tastifyyApp/app/(delivery)/home.tsx`) to support multi-stop stacked delivery tasks (`Pickup A → Pickup B → Drop A → Drop B`).

### 2.1.5 Verification & Exit Criteria
- [ ] Concurrent dispatch workers never offer two simultaneous orders to the same rider (`rider:lock` verified).
- [ ] Stacked orders respect max ETA penalty threshold.

---

## 3. Feature 5.3 — ML ETA Prediction

### 3.1.1 Current State vs. Target
- **Current:** Static `avg_preparation_time_mins` + Haversine straight-line distance.
- **Target:** Online Redis Feature Store + ML ETA Model Server computing decomposed ETA (`confirm + prep + rider_to_rest + wait + rest_to_cust + last_mile`).

### 3.1.2 Implementation Details
1. **Online Feature Store (Redis):**
   - `features:rest:{restaurant_id}` → `{ rolling_prep_p50, active_order_count, acceptance_rate }`.
   - `features:zone:{zone_id}` → `{ avg_speed_kmph, traffic_factor, weather_code }`.
2. **ETA Service (`services/eta.service.ts`):**
   - `predictBatchEta(restaurantIds, userLat, userLng)` for Discovery/Search cards.
   - `predictOrderEta(orderId)` for Checkout (`promised_eta` locked) and Live Tracking (`live_eta` recomputed on every state change and GPS ping).
3. **Feedback Loop:** Log `(order_id, promised_eta, actual_delivered_at)` to Data Lake for model retraining.

### 3.1.3 Verification & Exit Criteria
- [ ] Batch ETA for 20 search results completes in `< 20 ms`.
- [ ] Live ETA updates dynamically as rider approaches customer.
