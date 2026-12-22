/**
 * Phase 2 — Geo Zones, Serviceability, Reverse-Geocode Cache, CQRS Search, Home Feed & SEO Pre-Render Tests
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase 2 — Geo, Discovery, CQRS Search & SEO', () => {
  let app: any;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('2.1 Geo Service, DeliveryZones & Reverse-Geocode Cache', () => {
    it('computes geohash, 9-cell neighborhood, and point-in-polygon accurately', async () => {
      const { computeGeohash, getGeohashNeighborhood, isPointInPolygon, DEFAULT_SAKOLI_ZONES } = await import(
        '../src/services/geo.service.js'
      );

      const hash = computeGeohash(21.0833, 79.9833, 6);
      expect(hash).toHaveLength(6);
      const neighborhood = getGeohashNeighborhood(21.0833, 79.9833, 6);
      expect(neighborhood.length).toBeGreaterThanOrEqual(8);
      expect(neighborhood).toContain(hash);

      const poly = DEFAULT_SAKOLI_ZONES[0].polygon_geojson;
      expect(isPointInPolygon(21.0833, 79.9833, poly)).toBe(true);
      expect(isPointInPolygon(19.076, 72.8777, poly)).toBe(false); // Mumbai outside Sakoli
    });

    it('serves GET /api/customer/zones and GET /api/customer/serviceability', async () => {
      prismaMock.deliveryZone.findMany.mockResolvedValueOnce([]);

      const zonesRes = await request(app).get('/api/customer/zones');
      expect(zonesRes.status).toBe(200);
      expect(zonesRes.body.success).toBe(true);
      expect(zonesRes.body.data.length).toBeGreaterThan(0);

      const insideRes = await request(app).get('/api/customer/serviceability?lat=21.0833&lng=79.9833');
      expect(insideRes.status).toBe(200);
      expect(insideRes.body.data.serviceable).toBe(true);
      expect(insideRes.body.data.geohash).toHaveLength(6);

      const outsideRes = await request(app).get('/api/customer/serviceability?lat=28.6139&lng=77.209');
      expect(outsideRes.status).toBe(200);
      expect(outsideRes.body.data.serviceable).toBe(false);
    });

    it('serves cached reverse-geocode on repeat requests via Redis', async () => {
      const { redisClient } = await import('../src/utils/redis.js');
      const lat = 21.08441;
      const lng = 79.98441;
      await redisClient.setex(
        `geocode:rev:${lat.toFixed(5)}:${lng.toFixed(5)}`,
        60,
        JSON.stringify({
          address_line: 'Ganesh Ward, Sakoli',
          area: 'Ganesh Ward',
          city: 'Sakoli',
          state: 'Maharashtra',
          pincode: '441802',
        })
      );

      const res = await request(app).get(`/api/customer/reverse-geocode?lat=${lat}&lng=${lng}`);
      expect(res.status).toBe(200);
      expect(res.body.data.cached).toBe(true);
      expect(res.body.data.pincode).toBe('441802');
      expect(res.body.data.geohash).toHaveLength(6);
    });

    it('allows admin to create a new delivery zone via POST /api/admin/zones', async () => {
      const { signAuthToken } = await import('../src/utils/jwt.js');
      const adminToken = signAuthToken({ id: 'admin-zone-1', email: 'admin@tastifyy.in', phone: '9000000000' });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'admin-zone-1',
        role: 'admin',
        is_active: true,
      });
      prismaMock.deliveryZone.create.mockResolvedValueOnce({
        id: 'zone-nagpur-1',
        city: 'Nagpur',
        state: 'Maharashtra',
        name: 'Dharampeth',
        geohash: 'tek401',
        is_active: true,
      });

      const res = await request(app)
        .post('/api/admin/zones')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          city: 'Nagpur',
          state: 'Maharashtra',
          name: 'Dharampeth',
          center_lat: 21.1458,
          center_lng: 79.0882,
          polygon_geojson: {
            type: 'Polygon',
            coordinates: [[[79.05, 21.12], [79.12, 21.12], [79.12, 21.18], [79.05, 21.18], [79.05, 21.12]]],
          },
        });

      expect(res.status).toBe(201);
      expect(res.body.data.city).toBe('Nagpur');
    });
  });

  describe('2.2 CQRS Search Indexer, Search API & Geohash Home Feed', () => {
    it('indexes restaurants into CQRS Redis store, supports synonym/typo search, live overlays, autocomplete & home feed', async () => {
      const { indexRestaurantById, updateLiveRestaurantFlags } = await import('../src/jobs/searchIndexer.js');
      const restId = '11111111-1111-4111-8111-111111111111';

      prismaMock.restaurant.findUnique.mockResolvedValueOnce({
        id: restId,
        name: 'Spice Grill Sakoli',
        city: 'Sakoli',
        pincode: '441802',
        area: 'Main Chowk',
        geohash: 'tek612',
        zone_id: null,
        latitude: 21.0833,
        longitude: 79.9833,
        is_pure_veg: false,
        cuisine_tags: ['Indian', 'Biryani'],
        avg_preparation_time_mins: 25,
        is_open: true,
        status: 'active',
        approval_status: 'approved',
        account_status: 'active',
        visibility_status: 'visible',
        logo_url: null,
        cover_image_url: null,
        ratings: [{ restaurant_rating: 5 }, { restaurant_rating: 4 }],
        menu_items: [
          {
            id: 'dish-1',
            name: 'Chicken Biryani',
            description: 'Hyderabadi dum biryani',
            price: 180,
            is_veg: false,
            is_available: true,
            is_deleted: false,
            is_bestseller: true,
            image_url: null,
          },
        ],
      });

      const indexed = await indexRestaurantById(restId);
      expect(indexed?.restaurant_id).toBe(restId);
      expect(indexed?.dishes).toHaveLength(1);

      // Synonym/typo search: "biriyani" matches "Chicken Biryani"
      const searchRes = await request(app).get('/api/search?q=biriyani&lat=21.0833&lng=79.9833');
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.cache_hit).toBe(false);
      expect(searchRes.body.data.restaurants).toHaveLength(1);
      expect(searchRes.body.data.restaurants[0].name).toBe('Spice Grill Sakoli');
      expect(searchRes.body.data.menuItems[0].name).toBe('Chicken Biryani');

      // Second identical call hits Redis query cache
      const cachedSearchRes = await request(app).get('/api/search?q=biriyani&lat=21.0833&lng=79.9833');
      expect(cachedSearchRes.status).toBe(200);
      expect(cachedSearchRes.body.cache_hit).toBe(true);

      // Live overlay updates is_open immediately for uncached open=true filter without full re-index
      await updateLiveRestaurantFlags(restId, { is_open: false });
      const openOnlyRes = await request(app).get('/api/search?q=biriyani&open=true&lat=21.0833&lng=79.9833');
      expect(openOnlyRes.status).toBe(200);
      expect(openOnlyRes.body.data.restaurants).toHaveLength(0);

      // Autocomplete
      const acRes = await request(app).get('/api/search/autocomplete?q=spi&city=sakoli');
      expect(acRes.status).toBe(200);
      expect(acRes.body.data.some((s: any) => s.label === 'Spice Grill Sakoli')).toBe(true);

      // Home Feed
      const feedRes1 = await request(app).get('/api/customer/feed?lat=21.0833&lng=79.9833');
      expect(feedRes1.status).toBe(200);
      expect(feedRes1.body.data.geohash).toHaveLength(6);
      expect(feedRes1.body.data.collections.under_200).toHaveLength(1);

      const feedRes2 = await request(app).get('/api/customer/feed?lat=21.0833&lng=79.9833');
      expect(feedRes2.status).toBe(200);
      expect(feedRes2.body.cache_hit).toBe(true);
    });
  });

  describe('2.3 Sharded Sitemaps & SSR Pre-render HTML', () => {
    it('serves sharded <sitemapindex> on ?index=1 and restaurant shard XML', async () => {
      prismaMock.restaurant.findMany.mockResolvedValueOnce([
        { id: '22222222-2222-4222-8222-222222222222', name: 'Sakoli Tadka', city: 'Sakoli', updated_at: new Date('2026-12-10T00:00:00Z') },
      ]);
      const indexRes = await request(app).get('/api/seo/sitemap.xml?index=1');
      expect(indexRes.status).toBe(200);
      expect(indexRes.text).toContain('<sitemapindex');
      expect(indexRes.text).toContain('/sitemaps/static.xml');
      expect(indexRes.text).toContain('/sitemaps/restaurants-1.xml');

      prismaMock.restaurant.findMany.mockResolvedValueOnce([
        { id: '22222222-2222-4222-8222-222222222222', name: 'Sakoli Tadka', city: 'Sakoli', updated_at: new Date('2026-12-10T00:00:00Z') },
      ]);
      const shardRes = await request(app).get('/api/seo/sitemaps/restaurants-1.xml');
      expect(shardRes.status).toBe(200);
      expect(shardRes.text).toContain('/restaurant/sakoli-tadka--22222222-2222-4222-8222-222222222222');
    });

    it('renders full HTML with JSON-LD metadata on GET /api/seo/prerender', async () => {
      const restId = '33333333-3333-4333-8333-333333333333';
      prismaMock.restaurant.findFirst.mockResolvedValueOnce({
        id: restId,
        name: 'Royal Biryani House',
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
        address_line: 'Main Road, Sakoli',
        cuisine_tags: ['Biryani', 'Mughlai'],
        ratings: [{ restaurant_rating: 5 }],
        menu_items: [{ id: 'm1', name: 'Mutton Biryani', price: 240 }],
      });

      const res = await request(app).get(`/api/seo/prerender?path=/restaurant/royal-biryani-house--${restId}`);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('<title>Royal Biryani House Menu &amp; Delivery in Sakoli | Tastifyy</title>');
      expect(res.text).toContain('application/ld+json');
      expect(res.text).toContain('Mutton Biryani');
      expect(res.text).toContain('<link rel="canonical" href="https://tastifyy.in/restaurant/royal-biryani-house--33333333-3333-4333-8333-333333333333" />');
    });
  });
});
