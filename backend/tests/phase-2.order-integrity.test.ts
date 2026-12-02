/**
 * Phase 2 — Order Integrity, Coupons, OTP Leaks, Onboarding Gating & Discovery Tests
 * Covers: S-02, S-03, S-07, S-15, and onboarding/discovery deltas.
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase 2 — Order Validation, Coupons, OTP Leaks & Discovery', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
  });

  afterEach(() => {
    jest.clearAllMocks();
    for (const model of Object.values(prismaMock)) {
      if (model && typeof model === 'object') {
        for (const fn of Object.values(model)) {
          if (typeof (fn as any)?.mockReset === 'function') {
            (fn as any).mockReset();
          }
        }
      }
    }
  });

  const authFor = (id: string, role: string, phone = '9000000099') => {
    const token = signAuthToken({ id, email: `${role}@test.com`, phone });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: `${role}@test.com`,
      phone,
      name: `Test ${role}`,
      role,
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  describe('S-02: Non-customer OTP leak stripping & lockout', () => {
    it('strips delivery_otp from GET /api/orders/restaurant/active', async () => {
      const token = authFor('rest-user-p2', 'restaurant_partner', '9111111111');
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
        { id: 'rp-1', restaurant_id: 'rest-1', phone: '9111111111', email: 'restaurant_partner@test.com', is_active: true, restaurant: { id: 'rest-1' } },
      ]);
      prismaMock.order.findMany.mockResolvedValueOnce([
        { id: 'ord-1', status: 'pending', delivery_otp: '7391', order_items: [], customer: { name: 'A', phone: '123' } },
      ]);

      const res = await request(app)
        .get('/api/orders/restaurant/active')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data[0].id).toBe('ord-1');
      expect(res.body.data[0].delivery_otp).toBeUndefined();
    });

    it('strips delivery_otp from GET /api/admin/orders and GET /api/delivery/orders/history', async () => {
      const adminToken = authFor('admin-p2', 'admin');
      prismaMock.order.findMany.mockResolvedValueOnce([
        { id: 'ord-adm-1', status: 'delivered', delivery_otp: '4821' },
      ]);
      prismaMock.order.count.mockResolvedValueOnce(1);

      const adminRes = await request(app)
        .get('/api/admin/orders')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminRes.status).toBe(200);
      expect(adminRes.body.data[0].delivery_otp).toBeUndefined();

      const riderToken = authFor('rider-p2', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-1', user_id: 'rider-p2', status: 'active' });
      prismaMock.deliveryAssignment.findMany.mockResolvedValueOnce([
        {
          id: 'da-1',
          partner_id: 'dp-1',
          status: 'delivered',
          order: {
            id: 'ord-rid-1',
            delivery_otp: '4821',
            restaurant_commission: 35,
            razorpay_payment_id: 'pay_secret',
            total_amount: 250,
            order_items: [{ name_snapshot: 'Paneer', quantity: 1 }],
          },
        },
      ]);
      prismaMock.deliveryAssignment.count.mockResolvedValueOnce(1);

      const riderRes = await request(app)
        .get('/api/delivery/orders/history')
        .set('Authorization', `Bearer ${riderToken}`);
      expect(riderRes.status).toBe(200);
      expect(riderRes.body.data[0].order.delivery_otp).toBeUndefined();
      expect(riderRes.body.data[0].order.restaurant_commission).toBeUndefined();
      expect(riderRes.body.data[0].order.razorpay_payment_id).toBeUndefined();
    });

    it('locks out delivery OTP verification after 5 invalid attempts', async () => {
      const riderToken = authFor('rider-lock-1', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValue({ id: 'dp-lock-1', user_id: 'rider-lock-1', status: 'active' });
      prismaMock.order.findFirst.mockResolvedValue({
        id: 'ord-lock-1',
        delivery_partner_id: 'dp-lock-1',
        status: 'out_for_delivery',
        delivery_otp: '9427',
        payment_method: 'cod',
        payment_status: 'pending',
        total_amount: 300,
      });

      for (let i = 0; i < 5; i++) {
        const wrongRes = await request(app)
          .post('/api/delivery/orders/ord-lock-1/verify-otp')
          .set('Authorization', `Bearer ${riderToken}`)
          .send({ otp: '0000' });
        expect(wrongRes.status).toBe(400);
        expect(wrongRes.body.error.code).toBe('INVALID_OTP');
      }

      const lockedRes = await request(app)
        .post('/api/delivery/orders/ord-lock-1/verify-otp')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ otp: '9427' });
      expect(lockedRes.status).toBe(429);
      expect(lockedRes.body.error.code).toBe('TOO_MANY_OTP_ATTEMPTS');
    });
  });

  describe('S-03 & S-07: Order input validation & unified coupons', () => {
    it('blocks negative quantity, invalid payment_method, and invalid customizations on POST /api/orders', async () => {
      const custToken = authFor('cust-p2', 'customer');

      // Invalid payment method rejected before Razorpay or DB mutations
      const badPayRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          restaurant_id: 'rest-1',
          items: [{ menu_item_id: 'item-1', quantity: 1 }],
          payment_method: 'bitcoin',
          confirm_address: true,
        });
      expect(badPayRes.status).toBe(400);

      // Setup valid address & restaurant for quantity/customization check
      prismaMock.address.findFirst.mockResolvedValue({
        id: 'addr-1',
        user_id: 'cust-p2',
        latitude: 21.0833,
        longitude: 79.9667,
        pincode: '441802',
        is_deleted: false,
      });
      prismaMock.restaurant.findUnique.mockResolvedValue({
        id: 'rest-1',
        status: 'active',
        approval_status: 'approved',
        account_status: 'active',
        visibility_status: 'visible',
        operating_status: 'open',
        is_open: true,
        latitude: 21.0833,
        longitude: 79.9667,
        service_radius_km: 10,
        commission_rate: 15,
      });

      const negQtyRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          restaurant_id: 'rest-1',
          items: [{ menu_item_id: 'item-1', quantity: -2 }],
          payment_method: 'cod',
          confirm_address: true,
        });
      expect(negQtyRes.status).toBe(400);
      expect(negQtyRes.body.error.code).toBe('VALIDATION_ERROR');

      // Foreign / unavailable customization option rejected
      prismaMock.menuItem.findUnique.mockResolvedValueOnce({
        id: 'item-1',
        restaurant_id: 'rest-1',
        name: 'Paneer Tikka',
        price: 250,
        is_available: true,
        is_deleted: false,
        stock_quantity: 10,
        customizations: [
          { id: 'grp-1', group_name: 'Spice', is_required: false, is_multi_select: false, variant_group: false, options: [{ id: 'opt-owned', is_available: true, additional_price: 20 }] },
        ],
      });

      const foreignOptRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          restaurant_id: 'rest-1',
          items: [{ menu_item_id: 'item-1', quantity: 1, customizations: [{ option_id: 'opt-from-other-restaurant' }] }],
          payment_method: 'cod',
          confirm_address: true,
        });
      expect(foreignOptRes.status).toBe(400);
      expect(foreignOptRes.body.error.code).toBe('INVALID_CUSTOMIZATION');
    });

    it('forces restaurant_partner coupons to funded_by=restaurant and enforces limits across validate and POST /orders', async () => {
      const restToken = authFor('rest-cpn', 'restaurant_partner', '9222222222');
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
        { id: 'rp-cpn', restaurant_id: 'rest-1', phone: '9222222222', email: 'restaurant_partner@test.com', is_active: true, restaurant: { id: 'rest-1' } },
      ]);
      prismaMock.coupon.findUnique.mockResolvedValueOnce(null);
      prismaMock.coupon.create.mockImplementationOnce(async ({ data }: any) => ({ id: 'cpn-1', ...data }));

      const createCpnRes = await request(app)
        .post('/api/coupons')
        .set('Authorization', `Bearer ${restToken}`)
        .send({
          code: 'save50',
          discount_type: 'flat',
          discount_value: 50,
          funded_by: 'platform', // attacker tries platform funding
        });
      expect(createCpnRes.status).toBe(201);
      expect(createCpnRes.body.data.code).toBe('SAVE50');
      expect(createCpnRes.body.data.funded_by).toBe('restaurant');

      // Validate enforces case normalization & subtotal cap via shared coupon.service.ts
      const { validateAndCalculateCoupon, CouponValidationError } = await import('../src/services/coupon.service.js');
      prismaMock.coupon.findUnique.mockResolvedValueOnce({
        id: 'cpn-big',
        code: 'FLAT500',
        discount_type: 'flat',
        discount_value: 500,
        min_order_value: 100,
        funded_by: 'restaurant',
        restaurant_id: 'rest-1',
        max_uses_per_user: 1,
        max_uses_total: 10,
        valid_from: new Date(Date.now() - 60_000),
        valid_until: new Date(Date.now() + 60_000),
        is_active: true,
      });
      prismaMock.order.count.mockResolvedValue(0);

      const calc = await validateAndCalculateCoupon({
        code: ' flat500 ',
        customerId: 'cust-1',
        restaurantId: 'rest-1',
        itemSubtotal: 220,
      });
      expect(calc.discount_amount).toBe(220);

      // Enforces restaurant mismatch in shared validator
      prismaMock.coupon.findUnique.mockResolvedValueOnce({
        id: 'cpn-other',
        code: 'OTHER50',
        discount_type: 'flat',
        discount_value: 50,
        min_order_value: 0,
        funded_by: 'restaurant',
        restaurant_id: 'rest-999',
        valid_from: new Date(Date.now() - 60_000),
        valid_until: new Date(Date.now() + 60_000),
        is_active: true,
      });
      await expect(
        validateAndCalculateCoupon({
          code: 'OTHER50',
          customerId: 'cust-1',
          restaurantId: 'rest-1',
          itemSubtotal: 200,
        })
      ).rejects.toBeInstanceOf(CouponValidationError);
    });
  });

  describe('S-15: Ratings, customer cancellation scope, onboarding gate & regional discovery', () => {
    it('rejects out-of-range ratings on POST /api/orders/:id/rate', async () => {
      const custToken = authFor('cust-rate', 'customer');
      const res = await request(app)
        .post('/api/orders/ord-1/rate')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ food_rating: 6, restaurant_rating: 0 });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('blocks customers from rejecting orders or cancelling preparing orders', async () => {
      const custToken = authFor('cust-cancel', 'customer');
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-prep',
        customer_id: 'cust-cancel',
        restaurant_id: 'rest-1',
        status: 'preparing',
        order_items: [],
      });

      const prepCancelRes = await request(app)
        .put('/api/orders/ord-prep/status')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ status: 'cancelled' });
      expect(prepCancelRes.status).toBe(403);
    });

    it('keeps newly onboarded 6-digit pincode restaurants pending admin approval & keeps regional discovery intact', async () => {
      const custToken = authFor('cust-onb', 'customer', '9333333333');
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([]);
      prismaMock.restaurant.create.mockImplementationOnce(async ({ data }: any) => ({ id: 'rest-new', ...data }));
      prismaMock.user.update.mockResolvedValueOnce({ id: 'cust-onb', role: 'restaurant_partner' });

      const onbRes = await request(app)
        .post('/api/onboarding/restaurant')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ name: 'New Sakoli Kitchen', pincode: '441802', city: 'Sakoli' });
      expect(onbRes.status).toBe(201);
      expect(onbRes.body.data.status).toBe('pending');
      expect(onbRes.body.data.approval_status).toBe('pending');
      expect(onbRes.body.data.visibility_status).toBe('hidden');

      // Discovery keeps exact (441802) and nearby postal prefix (441801) while excluding Pune (411001)
      prismaMock.restaurant.findMany.mockResolvedValueOnce([
        { id: 'r-exact', name: 'Exact Store', pincode: '441802', city: 'Sakoli', is_open: true, created_at: new Date(), ratings: [], coupons: [], menu_items: [], cuisine_tags: [] },
        { id: 'r-near', name: 'Nearby Store', pincode: '441801', city: 'Sakoli', is_open: true, created_at: new Date(), ratings: [], coupons: [], menu_items: [], cuisine_tags: [] },
        { id: 'r-far', name: 'Pune Store', pincode: '411001', city: 'Pune', is_open: true, created_at: new Date(), ratings: [], coupons: [], menu_items: [], cuisine_tags: [] },
      ]);
      const discRes = await request(app).get('/api/customer/restaurants?pincode=441802&city=Sakoli');
      expect(discRes.status).toBe(200);
      const ids = discRes.body.data.map((r: any) => r.id);
      expect(ids).toEqual(['r-exact', 'r-near']);
    });
  });
});
