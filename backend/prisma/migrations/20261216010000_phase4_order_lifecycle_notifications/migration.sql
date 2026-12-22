-- Phase 4: Optimistic-Locked Order Lifecycle, Kitchen Busy Mode, POS Webhooks & Notification Preferences
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "busy_mode" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "pos_webhook_url" TEXT;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "order_status_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "order_id" UUID NOT NULL,
  "from_status" "OrderStatus",
  "to_status" "OrderStatus" NOT NULL,
  "actor_id" UUID,
  "actor_role" VARCHAR(32) NOT NULL,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_status_history_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "order_status_history_order_id_created_at_idx"
  ON "order_status_history"("order_id", "created_at");

CREATE TABLE IF NOT EXISTS "user_notification_preferences" (
  "user_id" UUID NOT NULL,
  "push_enabled" BOOLEAN NOT NULL DEFAULT true,
  "sms_enabled" BOOLEAN NOT NULL DEFAULT true,
  "marketing_enabled" BOOLEAN NOT NULL DEFAULT true,
  "quiet_hours_start" VARCHAR(5),
  "quiet_hours_end" VARCHAR(5),
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "user_notification_preferences_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
