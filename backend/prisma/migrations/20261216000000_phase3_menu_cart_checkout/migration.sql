-- Phase 3: Versioned Menus, Async Bulk Import & Checkout Quote Metadata
ALTER TABLE "restaurants"
  ADD COLUMN IF NOT EXISTS "menu_version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "quote_id" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "payment_gateway" VARCHAR(32);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'BulkImportStatus') THEN
    CREATE TYPE "BulkImportStatus" AS ENUM ('pending', 'processing', 'completed', 'failed');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "bulk_import_jobs" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "restaurant_id" UUID NOT NULL,
  "status" "BulkImportStatus" NOT NULL DEFAULT 'pending',
  "total_rows" INTEGER NOT NULL DEFAULT 0,
  "created_count" INTEGER NOT NULL DEFAULT 0,
  "failed_count" INTEGER NOT NULL DEFAULT 0,
  "errors" JSONB,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "completed_at" TIMESTAMPTZ,
  CONSTRAINT "bulk_import_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bulk_import_jobs_restaurant_id_fkey"
    FOREIGN KEY ("restaurant_id") REFERENCES "restaurants"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "bulk_import_jobs_restaurant_id_created_at_idx"
  ON "bulk_import_jobs"("restaurant_id", "created_at");
