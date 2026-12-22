-- Phase 2 Geo Zones, Geohash Indexing & Denormalised Restaurant Ratings Migration

CREATE TABLE IF NOT EXISTS "delivery_zones" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "city" VARCHAR(100) NOT NULL,
  "state" VARCHAR(100) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "polygon_geojson" JSONB NOT NULL,
  "center_lat" DECIMAL(10,8) NOT NULL,
  "center_lng" DECIMAL(11,8) NOT NULL,
  "geohash" VARCHAR(12) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT TRUE,
  "base_delivery_fee" DECIMAL(10,2) NOT NULL DEFAULT 20.00,
  "max_radius_km" DECIMAL(5,2) NOT NULL DEFAULT 8.00,
  "surge_multiplier" DECIMAL(4,2) NOT NULL DEFAULT 1.00,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "delivery_zones_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "delivery_zones_city_is_active_idx" ON "delivery_zones"("city", "is_active");
CREATE INDEX IF NOT EXISTS "delivery_zones_geohash_idx" ON "delivery_zones"("geohash");

ALTER TABLE "addresses" ADD COLUMN IF NOT EXISTS "geohash" VARCHAR(12);
ALTER TABLE "addresses" ADD COLUMN IF NOT EXISTS "zone_id" UUID;
CREATE INDEX IF NOT EXISTS "addresses_geohash_idx" ON "addresses"("geohash");
CREATE INDEX IF NOT EXISTS "addresses_zone_id_idx" ON "addresses"("zone_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'addresses_zone_id_fkey') THEN
    ALTER TABLE "addresses" ADD CONSTRAINT "addresses_zone_id_fkey"
      FOREIGN KEY ("zone_id") REFERENCES "delivery_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "geohash" VARCHAR(12);
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "zone_id" UUID;
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "avg_rating" DECIMAL(3,2) NOT NULL DEFAULT 0;
ALTER TABLE "restaurants" ADD COLUMN IF NOT EXISTS "rating_count" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "restaurants_geohash_idx" ON "restaurants"("geohash");
CREATE INDEX IF NOT EXISTS "restaurants_zone_id_idx" ON "restaurants"("zone_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'restaurants_zone_id_fkey') THEN
    ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_zone_id_fkey"
      FOREIGN KEY ("zone_id") REFERENCES "delivery_zones"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
