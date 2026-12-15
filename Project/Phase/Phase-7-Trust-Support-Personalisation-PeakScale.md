# Phase 7 — Trust, Support, Personalisation & Peak Scale

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phases 1–6 operational (Kafka, Elasticsearch, Redis Cluster, Cassandra, Ledger)  
> **Target SLOs:** Fraud check `p99 < 50 ms`; 99.99% availability under 5–10x peak spikes; RPO `≈ 0`, RTO `< 5 min`.

---

## 1. Feature 7.1 — Ratings, Reviews & Async Moderation

### 1.1.1 Current State vs. Target
- **Current:** Reviews stored in PostgreSQL `ratings` table; restaurant rating averages computed on read.
- **Target:** High-volume reviews in **Cassandra** partitioned by `(restaurant_id, created_at DESC)`, direct S3 pre-signed photo uploads, async spam/profanity/fake-review moderation, and streaming **Bayesian average** rating aggregation.

### 1.1.2 Implementation Details
- **Moderation Pipeline:** New reviews enter `PENDING_MODERATION` → Kafka `review.submitted` → profanity/image-safety check + burst/device-cluster fraud check → `PUBLISHED` → `review.published`.
- **Bayesian Rating Aggregator:** Consumes `review.published`, updates `(rating_sum, rating_count)` atomically, computes `bayesian_avg = (C * m + rating_sum) / (C + rating_count)`, and triggers Search Indexer update.

### 1.1.3 Exit Criteria
- [ ] Only verified `delivered` orders can submit a rating; spam reviews quarantined before public display.

---

## 2. Feature 7.2 — Customer Support Bot & Number Masking

### 2.1.1 Current State vs. Target
- **Current:** `SupportTicket` CRUD; `OrderDetails.tsx` and `home.tsx` expose raw `tel:` links between customer and rider.
- **Target:** Order-context **Support Bot** for instant policy-driven resolution + **virtual-number telephony masking** for all calls.

### 2.1.2 Implementation Details
- **Auto-Resolution Engine (`services/supportBot.service.ts`):** Evaluates ticket category (`missing_item`, `wrong_item`, `late_delivery`), order value, and user trust/fraud score to auto-issue instant wallet refund/coupon or escalate to Agent CRM.
- **Number Masking (`POST /api/calls/bridge`):** Integrates cloud telephony (Exotel/Twilio) to bridge customer ↔ rider ↔ restaurant via temporary virtual numbers without exposing personal phone numbers.
- **Web & Mobile:** Replace raw `tel:` links in `OrderDetails.tsx`, `order/[id].tsx`, and `delivery/home.tsx` with `POST /api/calls/bridge`.

### 2.1.3 Exit Criteria
- [ ] `> 50%` of eligible missing/late-item tickets auto-resolved within policy limits.
- [ ] Zero personal phone numbers returned in tracking API payloads.

---

## 3. Feature 7.3 — Dynamic Surge Pricing & Load Shedding

### 3.1.1 Implementation Details
- **Streaming Surge Calculator:** Kafka Streams / Flink job computes `demand / supply` ratio, average assignment latency, and weather per `zone_id` every 60–120s → writes `zone_state:{zone_id}` (`surge_fee`, `radius_km`, `rider_bonus`, `kitchen_throttle`) to Redis.
- **Priority Load Shedding:** Gateway & API middleware checks system load + kill-switches, shedding non-critical paths (FoodieBot, review photos, analytics sampling) first while preserving `auth → cart → checkout → payment → tracking`.

### 3.1.2 Exit Criteria
- [ ] 5x synthetic checkout spike degrades recommendations gracefully while maintaining `200 OK` on `/api/orders`.

---

## 4. Feature 7.4 — Real-Time Fraud & Abuse Detection

### 4.1.1 Implementation Details
- **Real-Time Scoring (`services/fraud.service.ts`, `< 50 ms` budget):**
  - Evaluates device fingerprint, IP/address/payment-instrument graph links, velocity counters, and historical refund rate on `/auth/otp`, `/cart/price`, `/orders`, and `/support`.
  - **Controls:** Auto-disable COD for high-risk checkouts; block multi-account first-order coupon reuse; flag rider mock-GPS / impossible-distance anomalies.

### 4.1.2 Exit Criteria
- [ ] Fraud check `p99 < 50 ms` on checkout; multi-account coupon reuse blocked across devices.

---

## 5. Feature 7.5 — FoodieBot AI & Personalised Recommendations

### 5.1.1 Implementation Details
- **Event Pipeline:** Clients emit impression/click/order events (`POST /api/events/track`) → Kafka `user.events` → S3 Data Lake.
- **Two-Stage Personalisation:**
  1. Candidate generation (geohash trending + collaborative filtering + two-tower embeddings in Vector DB).
  2. Learning-to-Rank model (CTR × conversion, ETA, price fit, dietary affinity) + LLM conversational wrapper in `POST /api/ai/recommend`.
- **Experimentation:** Feature-flagged A/B testing framework tracking conversion lift per variant.

### 5.1.2 Exit Criteria
- [ ] A/B test telemetry tracks CTR and order conversion per ranking variant.

---

## 6. Feature 7.6 — Multi-AZ / Multi-Region DR & Chaos Engineering

### 6.1.1 Implementation Details
- **Database Sharding & DR:** Shard `orders` PostgreSQL by `order_id` (with `user_id` & `restaurant_id` lookup indexes), archive orders `> 90 days` to cold storage/warehouse, deploy Multi-AZ synchronous replicas (`RPO ≈ 0`) and Multi-Region passive standby (`RTO < 5 min`).
- **Progressive Delivery & Chaos:** ArgoCD/GitHub Actions **Canary Rollouts** (1% → 5% → 25% → 100% with automatic rollback on SLO breach) + quarterly **chaos game days** (DB failover, Redis node kill, payment gateway timeout).

### 6.1.2 Exit Criteria
- [ ] Simulated AZ outage passes automated failover drill with zero lost orders (`RPO ≈ 0`, `RTO < 5 min`).
