import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from './__mocks__/prisma.js';

const { default: app } = await import('../src/index.js');
const { redisClient } = await import('../src/utils/redis.js');
const { transitionOrderStatus } = await import('../src/services/orderStateMachine.service.js');
const { triggerIvrVoiceFallback, dispatchPosWebhook } = await import('../src/jobs/delayQueue.js');
const {
  isWithinQuietHours,
  dispatchNotificationWithFallback,
} = await import('../src/services/notification.service.js');

function makeToken(id: string, role: string) {
  return jwt.sign({ id, role, jti: `jti-${id}-${Date.now()}` }, process.env.JWT_SECRET!, { expiresIn: '15m' });
}

describe('Phase 4 — Order Lifecycle, Kitchen Display & Multi-Channel Notifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });

  describe('4.1 Optimistic-Locked State Machine, Delay Queue, Busy Mode & POS Webhooks', () => {
    it('allows first transition and returns 409 CONCURRENT_MODIFICATION on stale version race', async () => {
      const order = {
        id: 'ord-p4-race',
        customer_id: 'cust-1',
        restaurant_id: 'rest-1',
        status: 'pending',
        payment_method: 'cod',
        payment_status: 'pending',
        version: 1,
      };

      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 } as any);
      prismaMock.order.findUnique.mockResolvedValueOnce({
        ...order,
        status: 'restaurant_confirmed',
        version: 2,
      } as any);
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'ob-p4-1' } as any);

      const updated = await transitionOrderStatus({
        order,
        toStatus: 'restaurant_confirmed',
        actorId: 'partner-1',
        actorRole: 'restaurant_partner',
      });
      expect(updated.status).toBe('restaurant_confirmed');
      expect(updated.version).toBe(2);

      // Concurrent cancel arriving with stale version 1 fails with 409 CONCURRENT_MODIFICATION
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 0 } as any);
      await expect(
        transitionOrderStatus({
          order,
          toStatus: 'cancelled',
          actorId: 'cust-1',
          actorRole: 'customer',
          expectedVersion: 1,
        })
      ).rejects.toMatchObject({ status: 409, code: 'CONCURRENT_MODIFICATION' });
    });

    it('returns HTTP 409 from PUT /api/orders/:id/status on concurrent modification', async () => {
      const partnerToken = makeToken('partner-p4-1', 'restaurant_partner');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'partner-p4-1',
        role: 'restaurant_partner',
        is_active: true,
        phone: '9888888888',
        email: 'kds@test.com',
      } as any);
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        {
          user_id: 'partner-p4-1',
          restaurant_id: 'rest-p4-1',
          phone: '9888888888',
          email: 'kds@test.com',
          is_active: true,
          restaurant: { id: 'rest-p4-1' },
        },
      ] as any);
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-p4-http',
        customer_id: 'cust-1',
        restaurant_id: 'rest-p4-1',
        status: 'pending',
        payment_method: 'cod',
        payment_status: 'pending',
        version: 2,
        order_items: [],
      } as any);
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 0 } as any);

      const res = await request(app)
        .put('/api/orders/ord-p4-http/status')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send({ status: 'restaurant_confirmed', version: 1 });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('CONCURRENT_MODIFICATION');
    });

    it('triggers IVR voice fallback only when order is still pending', async () => {
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-ivr-1',
        restaurant_id: 'rest-1',
        status: 'pending',
        restaurant: { id: 'rest-1', name: 'Spice Hub', phone: '+919999999999' },
      } as any);
      const res1 = await triggerIvrVoiceFallback('ord-ivr-1');
      expect(res1.triggered).toBe(true);

      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-ivr-2',
        restaurant_id: 'rest-1',
        status: 'restaurant_confirmed',
        restaurant: { id: 'rest-1', name: 'Spice Hub', phone: '+919999999999' },
      } as any);
      const res2 = await triggerIvrVoiceFallback('ord-ivr-2');
      expect(res2.triggered).toBe(false);
      expect(res2.reason).toBe('already_restaurant_confirmed');
    });

    it('updates busy_mode via PATCH /api/profile/busy-mode and syncs Redis live flags', async () => {
      const partnerToken = makeToken('partner-busy-1', 'restaurant_partner');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'partner-busy-1',
        role: 'restaurant_partner',
        is_active: true,
        phone: '9777777777',
        email: 'busy@test.com',
      } as any);
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        {
          user_id: 'partner-busy-1',
          restaurant_id: 'rest-busy-1',
          phone: '9777777777',
          email: 'busy@test.com',
          is_active: true,
          restaurant: { id: 'rest-busy-1' },
        },
      ] as any);
      prismaMock.restaurant.update.mockResolvedValueOnce({
        id: 'rest-busy-1',
        is_open: true,
        busy_mode: true,
        avg_preparation_time_mins: 35,
      } as any);
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'ob-busy' } as any);

      const res = await request(app)
        .patch('/api/profile/busy-mode')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send({ busy_mode: true, prep_time_override_mins: 35 });

      expect(res.status).toBe(200);
      expect(res.body.data.busy_mode).toBe(true);
      const cachedLive = await redisClient.get('rest:live:rest-busy-1');
      expect(cachedLive).toBeTruthy();
      expect(JSON.parse(cachedLive!).busy_mode).toBe(true);
    });

    it('flags out-of-stock order item via POST /api/orders/:id/items/:itemId/out-of-stock', async () => {
      const partnerToken = makeToken('partner-oos-1', 'restaurant_partner');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'partner-oos-1',
        role: 'restaurant_partner',
        is_active: true,
        phone: '9666666666',
        email: 'oos@test.com',
      } as any);
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        {
          user_id: 'partner-oos-1',
          restaurant_id: 'rest-oos-1',
          phone: '9666666666',
          email: 'oos@test.com',
          is_active: true,
          restaurant: { id: 'rest-oos-1' },
        },
      ] as any);
      prismaMock.order.findFirst.mockResolvedValueOnce({
        id: 'ord-oos-1',
        customer_id: 'cust-oos-1',
        restaurant_id: 'rest-oos-1',
        order_items: [{ id: 'oi-1', menu_item_id: 'item-oos-1', name_snapshot: 'Gulab Jamun' }],
      } as any);
      prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 } as any);

      const res = await request(app)
        .post('/api/orders/ord-oos-1/items/item-oos-1/out-of-stock')
        .set('Authorization', `Bearer ${partnerToken}`)
        .send({ action: 'substitution_or_partial_refund' });

      expect(res.status).toBe(200);
      expect(res.body.data.menuItemId).toBe('item-oos-1');
    });

    it('signs POS webhook requests when pos_webhook_url is configured', async () => {
      const originalFetch = global.fetch;
      const mockFetch = jest.fn(async () => ({ ok: true, status: 200 } as any));
      (global as any).fetch = mockFetch;

      try {
        prismaMock.restaurant.findUnique.mockResolvedValueOnce({
          pos_webhook_url: 'https://pos.example.com/webhook',
        } as any);
        const res = await dispatchPosWebhook('rest-pos-1', 'order.placed', { orderId: 'ord-1' });
        expect(res.sent).toBe(true);
        expect(mockFetch).toHaveBeenCalledWith(
          'https://pos.example.com/webhook',
          expect.objectContaining({
            method: 'POST',
            headers: expect.objectContaining({
              'X-Tastifyy-Event': 'order.placed',
              'X-Tastifyy-Signature': expect.any(String),
            }),
          })
        );
      } finally {
        global.fetch = originalFetch;
      }
    });
  });

  describe('4.2 Multi-Channel Notification Engine (Priority, Quiet Hours, Dedupe & SMS Fallback)', () => {
    it('evaluates overnight and daytime quiet hours accurately', () => {
      const lateNight = new Date('2026-12-16T23:30:00');
      const earlyMorning = new Date('2026-12-16T06:15:00');
      const afternoon = new Date('2026-12-16T14:00:00');

      expect(isWithinQuietHours('22:00', '07:00', lateNight)).toBe(true);
      expect(isWithinQuietHours('22:00', '07:00', earlyMorning)).toBe(true);
      expect(isWithinQuietHours('22:00', '07:00', afternoon)).toBe(false);
    });

    it('deduplicates repeated eventId and falls back to SMS on transactional push failure', async () => {
      const eventId = `evt-p4-${Date.now()}`;
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'cust-notif-1',
        fcm_token: null,
        phone: '+919111111111',
      } as any);

      const smsMock = jest.fn(async () => true);
      const first = await dispatchNotificationWithFallback({
        userId: 'cust-notif-1',
        userRole: 'customer',
        eventId,
        priority: 'transactional',
        title: 'Order Confirmed',
        body: 'Your order is being prepared',
        smsFallback: smsMock,
      });

      expect(first.delivered).toBe(true);
      expect(first.channel).toBe('sms_fallback');
      expect(smsMock).toHaveBeenCalledTimes(1);

      // Replay with same eventId is deduped cleanly
      const replay = await dispatchNotificationWithFallback({
        userId: 'cust-notif-1',
        userRole: 'customer',
        eventId,
        priority: 'transactional',
        title: 'Order Confirmed',
        body: 'Your order is being prepared',
        smsFallback: smsMock,
      });

      expect(replay.delivered).toBe(false);
      expect(replay.skippedReason).toBe('duplicate_event');
      expect(smsMock).toHaveBeenCalledTimes(1);
    });
  });
});
