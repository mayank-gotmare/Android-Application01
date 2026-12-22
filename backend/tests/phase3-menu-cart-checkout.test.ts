import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from './__mocks__/prisma.js';

const { default: app } = await import('../src/index.js');
const { redisClient } = await import('../src/utils/redis.js');
const {
  getVersionedMenu,
  adjustStockHash,
  bumpMenuVersionAndRefresh,
  processBulkImportCsv,
} = await import('../src/services/menuCache.service.js');
const {
  computeCartQuote,
  verifySignedQuote,
  reserveCouponBudget,
  releaseCouponBudget,
} = await import('../src/services/pricing.service.js');
const { PaymentRouterService } = await import('../src/services/paymentRouter.service.js');
const { reconcilePendingPaymentsOnce } = await import('../src/jobs/paymentReconciler.js');

function makeToken(id: string, role: string) {
  return jwt.sign({ id, role, jti: `jti-${id}-${Date.now()}` }, process.env.JWT_SECRET!, { expiresIn: '15m' });
}

describe('Phase 3 — Menu, Cart, Signed Pricing & Checkout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('3.1 Versioned Menus, Redis Stock Overlay & Async Bulk Import', () => {
    it('caches menu:{id}:v{ver} on first read, serves cache_hit on second read, and overlays live stock hash', async () => {
      const restId = 'rest-p3-1';
      prismaMock.restaurant.findUnique.mockResolvedValueOnce({
        id: restId,
        name: 'Spice Garden',
        type: 'restaurant',
        address_line: 'Main Rd',
        city: 'Sakoli',
        pincode: '441802',
        latitude: 21.08,
        longitude: 79.98,
        is_pure_veg: false,
        cuisine_tags: ['Indian'],
        avg_preparation_time_mins: 20,
        cover_image_url: null,
        logo_url: null,
        is_open: true,
        menu_version: 3,
        ratings: [],
      } as any);

      prismaMock.menuCategory.findMany.mockResolvedValueOnce([
        {
          id: 'cat-1',
          name: 'Mains',
          display_order: 1,
          menu_items: [
            {
              id: 'item-1',
              name: 'Paneer Tikka',
              price: 220,
              is_veg: true,
              is_available: true,
              stock_quantity: 2,
              image_url: null,
              customizations: [],
            },
          ],
        },
      ] as any);
      prismaMock.menuItemCustomization.findMany.mockResolvedValueOnce([] as any);

      const first = await getVersionedMenu(restId);
      expect(first?.cache_hit).toBe(false);
      expect(first?.menu_version).toBe(3);
      expect(first?.menu[0].menu_items[0].stock_quantity).toBe(2);

      // Decrement stock in Redis hash without hitting DB again
      await adjustStockHash(restId, [{ menu_item_id: 'item-1', delta: -2 }]);

      const second = await getVersionedMenu(restId);
      expect(second?.cache_hit).toBe(true);
      expect(second?.menu[0].menu_items[0].stock_quantity).toBe(0);
      expect(second?.menu[0].menu_items[0].is_available).toBe(false);
    });

    it('bumps menu_version and emits menu.updated outbox event', async () => {
      prismaMock.restaurant.update.mockResolvedValueOnce({ menu_version: 4 } as any);
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'outbox-1' } as any);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(null);

      const nextVer = await bumpMenuVersionAndRefresh('rest-p3-1', 'item_updated');
      expect(nextVer).toBe(4);
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            topic: 'menu.updated',
            aggregate_id: 'rest-p3-1',
          }),
        })
      );
    });

    it('enqueues async CSV bulk import (202 Accepted) and processes rows with error reporting', async () => {
      const partnerToken = makeToken('partner-u1', 'restaurant_partner');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'partner-u1',
        role: 'restaurant_partner',
        is_active: true,
        phone: '9999999999',
        email: 'p@test.com',
      } as any);
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        {
          user_id: 'partner-u1',
          restaurant_id: 'rest-p3-1',
          phone: '9999999999',
          email: 'p@test.com',
          is_active: true,
          restaurant: { id: 'rest-p3-1', name: 'Spice Garden' },
        },
      ] as any);
      prismaMock.bulkImportJob.create.mockResolvedValueOnce({
        id: 'job-123',
        restaurant_id: 'rest-p3-1',
        status: 'pending',
        total_rows: 2,
      } as any);

      const csvBuffer = Buffer.from('Name,Description,Price,Category,IsVeg,PrepTimeMins\nMasala Dosa,Crispy,120,South Indian,true,15\n,Missing name,90,Snacks,true,10');
      const res = await request(app)
        .post('/api/menu/bulk-import')
        .set('Authorization', `Bearer ${partnerToken}`)
        .attach('file', csvBuffer, 'menu.csv');

      expect(res.status).toBe(202);
      expect(res.body.data.job_id).toBe('job-123');

      prismaMock.menuCategory.findFirst.mockResolvedValueOnce({ id: 'cat-si' } as any);
      prismaMock.menuItem.create.mockResolvedValueOnce({ id: 'item-dosa', name: 'Masala Dosa' } as any);
      prismaMock.restaurant.update.mockResolvedValueOnce({ menu_version: 5 } as any);
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'ob-2' } as any);
      prismaMock.restaurant.findUnique.mockResolvedValueOnce(null);
      prismaMock.bulkImportJob.update.mockResolvedValue({ id: 'job-123', status: 'completed' } as any);

      const summary = await processBulkImportCsv({
        restaurantId: 'rest-p3-1',
        csvContent: csvBuffer.toString('utf8'),
        jobId: 'job-123',
      });
      expect(summary.created).toHaveLength(1);
      expect(summary.failed).toHaveLength(1);
      expect(summary.failed[0]?.row).toBe(3);

      prismaMock.bulkImportJob.findFirst.mockResolvedValueOnce({
        id: 'job-123',
        restaurant_id: 'rest-p3-1',
        status: 'completed',
        total_rows: 2,
        created_count: 1,
        failed_count: 1,
        errors: [{ row: 3, reason: 'Name is required' }],
      } as any);

      const pollRes = await request(app)
        .get('/api/menu/bulk-import/job-123')
        .set('Authorization', `Bearer ${partnerToken}`);
      expect(pollRes.status).toBe(200);
      expect(pollRes.body.data.status).toBe('completed');
      expect(pollRes.body.data.failed_count).toBe(1);
    });
  });

  describe('3.2 Server-Synced Cart, Signed Pricing Engine & Coupon Budgets', () => {
    it('syncs cart across PUT/GET /api/cart and flags price changes', async () => {
      const custToken = makeToken('cust-p3-1', 'customer');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'cust-p3-1',
        role: 'customer',
        is_active: true,
      } as any);
      prismaMock.restaurant.findUnique.mockResolvedValue({
        id: 'rest-p3-1',
        name: 'Spice Garden',
        status: 'active',
        menu_version: 2,
        is_open: true,
      } as any);
      prismaMock.menuItem.findFirst.mockResolvedValue({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 200,
        is_available: true,
        stock_quantity: 5,
      } as any);

      const putRes = await request(app)
        .put('/api/cart')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          restaurant_id: 'rest-p3-1',
          items: [{ menu_item_id: 'item-1', quantity: 2 }],
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.data.items).toHaveLength(1);

      // Simulate price change in DB before GET /api/cart
      prismaMock.menuItem.findMany.mockResolvedValueOnce([
        {
          id: 'item-1',
          name: 'Paneer Tikka',
          price: 240,
          is_available: true,
          stock_quantity: 5,
        },
      ] as any);

      const getRes = await request(app)
        .get('/api/cart')
        .set('Authorization', `Bearer ${custToken}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.data.stale_items).toEqual([
        {
          menu_item_id: 'item-1',
          reason: 'price_changed',
          old_price: 200,
          new_price: 240,
        },
      ]);
    });

    it('issues HMAC-signed quote and rejects tampered totals with 400 INVALID_QUOTE', async () => {
      prismaMock.restaurant.findUnique.mockResolvedValue({
        id: 'rest-p3-1',
        status: 'active',
        menu_version: 1,
        latitude: 21.08,
        longitude: 79.98,
        zone: null,
      } as any);
      prismaMock.menuItem.findFirst.mockResolvedValue({
        id: 'item-1',
        name: 'Paneer Tikka',
        price: 200,
        is_available: true,
        stock_quantity: 5,
        customizations: [],
      } as any);
      prismaMock.adminConfig.findMany.mockResolvedValue([] as any);

      const quote = await computeCartQuote({
        userId: 'cust-p3-1',
        restaurantId: 'rest-p3-1',
        items: [{ menu_item_id: 'item-1', quantity: 1 }],
      });

      expect(quote.quote_id).toBeTruthy();
      expect(quote.breakdown.item_subtotal).toBe(200);
      expect(quote.breakdown.tax_amount).toBe(4);
      expect(quote.breakdown.grand_total).toBeGreaterThan(200);

      // Valid verification succeeds
      const verified = await verifySignedQuote({
        quoteId: quote.quote_id,
        quoteSignature: quote.quote_signature,
        userId: 'cust-p3-1',
        restaurantId: 'rest-p3-1',
        expectedTotal: quote.breakdown.grand_total,
      });
      expect(verified.quote_id).toBe(quote.quote_id);

      // Tampered total fails with INVALID_QUOTE
      await expect(
        verifySignedQuote({
          quoteId: quote.quote_id,
          quoteSignature: quote.quote_signature,
          userId: 'cust-p3-1',
          restaurantId: 'rest-p3-1',
          expectedTotal: 1,
        })
      ).rejects.toMatchObject({ status: 400, code: 'INVALID_QUOTE' });
    });

    it('enforces atomic Redis coupon budget and releases on failure', async () => {
      const couponId = `cpn-${Date.now()}`;
      prismaMock.order.count.mockResolvedValue(0);

      await reserveCouponBudget(couponId, 1);
      await expect(reserveCouponBudget(couponId, 1)).rejects.toMatchObject({
        status: 400,
        code: 'COUPON_DEPLETED',
      });

      await releaseCouponBudget(couponId);
      await expect(reserveCouponBudget(couponId, 1)).resolves.toBeUndefined();
    });
  });

  describe('3.3 Payment Router Failover, Idempotency & 60s Reconciler', () => {
    it('fails over to secondary gateway when primary adapter errors', async () => {
      const router = new PaymentRouterService();
      const failingPrimary = {
        name: 'razorpay',
        isConfigured: () => true,
        createOrder: jest.fn(async () => {
          throw new Error('502 Bad Gateway');
        }),
        verifySignature: () => false,
        fetchOrderPaymentStatus: async () => ({ status: 'unknown' as const }),
      };
      const healthySecondary = {
        name: 'cashfree',
        isConfigured: () => true,
        createOrder: jest.fn(async (input: any) => ({
          gateway: 'cashfree',
          gatewayOrderId: `cf_${input.receipt}`,
          raw: { id: `cf_${input.receipt}` },
        })),
        verifySignature: () => true,
        fetchOrderPaymentStatus: async () => ({ status: 'captured' as const, paymentId: 'cf_pay_1' }),
      };

      router.registerAdapters(failingPrimary, healthySecondary);
      const orderRes = await router.createOrder({
        amountInPaise: 25000,
        currency: 'INR',
        receipt: 'rcpt_test_1',
      });

      expect(orderRes.gateway).toBe('cashfree');
      expect(orderRes.gatewayOrderId).toBe('cf_rcpt_test_1');
    });

    it('returns cached Idempotency-Key response on duplicate POST /api/orders', async () => {
      const custToken = makeToken('cust-idem-1', 'customer');
      const idemKey = `idem-${Date.now()}`;
      await redisClient.setex(
        `idem:cust-idem-1:POST:/api/orders/:${idemKey}`,
        3600,
        JSON.stringify({ status: 201, body: { success: true, data: { id: 'ord-cached-1' } } })
      );

      prismaMock.user.findUnique.mockResolvedValue({
        id: 'cust-idem-1',
        role: 'customer',
        is_active: true,
      } as any);

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${custToken}`)
        .set('Idempotency-Key', idemKey)
        .send({});

      expect(res.status).toBe(201);
      expect(res.headers['x-idempotency-hit']).toBe('true');
      expect(res.body.data.id).toBe('ord-cached-1');
    });

    it('reconciles abandoned/failed pending online orders and restores stock + coupon budget', async () => {
      const couponId = `cpn-rec-${Date.now()}`;
      await redisClient.setex(`coupon:budget:${couponId}`, 3600, '0');

      prismaMock.order.findMany.mockResolvedValueOnce([
        {
          id: 'ord-stale-1',
          restaurant_id: 'rest-1',
          coupon_id: couponId,
          status: 'pending',
          payment_method: 'upi',
          payment_status: 'processing',
          razorpay_order_id: null,
          created_at: new Date(Date.now() - 20 * 60 * 1000),
          order_items: [{ menu_item_id: 'item-1', quantity: 2 }],
        },
      ] as any);
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 } as any);
      prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 } as any);

      const summary = await reconcilePendingPaymentsOnce();
      expect(summary.checked).toBe(1);
      expect(summary.abandonedCancelled).toBe(1);
      expect(await redisClient.get(`coupon:budget:${couponId}`)).toBe('1');
    });
  });
});
