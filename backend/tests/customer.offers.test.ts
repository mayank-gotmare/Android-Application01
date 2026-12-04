import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Customer Offers Endpoint (GET /api/customer/offers)', () => {
  let app: any;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
  });

  afterEach(() => jest.clearAllMocks());

  it('returns active valid coupons with normalized numbers and restaurant info', async () => {
    const now = new Date();
    const future = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    prismaMock.coupon.findMany.mockResolvedValue([
      {
        id: 'coupon-1',
        code: 'WELCOME50',
        discount_type: 'percentage',
        discount_value: '50',
        max_discount_cap: '150',
        min_order_value: '199',
        funded_by: 'platform',
        restaurant_id: null,
        valid_from: now,
        valid_until: future,
        is_active: true,
        restaurant: null,
      },
      {
        id: 'coupon-2',
        code: 'SPICE100',
        discount_type: 'flat',
        discount_value: '100',
        max_discount_cap: null,
        min_order_value: '499',
        funded_by: 'restaurant',
        restaurant_id: 'rest-1',
        valid_from: now,
        valid_until: future,
        is_active: true,
        restaurant: {
          id: 'rest-1',
          name: 'Spice Garden',
          logo_url: 'logos/spice.png',
          city: 'Sakoli',
          is_open: true,
        },
      },
    ] as any);

    const res = await request(app).get('/api/customer/offers');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({
      code: 'WELCOME50',
      discount_value: 50,
      max_discount_cap: 150,
      min_order_value: 199,
      restaurant: null,
    });
    expect(res.body.data[1]).toMatchObject({
      code: 'SPICE100',
      discount_value: 100,
      max_discount_cap: null,
      min_order_value: 499,
      restaurant: {
        id: 'rest-1',
        name: 'Spice Garden',
      },
    });
  });

  it('returns 500 when database query fails', async () => {
    prismaMock.coupon.findMany.mockRejectedValue(new Error('DB down'));

    const res = await request(app).get('/api/customer/offers');

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
  });

  it('computes Haversine distance_km from customer coordinates and prioritizes closer stores', async () => {
    const now = new Date();
    prismaMock.restaurant.findMany.mockResolvedValue([
      {
        id: 'rest-far',
        name: 'Far Kitchen',
        type: 'restaurant',
        address_line: 'Sendurwafa',
        city: 'Sakoli',
        pincode: '441802',
        latitude: 21.12,
        longitude: 80.02,
        service_radius_km: 5,
        cover_image_url: null,
        logo_url: null,
        is_pure_veg: false,
        cuisine_tags: ['Indian'],
        avg_preparation_time_mins: 25,
        is_open: true,
        created_at: now,
        ratings: [],
        menu_items: [],
        coupons: [],
      },
      {
        id: 'rest-near',
        name: 'Near Bistro',
        type: 'restaurant',
        address_line: 'Main Chowk',
        city: 'Sakoli',
        pincode: '441802',
        latitude: 21.084,
        longitude: 79.984,
        service_radius_km: 5,
        cover_image_url: null,
        logo_url: null,
        is_pure_veg: true,
        cuisine_tags: ['Fast Food'],
        avg_preparation_time_mins: 20,
        is_open: true,
        created_at: now,
        ratings: [],
        menu_items: [],
        coupons: [],
      },
    ] as any);

    const res = await request(app).get(
      '/api/customer/restaurants?pincode=441802&city=Sakoli&latitude=21.0833&longitude=79.9833'
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0].id).toBe('rest-near');
    expect(res.body.data[0].distance_km).toBeLessThan(res.body.data[1].distance_km);
    expect(res.body.data[0].distance_km).toBeCloseTo(0.1, 1);
  });
});
