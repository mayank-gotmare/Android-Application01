/**
 * Phase 3 — Razorpay Payments, Refunds, Route Settlement & Unified Delivery Lifecycle Tests
 * Covers: S-04, S-08, S-09, S-12, and IST timezone boundaries.
 */
import crypto from 'node:crypto';
import { jest } from '@jest/globals';
import axios from 'axios';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase 3 — Payments, Webhooks, Settlement & Unified Delivery', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;
  let triggerPayoutForAssignment: (id: string, opts?: any) => Promise<any>;
  let releaseOrderTransferIfHeld: (orderId: string) => Promise<any>;
  let indiaDateKey: (date?: Date) => string;

  const originalEnv = {
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID,
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET,
    RAZORPAYX_ACCOUNT_NUMBER: process.env.RAZORPAYX_ACCOUNT_NUMBER,
  };

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
    ({ triggerPayoutForAssignment, releaseOrderTransferIfHeld } = await import('../src/services/payout.service.js'));
    ({ indiaDateKey } = await import('../src/utils/timezone.js'));
  });

  beforeEach(() => {
    process.env.RAZORPAY_KEY_ID = 'rzp_test_key_phase3';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_test_secret_phase3_123456';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_webhook_secret_phase3';
    process.env.RAZORPAYX_ACCOUNT_NUMBER = '2323230011223344';
  });

  afterEach(() => {
    jest.restoreAllMocks();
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

  afterAll(() => {
    process.env.RAZORPAY_KEY_ID = originalEnv.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = originalEnv.RAZORPAY_KEY_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = originalEnv.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAYX_ACCOUNT_NUMBER = originalEnv.RAZORPAYX_ACCOUNT_NUMBER;
  });

  const authFor = (id: string, role: string, phone = '9000000088') => {
    const token = signAuthToken({ id, email: `${role}@phase3.test`, phone });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: `${role}@phase3.test`,
      phone,
      name: `Phase3 ${role}`,
      role,
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  const signRzpPayment = (orderId: string, paymentId: string) =>
    crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET!)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');

  const signWebhook = (rawBody: string) =>
    crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(rawBody)
      .digest('hex');

  describe('S-09: Razorpay verification, webhook races & active kitchen isolation', () => {
    it('rejects tampered Razorpay signatures cleanly via timing-safe comparison', async () => {
      const custToken = authFor('cust-p3-1', 'customer');
      const res = await request(app)
        .post('/api/orders/verify-payment')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          razorpay_order_id: 'order_rzp_1',
          razorpay_payment_id: 'pay_rzp_1',
          razorpay_signature: 'invalid_signature_value',
        });

      expect(res.status).toBe(400);
      expect(prismaMock.order.updateMany).not.toHaveBeenCalled();
    });

    it('atomically confirms a pending online order once and avoids resurrecting cancelled orders', async () => {
      const custToken = authFor('cust-p3-2', 'customer');
      const sig = signRzpPayment('order_rzp_2', 'pay_rzp_2');

      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-p3-2',
        customer_id: 'cust-p3-2',
        restaurant_id: 'rest-p3-1',
        delivery_partner_id: null,
        status: 'pending',
        payment_method: 'upi',
        payment_status: 'processing',
        total_amount: 320,
        created_at: new Date(),
        restaurant: { id: 'rest-p3-1', name: 'Tastifyy Kitchen' },
        customer: { name: 'Asha', phone: '9999999999' },
        order_items: [],
      });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.restaurantPartner.findMany.mockResolvedValue([]);
      prismaMock.deliveryPartner.findMany.mockResolvedValue([]);
      prismaMock.whatsAppNotificationLog.upsert.mockResolvedValue({ id: 'wa-1' });

      const okRes = await request(app)
        .post('/api/orders/verify-payment')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          razorpay_order_id: 'order_rzp_2',
          razorpay_payment_id: 'pay_rzp_2',
          razorpay_signature: sig,
        });

      expect(okRes.status).toBe(200);
      expect(prismaMock.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'ord-p3-2',
            status: 'pending',
            payment_status: { notIn: ['success', 'refunded'] },
          }),
          data: expect.objectContaining({
            status: 'restaurant_confirmed',
            payment_status: 'success',
          }),
        })
      );

      // Cancelled / timed-out order receiving late payment must queue refund instead of resurrecting status
      const lateSig = signRzpPayment('order_rzp_late', 'pay_rzp_late');
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-p3-late',
        customer_id: 'cust-p3-2',
        restaurant_id: 'rest-p3-1',
        status: 'cancelled',
        payment_method: 'upi',
        payment_status: 'processing',
        total_amount: 320,
      });
      prismaMock.order.updateMany
        .mockResolvedValueOnce({ count: 0 }) // atomic status=pending check fails safely
        .mockResolvedValueOnce({ count: 1 }); // marks payment_status='success' while keeping status='cancelled'
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-p3-late',
        status: 'cancelled',
        payment_status: 'processing',
        razorpay_payment_id: 'pay_rzp_late',
        total_amount: 320,
      });

      const lateRes = await request(app)
        .post('/api/orders/verify-payment')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          razorpay_order_id: 'order_rzp_late',
          razorpay_payment_id: 'pay_rzp_late',
          razorpay_signature: lateSig,
        });

      expect(lateRes.status).toBe(409);
      expect(lateRes.body.error.code).toBe('ORDER_ALREADY_CANCELLED');
    });

    it('keeps pending orders retryable on payment.failed webhook and matches transfer.processed by payment ID', async () => {
      const failBody = JSON.stringify({
        event: 'payment.failed',
        payload: { payment: { entity: { id: 'pay_fail_1', order_id: 'order_rzp_fail' } } },
      });
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-fail-1',
        status: 'pending',
        payment_status: 'processing',
      });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });

      const failRes = await request(app)
        .post('/api/payment/webhook')
        .set('x-razorpay-signature', signWebhook(failBody))
        .set('x-razorpay-event-id', 'evt_fail_unique_1')
        .set('Content-Type', 'application/json')
        .send(failBody);

      expect(failRes.status).toBe(200);
      expect(prismaMock.order.update).not.toHaveBeenCalled();
      expect(prismaMock.order.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'ord-fail-1', status: 'pending' }),
          data: { payment_status: 'failed' },
        })
      );

      // Duplicate x-razorpay-event-id is ignored cleanly
      const dupRes = await request(app)
        .post('/api/payment/webhook')
        .set('x-razorpay-signature', signWebhook(failBody))
        .set('x-razorpay-event-id', 'evt_fail_unique_1')
        .set('Content-Type', 'application/json')
        .send(failBody);
      expect(dupRes.status).toBe(200);
      expect(prismaMock.order.updateMany).toHaveBeenCalledTimes(1);

      // transfer.processed resolves order via OR on razorpay_order_id or razorpay_payment_id
      const trfBody = JSON.stringify({
        event: 'transfer.processed',
        payload: { transfer: { entity: { id: 'trf_999', source: 'pay_src_1' } } },
      });
      prismaMock.order.findFirst.mockResolvedValueOnce({ id: 'ord-trf-1', razorpay_payment_id: 'pay_src_1' });
      prismaMock.order.update.mockResolvedValueOnce({ id: 'ord-trf-1', razorpay_transfer_id: 'trf_999' });

      const trfRes = await request(app)
        .post('/api/payment/webhook')
        .set('x-razorpay-signature', signWebhook(trfBody))
        .set('x-razorpay-event-id', 'evt_trf_unique_1')
        .set('Content-Type', 'application/json')
        .send(trfBody);

      expect(trfRes.status).toBe(200);
      expect(prismaMock.order.findFirst).toHaveBeenCalledWith({
        where: {
          OR: [
            { razorpay_order_id: 'pay_src_1' },
            { razorpay_payment_id: 'pay_src_1' },
          ],
        },
      });
      expect(prismaMock.order.update).toHaveBeenCalledWith({
        where: { id: 'ord-trf-1' },
        data: { razorpay_transfer_id: 'trf_999' },
      });
    });

    it('hides unpaid online orders from GET /api/orders/restaurant/active and blocks unpaid restaurant confirm', async () => {
      const restToken = authFor('rest-user-p3', 'restaurant_partner', '9111111122');
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        { id: 'rp-p3', restaurant_id: 'rest-p3', phone: '9111111122', is_active: true, restaurant: { id: 'rest-p3' } },
      ]);
      prismaMock.order.findMany.mockResolvedValueOnce([]);

      const activeRes = await request(app)
        .get('/api/orders/restaurant/active')
        .set('Authorization', `Bearer ${restToken}`);
      expect(activeRes.status).toBe(200);
      expect(prismaMock.order.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ payment_method: 'cod' }, { payment_status: 'success' }],
          }),
        })
      );

      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-unpaid-1',
        restaurant_id: 'rest-p3',
        status: 'pending',
        payment_method: 'upi',
        payment_status: 'processing',
        customer: { name: 'B' },
        order_items: [],
      });
      const confirmRes = await request(app)
        .put('/api/orders/ord-unpaid-1/status')
        .set('Authorization', `Bearer ${restToken}`)
        .send({ status: 'restaurant_confirmed' });

      expect(confirmRes.status).toBe(400);
      expect(confirmRes.body.error.code).toBe('PAYMENT_PENDING');
    });
  });

  describe('S-08 & S-12: Payout null-lock, Route release, real settlements & bank cache reset', () => {
    it('executes payout via payout.service including null payout_status assignments and releases Route hold', async () => {
      const postSpy = jest.spyOn(axios, 'post').mockResolvedValue({ data: { id: 'pout_live_1' } } as any);
      const patchSpy = jest.spyOn(axios, 'patch').mockResolvedValue({ data: { id: 'trf_held_1', on_hold: false } } as any);

      prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
        id: 'da-null-1',
        payout_status: null,
        earning_amount: 35,
        partner: {
          id: 'dp-p3',
          name: 'Rider One',
          phone: '9888888888',
          bank_account_number: '12345678901',
          ifsc_code: 'SBIN0001234',
          razorpay_contact_id: 'cont_1',
          razorpay_fund_account_id: 'fa_1',
        },
      });
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.deliveryAssignment.update.mockResolvedValueOnce({ id: 'da-null-1', payout_status: 'processing' });

      const payoutResult = await triggerPayoutForAssignment('da-null-1');
      expect(payoutResult.ok).toBe(true);
      expect(payoutResult.payout_id).toBe('pout_live_1');
      expect(prismaMock.deliveryAssignment.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'da-null-1',
          OR: [
            { payout_status: null },
            { payout_status: { notIn: ['success', 'processing'] } },
          ],
        },
        data: { payout_status: 'processing' },
      });
      expect(postSpy).toHaveBeenCalledWith(
        'https://api.razorpay.com/v1/payouts',
        expect.objectContaining({ fund_account_id: 'fa_1', amount: 3500 }),
        expect.objectContaining({
          headers: expect.objectContaining({ 'X-Payout-Idempotency': 'payout_assignment_da-null-1' }),
        })
      );

      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-held-1',
        razorpay_transfer_id: 'trf_held_1',
        payment_status: 'success',
      });
      const releaseRes = await releaseOrderTransferIfHeld('ord-held-1');
      expect(releaseRes.released).toBe(true);
      expect(patchSpy).toHaveBeenCalledWith(
        'https://api.razorpay.com/v1/transfers/trf_held_1',
        { on_hold: 0 },
        expect.any(Object)
      );
    });

    it('blocks retrying a processing payout, returns real settlement state in /restaurant/transactions, and resets RazorpayX IDs on bank change', async () => {
      const adminToken = authFor('admin-p3', 'admin');
      prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
        id: 'da-proc-1',
        payout_status: 'processing',
        partner: {},
      });
      const retryProcRes = await request(app)
        .post('/api/admin/payouts/da-proc-1/retry')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(retryProcRes.status).toBe(409);
      expect(retryProcRes.body.error.code).toBe('PAYOUT_IN_PROGRESS');

      const restToken = authFor('rest-tx-p3', 'restaurant_partner', '9111111133');
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
        { id: 'rp-tx', restaurant_id: 'rest-tx', phone: '9111111133', is_active: true, restaurant: { id: 'rest-tx' } },
      ]);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000);
      prismaMock.order.findMany.mockResolvedValueOnce([
        {
          id: 'ord-old-unpaid',
          created_at: thirtyDaysAgo,
          total_amount: 500,
          item_subtotal: 450,
          restaurant_commission: 45,
          restaurant_discount_share: 50,
          restaurant_transfer: 355,
          razorpay_transfer_id: null,
          payment_method: 'cod',
          payment_status: 'success',
          customer: { name: 'Kiran' },
          restaurant: { commission_rate: 10 },
        },
      ]);

      const txRes = await request(app)
        .get('/api/orders/restaurant/transactions')
        .set('Authorization', `Bearer ${restToken}`);
      expect(txRes.status).toBe(200);
      // Old COD order without razorpay_transfer_id must NOT be faked as paid by age > 7 days
      expect(txRes.body.data.transactions[0].is_paid_to_restaurant).toBe(false);
      expect(txRes.body.data.transactions[0].earnings).toBe(355);
      expect(txRes.body.data.pending_payout).toBe(355);

      const riderToken = authFor('rider-bank-p3', 'delivery_partner', '9777777777');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-bank-1',
        user_id: 'rider-bank-p3',
        name: 'Rider Bank',
        phone: '9777777777',
        bank_account_number: '111122223333',
        ifsc_code: 'SBIN0001111',
        upi_id: 'old@upi',
      });
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) =>
        cb({
          user: {
            findUnique: jest.fn<any>().mockResolvedValue({ id: 'rider-bank-p3', phone: '9777777777' }),
            update: jest.fn<any>().mockResolvedValue({}),
          },
          deliveryPartner: {
            update: jest.fn<any>().mockImplementation(async (args: any) => ({ ...args.data })),
          },
        })
      );

      const profileRes = await request(app)
        .put('/api/delivery/profile')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({
          name: 'Rider Bank',
          phone: '9777777777',
          bank_account_number: '999988887777',
          ifsc_code: 'HDFC0000123',
        });

      expect(profileRes.status).toBe(200);
      expect(profileRes.body.data.razorpay_contact_id).toBeNull();
      expect(profileRes.body.data.razorpay_fund_account_id).toBeNull();
    });
  });

  describe('S-04: Delivery state machine, active approval gate, min earnings & IST metrics', () => {
    it('blocks pending delivery partners from claiming orders and preserves offline state on location pings', async () => {
      const pendingRiderToken = authFor('rider-pending-p3', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-pend',
        user_id: 'rider-pending-p3',
        status: 'pending',
        is_online: false,
      });
      const availRes = await request(app)
        .get('/api/delivery/orders/available')
        .set('Authorization', `Bearer ${pendingRiderToken}`);
      expect(availRes.status).toBe(403);
      expect(availRes.body.error.code).toBe('PARTNER_NOT_ACTIVE');

      const offlineRiderToken = authFor('rider-off-p3', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-off',
        user_id: 'rider-off-p3',
        status: 'active',
        is_online: false,
      });
      prismaMock.deliveryPartner.update.mockResolvedValueOnce({ id: 'dp-off', is_online: false });

      const locRes = await request(app)
        .post('/api/delivery/location')
        .set('Authorization', `Bearer ${offlineRiderToken}`)
        .send({ latitude: 21.083, longitude: 79.967 });

      expect(locRes.status).toBe(200);
      expect(prismaMock.deliveryPartner.update).toHaveBeenCalledWith({
        where: { id: 'dp-off' },
        data: { current_latitude: 21.083, current_longitude: 79.967 },
      });
    });

    it('accepts atomically into rider_assigned with minimum base pay and rejects illegal status skips', async () => {
      const riderToken = authFor('rider-act-p3', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValue({
        id: 'dp-act-1',
        user_id: 'rider-act-p3',
        name: 'Active Rider',
        phone: '9666666666',
        status: 'active',
        is_online: true,
        current_latitude: 21.083,
        current_longitude: 79.967,
      });
      prismaMock.order.findFirst.mockResolvedValueOnce(null); // no existing active order
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-free-del-1',
        customer_id: 'cust-1',
        restaurant_id: 'rest-1',
        status: 'ready',
        payment_method: 'cod',
        payment_status: 'pending',
        delivery_fee: 0, // FREE_DELIVERY_ENABLED customer fee
        delivery_partner_id: null,
        restaurant: { latitude: 21.0833, longitude: 79.9667, name: 'Test Kitchen' },
        delivery_address: { latitude: 21.09, longitude: 79.97 },
        customer: { name: 'Customer A', phone: '9111111111' },
      });
      prismaMock.adminConfig.findUnique.mockResolvedValueOnce({ key: 'DELIVERY_BASE_FEE', value: '20' });

      let createdAssignmentData: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) =>
        cb({
          order: {
            updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }),
            findUnique: jest.fn<any>().mockResolvedValue({
              id: 'ord-free-del-1',
              status: 'rider_assigned',
              delivery_partner_id: 'dp-act-1',
              delivery_otp: '5544',
              order_items: [],
            }),
          },
          deliveryAssignment: {
            create: jest.fn<any>().mockImplementation(async (args: any) => {
              createdAssignmentData = args.data;
              return args.data;
            }),
          },
        })
      );

      const acceptRes = await request(app)
        .post('/api/delivery/orders/ord-free-del-1/accept')
        .set('Authorization', `Bearer ${riderToken}`);

      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.data.status).toBe('rider_assigned');
      expect(acceptRes.body.data.delivery_otp).toBeUndefined();
      expect(createdAssignmentData.earning_amount).toBe(20);

      // Illegal state skip: rider_assigned -> delivered (must go through picked_up & out_for_delivery)
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-free-del-1',
        delivery_partner_id: 'dp-act-1',
        status: 'rider_assigned',
        payment_method: 'cod',
        payment_status: 'pending',
      });
      const skipRes = await request(app)
        .patch('/api/delivery/orders/ord-free-del-1/status')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ status: 'delivered', otp: '5544' });

      expect(skipRes.status).toBe(400);
      expect(skipRes.body.error.code).toBe('INVALID_TRANSITION');
    });

    it('includes today (T-0) in Asia/Kolkata inside GET /api/delivery/earnings chartData', async () => {
      const riderToken = authFor('rider-earn-p3', 'delivery_partner');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-earn-1',
        user_id: 'rider-earn-p3',
        status: 'active',
      });
      prismaMock.deliveryAssignment.aggregate.mockResolvedValue({
        _sum: { earning_amount: 120 },
        _count: 4,
      });
      prismaMock.deliveryAssignment.findMany.mockResolvedValueOnce([
        { earning_amount: 30, updated_at: new Date() },
      ]);

      const earnRes = await request(app)
        .get('/api/delivery/earnings')
        .set('Authorization', `Bearer ${riderToken}`);

      expect(earnRes.status).toBe(200);
      const todayKey = indiaDateKey();
      const chartDates = earnRes.body.data.chartData.map((d: any) => d.date);
      expect(chartDates).toContain(todayKey);
      expect(chartDates.length).toBe(7);
      expect(earnRes.body.data.chartData.find((d: any) => d.date === todayKey).earnings).toBe(30);
    });

    it('validates and persists delivery partner latitude/longitude across location, profile, and onboarding', async () => {
      const riderToken = authFor('rider-geo-p3', 'delivery_partner', '9555555555');

      const badLocRes = await request(app)
        .post('/api/delivery/location')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ latitude: 95, longitude: 200 });
      expect(badLocRes.status).toBe(400);
      expect(badLocRes.body.error.code).toBe('VALIDATION_ERROR');

      const badProfRes = await request(app)
        .put('/api/delivery/profile')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ name: 'Geo Rider', phone: '9555555555', latitude: 'not-a-number', longitude: 79.98 });
      expect(badProfRes.status).toBe(400);
      expect(badProfRes.body.error.code).toBe('VALIDATION_ERROR');

      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-geo-1',
        user_id: 'rider-geo-p3',
        name: 'Geo Rider',
        phone: '9555555555',
      });
      let savedProfileData: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) =>
        cb({
          user: {
            findUnique: jest.fn<any>().mockResolvedValue({ id: 'rider-geo-p3', phone: '9555555555' }),
            update: jest.fn<any>().mockResolvedValue({}),
          },
          deliveryPartner: {
            update: jest.fn<any>().mockImplementation(async (args: any) => {
              savedProfileData = args.data;
              return { id: 'dp-geo-1', ...args.data };
            }),
          },
        })
      );

      const okProfRes = await request(app)
        .put('/api/delivery/profile')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ name: 'Geo Rider', phone: '9555555555', latitude: 21.1458, longitude: 79.0882 });
      expect(okProfRes.status).toBe(200);
      expect(savedProfileData.current_latitude).toBe(21.1458);
      expect(savedProfileData.current_longitude).toBe(79.0882);

      prismaMock.deliveryPartner.findFirst.mockResolvedValueOnce({
        id: 'dp-geo-1',
        user_id: 'rider-geo-p3',
      });
      let onboardUpdateData: any = null;
      prismaMock.deliveryPartner.update.mockImplementationOnce(async (args: any) => {
        onboardUpdateData = args.data;
        return { id: 'dp-geo-1', ...args.data };
      });
      const onboardRes = await request(app)
        .post('/api/onboarding/delivery')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({ vehicle_type: 'bike', vehicle_number: 'MH31AB1234', latitude: 21.0833, longitude: 79.9833 });
      expect(onboardRes.status).toBe(200);
      expect(onboardUpdateData.current_latitude).toBe(21.0833);
      expect(onboardUpdateData.current_longitude).toBe(79.9833);
    });

    it('cancels unpaid pending online orders via POST /api/orders/:id/payment-failed without affecting paid orders', async () => {
      const custToken = authFor('cust-payfail-p3', 'customer', '9444444444');

      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-unpaid-1',
        customer_id: 'cust-payfail-p3',
        status: 'pending',
        payment_method: 'card',
        payment_status: 'processing',
        order_items: [{ menu_item_id: 'item-1', quantity: 2 }],
      });
      const stockInc = jest.fn<any>().mockResolvedValue({});
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) =>
        cb({
          order: { updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }) },
          menuItem: { updateMany: stockInc },
        })
      );

      const failRes = await request(app)
        .post('/api/orders/ord-unpaid-1/payment-failed')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ reason: 'User dismissed UPI checkout' });
      expect(failRes.status).toBe(200);
      expect(failRes.body.data).toEqual({ id: 'ord-unpaid-1', status: 'cancelled', payment_status: 'failed' });
      expect(stockInc).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'item-1', stock_quantity: { not: null } },
          data: { stock_quantity: { increment: 2 } },
        })
      );

      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-already-paid',
        customer_id: 'cust-payfail-p3',
        status: 'restaurant_confirmed',
        payment_method: 'upi',
        payment_status: 'success',
        order_items: [],
      });
      const paidGuardRes = await request(app)
        .post('/api/orders/ord-already-paid/payment-failed')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ reason: 'Should not cancel paid order' });
      expect(paidGuardRes.status).toBe(409);
      expect(paidGuardRes.body.error.code).toBe('ALREADY_PAID_OR_COD');
    });
  });
});
