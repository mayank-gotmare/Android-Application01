# Phase 2 — Geo, Discovery, Search & SEO

> **Parent Plan:** [Planner.md](../Planner.md)  
> **Prerequisites:** Phase 1 (`outbox_events`, `REDIS_URL`), PostGIS-enabled PostgreSQL, Elasticsearch 8.x cluster  
> **Target SLOs:** Point-in-polygon lookup `< 10 ms`; Search `p99 < 300 ms` at `1,000+ QPS`; Crawl-ready SSR HTML on public discovery pages.

---

## 1. Feature 2.1 — Location, PostGIS Zones & Address Serviceability

### 1.1.1 Current State vs. Target
- **Current:** `website/src/store/locationStore.ts` and `tastifyyApp/store/locationStore.ts` hardcode Sakoli `DELIVERY_ZONES` and `441802`; reverse-geocoding hits Nominatim/BigDataCloud directly from clients.
- **Target:** Dynamic PostGIS delivery zone polygons (`Country → City → Zone → Geohash6`), Redis-cached reverse-geocoding, and server-side zone serviceability checks.

### 1.1.2 Database & Redis Schema
**PostgreSQL (PostGIS migration):**
```sql
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE delivery_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  city VARCHAR(100) NOT NULL,
  state VARCHAR(100) NOT NULL,
  name VARCHAR(120) NOT NULL,
  polygon GEOMETRY(Polygon, 4326) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  base_delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 20.00,
  max_radius_km NUMERIC(5,2) NOT NULL DEFAULT 8.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_delivery_zones_polygon ON delivery_zones USING GIST (polygon);
```
Add `zone_id` (UUID, nullable FK) and `geohash` (`VARCHAR(12)`) to `Address` and `Restaurant` in `schema.prisma`.

**Redis Keys:**
- `geocode:rev:{lat5}:{lng5}` → JSON `{ address_line, area, city, state, pincode }`, TTL `86400s` (24h)
- `zone:state:{zone_id}` → JSON `{ is_active, surge_multiplier, riders_online }`, TTL `60s`

### 1.1.3 Backend Implementation (`backend/src/`)
1. **Geo Service (`services/geo.service.ts`):**
   - `resolveZone(lat, lng)` → executes `SELECT id, name, city, is_active FROM delivery_zones WHERE ST_Contains(polygon, ST_SetSRID(ST_MakePoint($1, $2), 4326)) LIMIT 1`.
   - `computeGeohash(lat, lng, precision = 6)` → pure TypeScript base-32 geohash encoder.
   - `reverseGeocode(lat, lng)` → checks Redis `geocode:rev:{lat5}:{lng5}` first, then calls Nominatim/Maps provider and caches result.
2. **Endpoints (`routes/customer.routes.ts`, `routes/admin.routes.ts`):**
   - `GET /api/customer/zones?city=` → returns active zones + centroids for location selector.
   - `GET /api/customer/serviceability?lat=&lng=` → returns `{ serviceable, zone, reason }`.
   - `POST/PUT /api/admin/zones` → Admin polygon management.

### 1.1.4 Web & Mobile Implementation
- Replace static `DELIVERY_ZONES` in `website/src/store/locationStore.ts` and `tastifyyApp/store/locationStore.ts` with `fetchZones()` from `/api/customer/zones` (keeping Sakoli as offline fallback).
- Call `/api/customer/serviceability` when user pins a new location and show clear "Coming soon to your area" state when unserviceable.

### 1.1.5 Verification & Exit Criteria
- [ ] PostGIS `ST_Contains` query executes in `< 10 ms` using `GIST` index.
- [ ] Repeated reverse-geocode calls for the same coordinate hit Redis cache.

---

## 2. Feature 2.2 — Restaurant Discovery, Search & Home Feed (CQRS)

### 2.1.1 Current State vs. Target
- **Current:** `GET /api/customer/restaurants` and `GET /api/restaurants/search` execute `prisma.restaurant.findMany` + `prisma.menuItem.findMany` directly against PostgreSQL.
- **Target:** Full **CQRS** pipeline: Outbox events (`restaurant.updated`, `menu.updated`) → Search Indexer → **Elasticsearch**; Redis query/feed caches + real-time open/stock overlay.

### 2.1.2 Elasticsearch Index Mapping (`restaurants_v1`)
```json
{
  "mappings": {
    "properties": {
      "restaurant_id": { "type": "keyword" },
      "name": { "type": "text", "analyzer": "standard", "fields": { "suggest": { "type": "search_as_you_type" } } },
      "cuisines": { "type": "keyword" },
      "location": { "type": "geo_point" },
      "zone_id": { "type": "keyword" },
      "is_pure_veg": { "type": "boolean" },
      "avg_rating": { "type": "float" },
      "rating_count": { "type": "integer" },
      "avg_prep_time_mins": { "type": "integer" },
      "status": { "type": "keyword" },
      "dishes": {
        "type": "nested",
        "properties": {
          "item_id": { "type": "keyword" },
          "name": { "type": "text" },
          "price": { "type": "float" },
          "is_veg": { "type": "boolean" }
        }
      }
    }
  }
}
```
**Redis Keys:**
- `search:{geohash6}:{filter_hash}` → cached candidate list, TTL `45s`
- `feed:{geohash6}:{hour}` → precomputed Home Feed collections, TTL `180s`
- `rest:live:{restaurant_id}` → `{ is_open, busy_mode, prep_time_override }` (merged at read time)

### 2.1.3 Backend Implementation (`backend/src/`)
1. **Search Indexer Worker (`jobs/searchIndexer.ts`):**
   - Consumes `restaurant.updated`, `restaurant.activated`, `menu.updated`, `review.published` from Outbox/Queue.
   - Builds denormalised restaurant + top available dishes document and upserts into Elasticsearch.
2. **Search & Feed Endpoints (`controllers/search.controller.ts`):**
   - `GET /api/search?q=&lat=&lng=&veg=&min_rating=&sort=&cursor=` → checks Redis `search:{geohash6}:{filter_hash}`, else queries Elasticsearch `bool` (`multi_match` with `fuzziness: "AUTO"`, `geo_distance`, `nested` dish match), overlays `rest:live:*` flags from Redis `MGET`, and returns cursor-paginated results.
   - `GET /api/search/autocomplete?q=&city=` → `search_as_you_type` prefix suggestions.
   - `GET /api/customer/feed?lat=&lng=` → returns `Top Rated`, `Trending`, `Fast Delivery`, `Under ₹200` collections cached per `geohash6`.

### 2.1.4 Web & Mobile Implementation
- Update `website/src/pages/customer/Home.tsx`, `Restaurants.tsx`, `Search.tsx` and `tastifyyApp/app/(customer)/home.tsx`, `search.tsx` to consume `/api/customer/feed`, `/api/search/autocomplete`, and cursor-based `/api/search`.

### 2.1.5 Verification & Exit Criteria
- [ ] Editing a menu item or toggling `is_open` reflects in search within `< 2s`.
- [ ] `k6` load test at 1,000 QPS achieves `p99 < 300 ms` with zero PostgreSQL queries on `/api/search`.

---

## 3. Feature 2.3 — Web SEO, Local Discovery & PWA

### 3.1.1 Current State vs. Target
- **Current:** `website/` is a client-rendered Vite SPA; `SeoMetadata.tsx` injects `<title>`, canonical, and JSON-LD after JS executes; `seo.controller.ts` serves a single `/api/seo/sitemap.xml`.
- **Target:** Pre-rendered/SSR HTML for crawlers on public routes (`/`, `/food-delivery-in-*`, `/restaurant/:seoSlug`) and sharded XML sitemaps.

### 3.1.2 Implementation Details
1. **Edge / SSR Pre-rendering:**
   - Add Vite SSR entry (or Vercel Edge Middleware + pre-render service for bot User-Agents / public routes) that fetches `GET /api/customer/restaurants/:id/menu` server-side and returns hydrated HTML with `Restaurant`, `Menu`, `FAQPage`, and `BreadcrumbList` JSON-LD.
2. **Sharded Sitemaps (`backend/src/controllers/seo.controller.ts`):**
   - Serve `/api/seo/sitemap.xml` as a `<sitemapindex>` pointing to `/api/seo/sitemaps/static.xml` and `/api/seo/sitemaps/restaurants-:page.xml` (10,000 URLs per shard).

### 3.1.3 Verification & Exit Criteria
- [ ] `curl -s https://.../restaurant/<slug>` returns populated `<title>`, `<meta name="description">`, and `<script type="application/ld+json">` in raw HTML.
- [ ] `/sitemap.xml` validates against XML Sitemap Index schema.
