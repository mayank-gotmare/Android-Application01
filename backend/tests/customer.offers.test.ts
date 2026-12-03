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
});
