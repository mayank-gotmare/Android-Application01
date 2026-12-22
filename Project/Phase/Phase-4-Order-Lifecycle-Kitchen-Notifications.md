# Phase 4 — Order Lifecycle, Kitchen Display & Notifications

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phase 1 (`outbox_events`, `processed_events`), Phase 3 (Checkout & Quotes)  
> **Target SLOs:** Zero illegal or racing order state transitions; transactional push/SMS delivered in `< 3s`.

---

## 1. Feature 4.1 — Optimistic-Locked Order State Machine & Kitchen Display

### 1.1.1 Current State vs. Target
- **Current:** `order.routes.ts` updates `Order.status` without optimistic `version` locking; no append-only status history table; 10m timeout handled only by 60s `sweeper.ts`; restaurant alerts rely on Socket.IO + FCM.
- **Target:** Centralised optimistic-locked state machine (`version`), append-only `order_status_history`, partitioned delay queues for 3–5m auto-reject, **IVR voice call fallback**, kitchen `busy_mode`, and POS webhook APIs.

### 1.1.2 Database Schema (`backend/prisma/schema.prisma`)
Add `version Int @default(1)` to `Order` and `busy_mode Boolean @default(false)` + `pos_webhook_url String?` to `Restaurant`.
```prisma
model OrderStatusHistory {
  id          String      @id @default(uuid()) @db.Uuid
  order_id    String      @db.Uuid
  from_status OrderStatus?
  to_status   OrderStatus
  actor_id    String?     @db.Uuid
  actor_role  String      @db.VarChar(32)
  reason      String?
  created_at  DateTime    @default(now()) @db.Timestamptz

  order Order @relation(fields: [order_id], references: [id], onDelete: Cascade)

  @@index([order_id, created_at])
  @@map("order_status_history")
}
```

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Central State Machine (`services/orderStateMachine.service.ts`):**
   - `ALLOWED_TRANSITIONS` map with actor role guards (`customer`, `restaurant_partner`, `delivery_partner`, `admin`, `system`).
   - Executes inside `prisma.$transaction`:
     - `UPDATE orders SET status = toStatus, version = version + 1 WHERE id = orderId AND version = currentVersion`.
     - If `count === 0`, throws `409 CONCURRENT_MODIFICATION`.
     - Inserts `OrderStatusHistory` row + `OutboxEvent` (`order.status_changed`).
2. **Delay Queue Timers (`jobs/delayQueue.ts`):**
   - Uses BullMQ delayed jobs (backed by Redis ZSET) + `sweeper.ts` safety net:
     - `T + 60s` (if still unacknowledged `restaurant_confirmed` / `pending`): trigger **IVR automated voice call** to restaurant primary & backup phone.
     - `T + 5m` (configurable `ORDER_ACCEPT_TIMEOUT_MINS`): auto-reject/cancel + restore stock + auto-refund.
3. **Kitchen Busy Mode & POS Webhooks:**
   - `PATCH /api/profile/busy-mode` (`{ busy_mode, prep_time_override_mins }`) → updates Redis `rest:live:{id}` immediately for Search & ETA.
   - `POST /api/orders/:id/items/:itemId/out-of-stock` → notifies customer for substitution or partial refund.
   - Outbox consumer dispatches signed HMAC webhooks to `restaurant.pos_webhook_url` if configured.

### 1.1.4 Web & Mobile Implementation
- Update Restaurant `Dashboard.tsx` (`website/`) and `dashboard.tsx` (`tastifyyApp/`) with a 1-tap `Busy Mode (+15m)` toggle and partial out-of-stock modal.

### 1.1.5 Verification & Exit Criteria
- [ ] Concurrent `accept` and `cancel` requests result in one `200 OK` and one `409 CONFLICT` — never a corrupted state.
- [ ] Unacknowledged order triggers IVR fallback at 60s and auto-cancels + refunds at timeout.

---

## 2. Feature 4.2 — Multi-Channel Notification Engine

### 2.1.1 Current State vs. Target
- **Current:** Single `notificationQueue` handles all notifications; `notification.service.ts` calls Firebase FCM; `sms.service.ts` calls BlackSMS; `whatsapp.service.ts` sends backup alerts.
- **Target:** Separate priority queues (**Transactional** vs **Marketing**), per-user preferences & quiet hours, Redis deduplication, and automated Push → SMS/WhatsApp fallback.

### 2.1.2 Database & Redis Schema
- **Prisma:** Add `UserNotificationPreference` (`user_id`, `push_enabled`, `sms_enabled`, `marketing_enabled`, `quiet_hours_start`, `quiet_hours_end`).
- **Redis Keys:**
  - `notif:dedupe:{event_id}:{channel}` → `"1"`, TTL `86400s`.

### 2.1.3 Backend Implementation (`backend/src/`)
1. **Priority Queues (`jobs/queues.ts`):**
   - `notif-transactional` (concurrency 20, zero throttling): `order.*`, `payment.*`, `delivery.otp`, `refund.*`.
   - `notif-marketing` (rate-limited, respects `marketing_enabled` & quiet hours): promo blasts, abandoned cart nudges.
2. **Notification Router (`services/notification.service.ts`):**
   - Checks `notif:dedupe:{event_id}:{channel}` before dispatch.
   - For critical alerts (new order to restaurant, delivery OTP, rider assigned), if FCM returns `Unregistered` / delivery error, automatically falls back to SMS (`sms.service.ts`) or WhatsApp (`whatsapp.service.ts`).
3. **Mobile Ongoing Tracking (`tastifyyApp/utils/pushNotifications.ts`):**
   - Render sticky ongoing Android notification with order stage progress bar while an order is active.

### 2.1.4 Verification & Exit Criteria
- [ ] 10,000 queued marketing notifications do not delay a transactional `order.placed` push beyond `< 3s`.
- [ ] Replaying the same `outbox_event` does not send duplicate SMS/Push.
