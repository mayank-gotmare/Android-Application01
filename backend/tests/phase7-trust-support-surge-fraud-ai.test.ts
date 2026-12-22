import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from './__mocks__/prisma.js';

const { default: app } = await import('../src/index.js');
const { moderateReviewContent, computeBayesianAverage } = await import('../src/services/reviewModeration.service.js');
const { evaluateSupportTicketAutoResolution } = await import('../src/services/supportBot.service.js');
const { computeZoneSurgeState, getZoneSurgeState } = await import('../src/services/surge.service.js');
const { scoreCheckoutRisk } = await import('../src/services/fraud.service.js');
const { invalidateConfigCache } = await import('../src/utils/configCache.js');

function makeToken(id: string, role: string) {
  return jwt.sign({ id, role, jti: `jti-${id}-${Date.now()}` }, process.env.JWT_SECRET!, { expiresIn: '15m' });
}

describe('Phase 7 — Trust, Support Bot, Surge, Load Shedding, Fraud & A/B Telemetry', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await invalidateConfigCache();
  });

  describe('7.1 Review Moderation & Bayesian Aggregation', () => {
    it('quarantines spam/link reviews on POST /api/reviews and computes Bayesian average', async () => {
      const custToken = makeToken('cust-rev-1', 'customer');
      prismaMock.user.findUnique.mockResolvedValue({ id: 'cust-rev-1', role: 'customer', is_active: true } as any);
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-rev-1',
        customer_id: 'cust-rev-1',
        restaurant_id: 'rest-rev-1',
        status: 'delivered',
      } as any);
      prismaMock.rating.findUnique.mockResolvedValueOnce(null);

      const spamRes = await request(app)
        .post('/api/reviews')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          order_id: 'ord-rev-1',
          food_rating: 1,
          restaurant_rating: 1,
          review_text: 'Visit http://spam-promo.example for free money',
        });

      expect(spamRes.status).toBe(202);
      expect(spamRes.body.moderation_status).toBe('QUARANTINED');
      expect(prismaMock.rating.create).not.toHaveBeenCalled();

      expect(moderateReviewContent('Great biryani and fast delivery!').status).toBe('PUBLISHED');
      const lowCount = computeBayesianAverage({ ratingSum: 5, ratingCount: 1 });
      const highCount = computeBayesianAverage({ ratingSum: 460, ratingCount: 100 });
      expect(highCount).toBeGreaterThan(lowCount);
    });
  });

  describe('7.2 Support Bot & Masked Call Bridge', () => {
    it('auto-resolves eligible missing_item ticket via Support Bot', async () => {
      const custToken = makeToken('cust-sup-1', 'customer');
      prismaMock.user.findUnique.mockResolvedValue({ id: 'cust-sup-1', role: 'customer', is_active: true } as any);
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-sup-1',
        customer_id: 'cust-sup-1',
        total_amount: 320,
      } as any);
      prismaMock.supportTicket.create.mockImplementation(async ({ data }: any) => ({
        id: 'tkt-1',
        ...data,
      }));

      const res = await request(app)
        .post('/api/support')
        .set('Authorization', `Bearer ${custToken}`)
        .send({
          order_id: 'ord-sup-1',
          category: 'missing_item',
          description: 'Raita was missing from biryani combo',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('resolved');
      expect(res.body.bot_resolution.autoResolved).toBe(true);
      expect(
        evaluateSupportTicketAutoResolution({
          customerId: 'c1',
          category: 'missing_item',
          orderTotal: 320,
          fraudRiskScore: 80,
        }).escalateToAgent
      ).toBe(true);
    });

    it('creates masked call bridge without returning personal phone numbers', async () => {
      const custToken = makeToken('cust-call-1', 'customer');
      prismaMock.user.findUnique.mockResolvedValue({ id: 'cust-call-1', role: 'customer', is_active: true } as any);
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-call-1',
        customer_id: 'cust-call-1',
        restaurant_id: 'rest-1',
        delivery_partner_id: 'dp-1',
      } as any);

      const res = await request(app)
        .post('/api/calls/bridge')
        .set('Authorization', `Bearer ${custToken}`)
        .send({ order_id: 'ord-call-1', target_role: 'rider' });

      expect(res.status).toBe(200);
      expect(res.body.data.masked).toBe(true);
      expect(res.body.data.virtual_number).toBeTruthy();
    });
  });

  describe('7.3 Dynamic Surge & Priority Load Shedding', () => {
    it('computes zone surge state and sheds non-critical routes when SHED_RECOMMENDATIONS is active', async () => {
      const surge = await computeZoneSurgeState({
        zoneId: 'zone-sakoli',
        activeOrders: 30,
        onlineRiders: 10,
      });
      expect(surge.demand_supply_ratio).toBe(3);
      expect(surge.surge_fee).toBe(30);
      expect(surge.kitchen_throttle).toBe(true);
      expect((await getZoneSurgeState('zone-sakoli'))?.surge_fee).toBe(30);

      await invalidateConfigCache({ SHED_RECOMMENDATIONS: 'true' });
      const shedRes = await request(app)
        .post('/api/events/track')
        .send({ event_type: 'impression', restaurant_id: 'rest-1' });
      expect(shedRes.status).toBe(503);
      expect(shedRes.body.error.code).toBe('LOAD_SHEDDED');
    });
  });

  describe('7.4 Real-Time Fraud & Abuse Detection', () => {
    it('blocks multi-account coupon reuse on the same device in < 50ms', async () => {
      const devId = `dev-fraud-${Date.now()}`;
      const coupon = `WELCOME50_${Date.now()}`;

      const first = await scoreCheckoutRisk({
        userId: 'user-a',
        deviceId: devId,
        couponCode: coupon,
        paymentMethod: 'upi',
        orderTotal: 250,
      });
      expect(first.blockCoupon).toBe(false);
      expect(first.latencyMs).toBeLessThan(50);

      const second = await scoreCheckoutRisk({
        userId: 'user-b',
        deviceId: devId,
        couponCode: coupon,
        paymentMethod: 'cod',
        orderTotal: 3500,
      });
      expect(second.blockCoupon).toBe(true);
      expect(second.disableCod).toBe(true);
      expect(second.latencyMs).toBeLessThan(50);
    });
  });

  describe('7.5 A/B Experiment Telemetry', () => {
    it('records impression/click telemetry and exposes summary', async () => {
      await invalidateConfigCache({ SHED_RECOMMENDATIONS: 'false' });

      const trackRes = await request(app)
        .post('/api/events/track')
        .send({ event_type: 'impression', restaurant_id: 'rest-1', variant: 'ltr_personalized' });

      expect(trackRes.status).toBe(202);
      expect(trackRes.body.data.variant).toBe('ltr_personalized');

      const summaryRes = await request(app).get('/api/events/ab-summary');
      expect(summaryRes.status).toBe(200);
      expect(summaryRes.body.data.ltr_personalized.impression).toBeGreaterThanOrEqual(1);
    });
  });
});
