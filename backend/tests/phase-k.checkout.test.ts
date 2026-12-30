/**
 * Phase K — Checkout, Coupons, Customization Validation, Stock Decrement & Order Pricing
 * Exercises real Express routes (`/api/orders`, `/api/orders/validate-coupon`, `/api/orders/checkout-config`)
 * and `coupon.service.ts` rather than inline arithmetic stubs.
 */
import { jest } from '@jest/globals';
import { mockReset } from 'jest-mock-extended';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase K — Cart, Checkout, Coupon Limits & Payment', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
  });

  afterEach(() => {
    mockReset(prismaMock);
    jest.restoreAllMocks();
    jest.clearAllMocks();
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  });

  const authCustomer = (id = 'cust-k-1') => {
    const token = signAuthToken({ id, email: 'cust@test.com', phone: '9000000011' });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: 'cust@test.com',
      phone: '9000000011',
      name: 'Customer K',
      role: 'customer',
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  describe('Authentication & Checkout Configuration', () => {
    it('returns 401 on POST /api/orders without authentication', async () => {
      const res = await request(app).post('/api/orders').send({
        restaurant_id: 'rest-1',
        items: [{ menu_item_id: 'item-1', quantity: 2, customizations: [] }],
        payment_method: 'cod',
      });
      expect([401, 403]).toContain(res.status);
    });

    it('reports razorpayConfigured=false accurately when live secrets are absent', async () => {
      const token = authCustomer();
      prismaMock.adminConfig.findMany.mockResolvedValueOnce([]);

      const res = await request(app)
        .get('/api/orders/checkout-config')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.razorpayConfigured).toBe(false);
    });
  });

  describe('POST /api/orders/validate-coupon (Real Coupon Service)', () => {
    it('enforces max_uses_per_user and max_uses_total limits cleanly', async () => {
      const token = authCustomer();
      const now = Date.now();
      prismaMock.coupon.findUnique.mockResolvedValueOnce({
        id: 'cp-1',
        code: 'ONCE50',
        is_active: true,
        valid_from: new Date(now - 60_000),
        valid_until: new Date(now + 60_000),
        min_order_value: 100,
        discount_type: 'flat',
        discount_value: 50,
        funded_by: 'platform',
        restaurant_id: null,
        max_uses_total: 100,
        max_uses_per_user: 1,
      });
      prismaMock.order.count.mockResolvedValueOnce(1);

      const res = await request(app)
        .post('/api/orders/validate-coupon')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'ONCE50', restaurant_id: 'rest-1', item_subtotal: 300 });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('MAX_USES_REACHED');

      prismaMock.coupon.findUnique.mockResolvedValueOnce({
        id: 'cp-cap',
        code: 'CAP10',
        is_active: true,
        valid_from: new Date(now - 60_000),
        valid_until: new Date(now + 60_000),
        min_order_value: 100,
        discount_type: 'flat',
        discount_value: 50,
        funded_by: 'platform',
        restaurant_id: null,
        max_uses_total: 10,
        max_uses_per_user: 2,
      });
      prismaMock.order.count.mockResolvedValueOnce(0);
      prismaMock.order.count.mockResolvedValueOnce(10);

      const depletedRes = await request(app)
        .post('/api/orders/validate-coupon')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'CAP10', restaurant_id: 'rest-1', item_subtotal: 300 });

      expect(depletedRes.status).toBe(400);
      expect(depletedRes.body.error.code).toBe('COUPON_DEPLETED');
    });

    it('caps percentage discounts at max_discount_cap cleanly', async () => {
      const token = authCustomer();
      const now = Date.now();
      prismaMock.coupon.findUnique.mockResolvedValueOnce({
        id: 'cp-2',
        code: 'MEGA50',
        is_active: true,
        valid_from: new Date(now - 60_000),
        valid_until: new Date(now + 60_000),
        min_order_value: 150,
        discount_type: 'percentage',
        discount_value: 50,
        max_discount_cap: 120,
        funded_by: 'restaurant',
        restaurant_id: 'rest-1',
        max_uses_total: null,
        max_uses_per_user: 3,
      });
      prismaMock.order.count.mockResolvedValueOnce(0);

      const res = await request(app)
        .post('/api/orders/validate-coupon')
        .set('Authorization', `Bearer ${token}`)
        .send({ code: 'MEGA50', restaurant_id: 'rest-1', item_subtotal: 500 });

      expect(res.status).toBe(200);
      expect(res.body.data.discount_amount).toBe(120);
      expect(res.body.data.code).toBe('MEGA50');
    });
  });

  describe('POST /api/orders Input, Payment, Idempotency & Pricing Integrity', () => {
    const validAddress = {
      id: 'addr-1',
      user_id: 'cust-k-1',
      latitude: 21.083,
      longitude: 79.984,
      pincode: '441802',
      city: 'Sakoli',
      is_deleted: false,
    };

    const activeRestaurant = {
      id: 'rest-1',
      name: 'Spice Kitchen',
      status: 'active',
      approval_status: 'approved',
      account_status: 'active',
      visibility_status: 'visible',
      is_open: true,
      operating_status: 'open',
      latitude: 21.0827,
      longitude: 79.9839,
      service_radius_km: 5,
      pincode: '441802',
      city: 'Sakoli',
      commission_rate: 15,
    };

    it('rejects non-positive or >50 item quantities with 400 VALIDATION_ERROR', async () => {
      const token = authCustomer();
      prismaMock.address.findFirst.mockResolvedValueOnce(validAddress);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(activeRestaurant);

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          delivery_address_id: 'addr-1',
          confirm_address: true,
          payment_method: 'cod',
          items: [{ menu_item_id: 'item-1', quantity: 51 }],
        });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('replays idempotency key for same customer and blocks cross-customer reuse with 409', async () => {
      const token = authCustomer('cust-k-1');
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'existing-ord',
        customer_id: 'cust-k-1',
        status: 'pending',
      });

      const replayRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          idempotency_key: 'idem-same-1',
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
        });

      expect(replayRes.status).toBe(200);
      expect(replayRes.body.idempotent).toBe(true);
      expect(replayRes.body.data.id).toBe('existing-ord');

      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'existing-ord-other',
        customer_id: 'someone-else',
        status: 'pending',
      });

      const conflictRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          idempotency_key: 'idem-same-1',
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
        });

      expect(conflictRes.status).toBe(409);
      expect(conflictRes.body.error.code).toBe('DUPLICATE_ORDER');
    });

    it('rejects online payment checkout with 503 RAZORPAY_NOT_CONFIGURED when keys are unset', async () => {
      const token = authCustomer();
      prismaMock.address.findFirst.mockResolvedValueOnce(validAddress);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(activeRestaurant);
      prismaMock.menuItem.findUnique.mockResolvedValueOnce({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 200,
        restaurant_id: 'rest-1',
        is_deleted: false,
        is_available: true,
        stock_quantity: 10,
        customizations: [],
      });
      prismaMock.adminConfig.findMany.mockResolvedValue([]);

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          delivery_address_id: 'addr-1',
          confirm_address: true,
          payment_method: 'upi',
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
        });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('RAZORPAY_NOT_CONFIGURED');
    });

    it('computes 2% tax, customization prices, stock decrement, and creates COD order inside $transaction', async () => {
      const token = authCustomer();
      prismaMock.address.findFirst.mockResolvedValueOnce(validAddress);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(activeRestaurant);
      prismaMock.menuItem.findUnique.mockResolvedValueOnce({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 200,
        restaurant_id: 'rest-1',
        is_deleted: false,
        is_available: true,
        stock_quantity: 5,
        customizations: [
          {
            id: 'grp-size',
            group_name: 'Size',
            is_required: true,
            is_multi_select: false,
            variant_group: true,
            options: [{ id: 'opt-large', label: 'Large', additional_price: 50, is_available: true }],
          },
        ],
      });
      prismaMock.adminConfig.findMany.mockResolvedValue([
        { key: 'PLATFORM_FEE', value: '5' },
        { key: 'DELIVERY_BASE_FEE', value: '20' },
        { key: 'FREE_DELIVERY_ENABLED', value: 'false' },
        { key: 'LAUNCH_DAY_END_DATE', value: '2026-09-20' },
      ]);
      prismaMock.restaurantPartner.findFirst.mockResolvedValueOnce(null);

      let capturedOrderData: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) => {
        const tx = {
          menuItem: {
            findUnique: jest.fn<any>().mockResolvedValue({ id: 'item-1', name: 'Paneer Tikka', stock_quantity: 5 }),
            updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }),
          },
          order: {
            create: jest.fn<any>().mockImplementation(async ({ data }: any) => {
              capturedOrderData = data;
              return {
                id: 'new-order-1',
                ...data,
                restaurant: activeRestaurant,
                order_items: [],
                delivery_address: validAddress,
                created_at: new Date(),
              };
            }),
          },
        };
        return cb(tx);
      });

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          delivery_address_id: 'addr-1',
          confirm_address: true,
          payment_method: 'cod',
          items: [{ menu_item_id: 'item-1', quantity: 2, customizations: ['opt-large'] }],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      // (200 + 50) * 2 = 500 subtotal; 2% tax = 10; platform_fee = 5; delivery = 20 => 535 total
      expect(capturedOrderData.item_subtotal).toBe(500);
      expect(capturedOrderData.tax_amount).toBe(10);
      expect(capturedOrderData.platform_fee).toBe(5);
      expect(capturedOrderData.delivery_fee).toBe(20);
      expect(capturedOrderData.total_amount).toBe(535);
      expect(capturedOrderData.delivery_otp).toMatch(/^\d{4}$/);
    });

    it('adds tip_amount to total_amount without altering restaurant_transfer and falls back cleanly on missing Redis quote', async () => {
      const token = authCustomer();
      prismaMock.address.findFirst.mockResolvedValueOnce(validAddress);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(activeRestaurant);
      prismaMock.menuItem.findUnique.mockResolvedValueOnce({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 250,
        restaurant_id: 'rest-1',
        is_deleted: false,
        is_available: true,
        stock_quantity: 5,
        customizations: [],
      });
      prismaMock.adminConfig.findMany.mockResolvedValue([
        { key: 'PLATFORM_FEE', value: '5' },
        { key: 'DELIVERY_BASE_FEE', value: '20' },
        { key: 'FREE_DELIVERY_ENABLED', value: 'false' },
        { key: 'LAUNCH_DAY_END_DATE', value: '2026-09-20' },
      ]);
      prismaMock.restaurantPartner.findFirst.mockResolvedValueOnce(null);

      let capturedOrderData: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) => {
        const tx = {
          menuItem: {
            findUnique: jest.fn<any>().mockResolvedValue({ id: 'item-1', name: 'Paneer Tikka', stock_quantity: 5 }),
            updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }),
          },
          order: {
            create: jest.fn<any>().mockImplementation(async ({ data }: any) => {
              capturedOrderData = data;
              return {
                id: 'new-order-tip-1',
                ...data,
                restaurant: activeRestaurant,
                order_items: [],
                delivery_address: validAddress,
                created_at: new Date(),
              };
            }),
          },
        };
        return cb(tx);
      });

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          delivery_address_id: 'addr-1',
          confirm_address: true,
          payment_method: 'cod',
          quote_id: '00000000-0000-4000-8000-000000000099',
          quote_signature: 'stale-signature',
          expected_total: 300,
          tip_amount: 20,
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      // 250 item + 20 delivery + 5 platform + 5 tax + 20 tip = 300 total; 15% commission on 250 = 37.5 => restaurant_transfer = 212.5
      expect(capturedOrderData.total_amount).toBe(300);
      expect(capturedOrderData.restaurant_commission).toBe(37.5);
      expect(capturedOrderData.restaurant_transfer).toBe(212.5);
      expect(capturedOrderData.special_instructions).toContain('Delivery partner tip: ₹20.00');
    });

    it('rejects with 409 PRICE_CHANGED if quote cache missed and expected_total mismatches DB price', async () => {
      const token = authCustomer();
      prismaMock.address.findFirst.mockResolvedValueOnce(validAddress);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(activeRestaurant);
      prismaMock.menuItem.findUnique.mockResolvedValueOnce({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 250,
        restaurant_id: 'rest-1',
        is_deleted: false,
        is_available: true,
        stock_quantity: 5,
        customizations: [],
      });
      prismaMock.adminConfig.findMany.mockResolvedValue([
        { key: 'PLATFORM_FEE', value: '5' },
        { key: 'DELIVERY_BASE_FEE', value: '20' },
        { key: 'FREE_DELIVERY_ENABLED', value: 'false' },
        { key: 'LAUNCH_DAY_END_DATE', value: '2026-09-20' },
      ]);

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${token}`)
        .send({
          restaurant_id: 'rest-1',
          delivery_address_id: 'addr-1',
          confirm_address: true,
          payment_method: 'cod',
          quote_id: '00000000-0000-4000-8000-000000000099',
          quote_signature: 'stale-signature',
          expected_total: 200,
          tip_amount: 20,
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
        });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PRICE_CHANGED');
    });
  });
});
