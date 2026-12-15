# Phase 1 — Foundation: Auth Hardening, Transactional Outbox & Observability

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Production PostgreSQL (`DATABASE_URL`), Managed Redis (`REDIS_URL`), `JWT_SECRET`, `PII_ENCRYPTION_KEY`  
> **Target SLOs:** Zero lost domain events; zero raw OTPs in Redis; 100% request & order traceability (`trace_id`, `order_id`).

---

## 1. Feature 1.1 — Authentication, Sessions & Security Hardening

### 1.1.1 Current State vs. Target
- **Current (`backend/src/controllers/auth.controller.ts`, `backend/src/utils/jwt.ts`):** Issues a single long-lived HS256 JWT; OTPs stored in Redis/in-memory fallback; `POST /auth/logout` blacklists token in Redis; `piiCrypto.ts` encrypts select fields.
- **Target:** Short-lived **15-minute Access JWT** + **30-day rotating Refresh Token** stored hashed in PostgreSQL per `device_id`; hashed OTPs with 5-attempt lockout; multi-dimensional rate limiting `(phone, IP, device_id)`; KMS-backed PII encryption.

### 1.1.2 Database & Redis Schema
**Prisma (`backend/prisma/schema.prisma`):**
```prisma
model RefreshToken {
  id           String    @id @default(uuid()) @db.Uuid
  user_id      String    @db.Uuid
  token_hash   String    @unique @db.VarChar(128)
  device_id    String    @db.VarChar(128)
  user_agent   String?   @db.VarChar(255)
  expires_at   DateTime  @db.Timestamptz
  revoked_at   DateTime? @db.Timestamptz
  replaced_by  String?   @db.Uuid
  created_at   DateTime  @default(now()) @db.Timestamptz

  user User @relation(fields: [user_id], references: [id], onDelete: Cascade)

  @@index([user_id, revoked_at])
  @@index([device_id])
  @@map("refresh_tokens")
}
```
**Redis Keys:**
- `otp:hash:{phone}` → SHA-256(`otp + OTP_PEPPER`), TTL `300s`
- `otp:attempts:{phone}` → integer counter, TTL `300s` (lockout at `>= 5` for `900s` via `otp:lock:{phone}`)
- `ratelimit:otp:phone:{phone}`, `ratelimit:otp:ip:{ip}`, `ratelimit:otp:device:{deviceId}`
- `jwt:blacklist:{jti}` → `"1"`, TTL = remaining access token lifetime

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Token Issuance (`utils/jwt.ts`, `controllers/auth.controller.ts`):**
   - `signAccessToken(user)` → `{ jti, sub, role, exp: 15m }`.
   - `issueTokenPair(user, deviceId, userAgent)` → generates `access_token` + opaque random 64-byte `refresh_token`, stores `SHA256(refresh_token)` in `refresh_tokens`.
2. **Refresh Rotation (`POST /api/auth/refresh`):**
   - Accepts `{ refresh_token, device_id }`.
   - Looks up `token_hash` in `refresh_tokens`.
   - **Reuse Detection:** If `revoked_at !== null`, revoke **all** active refresh tokens for `user_id` (compromise mitigation) and return `401 TOKEN_REUSE_DETECTED`.
   - Otherwise, in a DB transaction, mark current token `revoked_at = now()`, create replacement `RefreshToken`, and return new `{ access_token, refresh_token }`.
3. **Logout (`POST /api/auth/logout`):**
   - Blacklists current access token `jti` in Redis and revokes the matching `refresh_token` (or all tokens if `all_devices: true`).
4. **OTP Hardening (`POST /api/auth/otp/send` & `/verify`):**
   - Enforce `otp:lock:{phone}` check before BlackSMS dispatch.
   - Store hashed OTP; on verify, increment `otp:attempts:{phone}` atomically and lock out after 5 failures.
   - Emit `user.login` / `user.otp_failed` to outbox for Fraud Service visibility.

### 1.1.4 Web & Mobile Implementation
- **Web (`website/src/api/axios.ts`, `website/src/store/authStore.ts`):**
  - Store `refresh_token` alongside `token` (or `httpOnly` cookie if same-site/proxy configured) and generate/persist a stable `device_id` in `localStorage`.
  - Add single-flight refresh interceptor: on `401` (non-auth routes), queue concurrent failed requests behind one `POST /api/auth/refresh` promise, update token, and retry original requests.
- **Mobile (`tastifyyApp/api/axios.ts`, `tastifyyApp/store/authStore.ts`):**
  - Persist `refresh_token` and `device_id` in `AsyncStorage` (or `expo-secure-store` for native builds) and wire the same single-flight 401 refresh interceptor.

### 1.1.5 Verification & Exit Criteria
- [ ] Unit tests for refresh token rotation, reuse detection, and 5-attempt OTP lockout.
- [ ] Integration test: 10 concurrent API calls hitting `401` trigger only **1** `/auth/refresh` call.
- [ ] Redis `KEYS otp:*` contains only SHA-256 hashes, never plaintext 4/6-digit OTPs.

---

## 2. Feature 1.2 — Transactional Outbox & Production Observability

### 2.1.1 Current State vs. Target
- **Current:** Services emit Socket.IO events and enqueue BullMQ/MemoryQueue jobs directly after Prisma writes (risking lost events if process crashes between DB commit and queue/socket emit). `logger.ts` logs to stdout.
- **Target:** ACID **Transactional Outbox** (`outbox_events`) + **Idempotent Consumer Ledger** (`processed_events`) + structured JSON logging (`trace_id`, `order_id`) + Prometheus `/metrics`.

### 2.1.2 Database Schema (`backend/prisma/schema.prisma`)
```prisma
enum OutboxStatus {
  pending
  published
  failed
}

model OutboxEvent {
  id             String       @id @default(uuid()) @db.Uuid
  aggregate_type String       @db.VarChar(64)
  aggregate_id   String       @db.Uuid
  topic          String       @db.VarChar(128)
  payload        Json
  status         OutboxStatus @default(pending)
  attempts       Int          @default(0)
  next_retry_at  DateTime?    @db.Timestamptz
  published_at   DateTime?    @db.Timestamptz
  created_at     DateTime     @default(now()) @db.Timestamptz

  @@index([status, created_at])
  @@index([aggregate_type, aggregate_id])
  @@map("outbox_events")
}

model ProcessedEvent {
  event_id       String   @db.Uuid
  consumer_group String   @db.VarChar(100)
  processed_at   DateTime @default(now()) @db.Timestamptz

  @@id([event_id, consumer_group])
  @@map("processed_events")
}
```

### 2.1.3 Backend Implementation (`backend/src/`)
1. **Outbox Helper (`utils/outbox.ts`):**
   - `enqueueOutboxEvent(tx, { aggregateType, aggregateId, topic, payload })` called inside `prisma.$transaction(...)` for all order, payment, restaurant, and menu mutations.
2. **Outbox Relay Worker (`jobs/outboxRelay.ts`):**
   - Polls `outbox_events WHERE status = 'pending'` in batches of 50 (`FOR UPDATE SKIP LOCKED`), publishes to BullMQ (Phase 1–4) / Kafka (Phase 5+), and marks `status = 'published'`.
3. **Structured Logger & Tracing (`utils/logger.ts`):**
   - Attach `trace_id` (from `x-request-id` header or `crypto.randomUUID()`) via `AsyncLocalStorage` so every controller, service, and Prisma error log automatically includes `{ timestamp, level, trace_id, user_id, order_id, duration_ms }`.
4. **Prometheus Metrics (`routes/metrics.routes.ts`):**
   - Expose `GET /metrics` (protected by internal bearer/IP allowlist) using `prom-client`: HTTP request duration histogram (`route`, `status_code`), active Socket.IO connections, BullMQ queue depth, and DB query latency.

### 2.1.4 Verification & Exit Criteria
- [ ] Simulated crash between `prisma.order.create` and queue dispatch still delivers the event via `outboxRelay.ts`.
- [ ] Duplicate event delivery to a consumer is a no-op via `processed_events`.
- [ ] `/metrics` returns valid Prometheus exposition format.
