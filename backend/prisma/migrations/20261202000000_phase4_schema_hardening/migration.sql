-- Phase 4 Database Hardening Migration
-- 1) Absorbs standalone add_variant_addon_columns.sql
-- 2) Makes admin_audit_logs.admin_id nullable so automated system actors log safely
-- 3) Adds missing FK relations, secondary query indexes, and SQL CHECK constraints

ALTER TABLE "menu_item_customizations" ADD COLUMN IF NOT EXISTS "variant_group" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "menu_item_customizations" ADD COLUMN IF NOT EXISTS "is_addon" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "menu_item_customization_options" ADD COLUMN IF NOT EXISTS "is_available" BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE "admin_audit_logs" ALTER COLUMN "admin_id" DROP NOT NULL;
ALTER TABLE "admin_audit_logs" DROP CONSTRAINT IF EXISTS "admin_audit_logs_admin_id_fkey";
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_id_fkey"
  FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'restaurants_approved_by_fkey') THEN
    ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_approved_by_fkey"
      FOREIGN KEY ("approved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'delivery_partners_user_id_fkey') THEN
    ALTER TABLE "delivery_partners" ADD CONSTRAINT "delivery_partners_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Secondary indexes for operational queries
CREATE INDEX IF NOT EXISTS "addresses_user_id_is_deleted_idx" ON "addresses"("user_id", "is_deleted");
CREATE INDEX IF NOT EXISTS "restaurants_status_approval_status_account_status_visibilit_idx"
  ON "restaurants"("status", "approval_status", "account_status", "visibility_status", "is_open");
CREATE INDEX IF NOT EXISTS "restaurants_pincode_idx" ON "restaurants"("pincode");
CREATE INDEX IF NOT EXISTS "restaurants_city_idx" ON "restaurants"("city");
CREATE INDEX IF NOT EXISTS "menu_categories_restaurant_id_display_order_idx" ON "menu_categories"("restaurant_id", "display_order");
CREATE INDEX IF NOT EXISTS "menu_items_restaurant_id_is_deleted_is_available_idx" ON "menu_items"("restaurant_id", "is_deleted", "is_available");
CREATE INDEX IF NOT EXISTS "menu_items_category_id_idx" ON "menu_items"("category_id");
CREATE INDEX IF NOT EXISTS "orders_customer_id_created_at_idx" ON "orders"("customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "orders_restaurant_id_status_idx" ON "orders"("restaurant_id", "status");
CREATE INDEX IF NOT EXISTS "orders_delivery_partner_id_status_idx" ON "orders"("delivery_partner_id", "status");
CREATE INDEX IF NOT EXISTS "orders_status_created_at_idx" ON "orders"("status", "created_at");
CREATE INDEX IF NOT EXISTS "orders_razorpay_order_id_idx" ON "orders"("razorpay_order_id");
CREATE INDEX IF NOT EXISTS "orders_razorpay_payment_id_idx" ON "orders"("razorpay_payment_id");
CREATE INDEX IF NOT EXISTS "orders_refund_status_idx" ON "orders"("refund_status");
CREATE INDEX IF NOT EXISTS "order_items_order_id_idx" ON "order_items"("order_id");
CREATE INDEX IF NOT EXISTS "order_items_menu_item_id_idx" ON "order_items"("menu_item_id");
CREATE INDEX IF NOT EXISTS "ratings_restaurant_id_created_at_idx" ON "ratings"("restaurant_id", "created_at");
CREATE INDEX IF NOT EXISTS "ratings_delivery_partner_id_idx" ON "ratings"("delivery_partner_id");
CREATE INDEX IF NOT EXISTS "notifications_recipient_id_is_read_created_at_idx" ON "notifications"("recipient_id", "is_read", "created_at");
CREATE INDEX IF NOT EXISTS "support_tickets_customer_id_created_at_idx" ON "support_tickets"("customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "support_tickets_status_created_at_idx" ON "support_tickets"("status", "created_at");
CREATE INDEX IF NOT EXISTS "admin_audit_logs_admin_id_created_at_idx" ON "admin_audit_logs"("admin_id", "created_at");
CREATE INDEX IF NOT EXISTS "admin_audit_logs_action_created_at_idx" ON "admin_audit_logs"("action", "created_at");
CREATE INDEX IF NOT EXISTS "admin_audit_logs_target_type_target_id_idx" ON "admin_audit_logs"("target_type", "target_id");
CREATE INDEX IF NOT EXISTS "delivery_assignments_partner_id_status_updated_at_idx" ON "delivery_assignments"("partner_id", "status", "updated_at");
CREATE INDEX IF NOT EXISTS "delivery_assignments_payout_status_idx" ON "delivery_assignments"("payout_status");

-- SQL CHECK constraints
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ratings_food_rating_check') THEN ALTER TABLE "ratings" ADD CONSTRAINT "ratings_food_rating_check" CHECK ("food_rating" BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ratings_restaurant_rating_check') THEN ALTER TABLE "ratings" ADD CONSTRAINT "ratings_restaurant_rating_check" CHECK ("restaurant_rating" BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ratings_delivery_rating_check') THEN ALTER TABLE "ratings" ADD CONSTRAINT "ratings_delivery_rating_check" CHECK ("delivery_rating" IS NULL OR "delivery_rating" BETWEEN 1 AND 5); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_quantity_check') THEN ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_price_snapshot_check') THEN ALTER TABLE "order_items" ADD CONSTRAINT "order_items_price_snapshot_check" CHECK ("price_snapshot" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'order_items_subtotal_check') THEN ALTER TABLE "order_items" ADD CONSTRAINT "order_items_subtotal_check" CHECK ("subtotal" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_items_price_check') THEN ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_price_check" CHECK ("price" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'menu_items_stock_quantity_check') THEN ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_stock_quantity_check" CHECK ("stock_quantity" IS NULL OR "stock_quantity" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_item_subtotal_check') THEN ALTER TABLE "orders" ADD CONSTRAINT "orders_item_subtotal_check" CHECK ("item_subtotal" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_total_amount_check') THEN ALTER TABLE "orders" ADD CONSTRAINT "orders_total_amount_check" CHECK ("total_amount" >= 0); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'delivery_assignments_status_check') THEN ALTER TABLE "delivery_assignments" ADD CONSTRAINT "delivery_assignments_status_check" CHECK ("status" IN ('accepted', 'picked_up', 'delivered', 'rejected', 'cancelled')); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'whatsapp_notification_logs_status_check') THEN ALTER TABLE "whatsapp_notification_logs" ADD CONSTRAINT "whatsapp_notification_logs_status_check" CHECK ("status" IN ('pending', 'sending', 'sent', 'failed')); END IF; END $$;
