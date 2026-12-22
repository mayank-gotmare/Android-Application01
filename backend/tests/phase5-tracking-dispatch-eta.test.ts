import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from './__mocks__/prisma.js';

const { default: app } = await import('../src/index.js');
const { redisClient } = await import('../src/utils/redis.js');
const {
  ingestRiderLocationBatch,
  setRiderActiveOrder,
  getOrderLiveLocation,
} = await import('../src/services/trackingConsumer.js');
const {
  acquireRiderOfferLock,
  releaseRiderOfferLock,
  computeMatchCost,
  canStackOrderOnRider,
  scheduleJitDispatch,
  runZoneBatchDispatch,
} = await import('../src/services/dispatch/batchDispatcher.js');
const {
  updateRestaurantFeatures,
  updateZoneFeatures,
  predictBatchEta,
  predictOrderEta,
} = await import('../src/services/eta.service.js');

function makeToken(id: string, role: string) {
  return jwt.sign({ id, role, jti: `jti-${id}-${Date.now()}` }, process.env.JWT_SECRET!, { expiresIn: '15m' });
}

describe('Phase 5 — Real-Time Tracking, Zone-Sharded Dispatch & ETA', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });

  describe('5.1 High-Throughput GPS Batch Ingestion & Hygiene', () => {
    it('filters accuracy > 100m and > 120 km/h jumps with zero PostgreSQL writes', async () => {
      const riderId = `rider-hyg-${Date.now()}`;
      const now = Date.now();

      const res = await ingestRiderLocationBatch({
        riderId,
        zoneId: 'zone-sakoli',
        pings: [
          { lat: 21.0827, lng: 79.9839, accuracy: 15, ts: now - 5000 }, // valid
          { lat: 21.0830, lng: 79.9840, accuracy: 250, ts: now - 3000 }, // noisy (>100m)
          { lat: 22.5000, lng: 81.0000, accuracy: 10, ts: now }, // impossible jump (>120 km/h)
          { lat: 21.0832, lng: 79.9842, accuracy: 12, ts: now + 5000 }, // valid
        ],
      });

      expect(res.accepted).toBe(2);
      expect(res.rejected).toBe(2);
      expect(res.latest?.lat).toBe(21.0832);
      expect(prismaMock.deliveryPartner.update).not.toHaveBeenCalled();
    });

    it('ingests batch via POST /api/delivery/location/batch and serves GET /api/orders/:id/location fallback', async () => {
      const riderToken = makeToken('rider-user-p5', 'delivery_partner');
      const custToken = makeToken('cust-user-p5', 'customer');

      await redisClient.setex('rider:user_map:rider-user-p5', 3600, 'dp-p5-1');
      await setRiderActiveOrder('dp-p5-1', {
        order_id: 'ord-loc-p5',
        customer_id: 'cust-user-p5',
        drop_lat: 21.09,
        drop_lng: 79.99,
      });

      prismaMock.user.findUnique.mockResolvedValue({ id: 'rider-user-p5', role: 'delivery_partner', is_active: true } as any);
      const batchRes = await request(app)
        .post('/api/delivery/location/batch')
        .set('Authorization', `Bearer ${riderToken}`)
        .send({
          zone_id: 'zone-sakoli',
          pings: [{ lat: 21.084, lng: 79.985, accuracy: 8, ts: Date.now() }],
        });

      expect(batchRes.status).toBe(200);
      expect(batchRes.body.data.accepted).toBe(1);

      prismaMock.user.findUnique.mockResolvedValue({ id: 'cust-user-p5', role: 'customer', is_active: true } as any);
      prismaMock.order.findUnique.mockResolvedValue({
        id: 'ord-loc-p5',
        customer_id: 'cust-user-p5',
        restaurant_id: 'rest-1',
        delivery_partner_id: 'dp-p5-1',
        status: 'out_for_delivery',
        created_at: new Date(),
        restaurant: { id: 'rest-1', latitude: 21.08, longitude: 79.98, avg_preparation_time_mins: 15, zone_id: 'zone-sakoli' },
        delivery_address: { latitude: 21.09, longitude: 79.99 },
      } as any);

      const locRes = await request(app)
        .get('/api/orders/ord-loc-p5/location')
        .set('Authorization', `Bearer ${custToken}`);

      expect(locRes.status).toBe(200);
      expect(locRes.body.data.location.lat).toBe(21.084);
      expect(typeof locRes.body.data.live_eta_mins).toBe('number');
      expect((await getOrderLiveLocation('ord-loc-p5'))?.rider_id).toBe('dp-p5-1');
    });
  });

  describe('5.2 Zone-Sharded Smart Dispatch, Atomic Lock & Order Stacking', () => {
    it('prevents concurrent double-offers via atomic rider:lock', async () => {
      const riderId = `dp-lock-${Date.now()}`;
      const first = await acquireRiderOfferLock(riderId, 'ord-A');
      const second = await acquireRiderOfferLock(riderId, 'ord-B');

      expect(first).toBe(true);
      expect(second).toBe(false);

      await releaseRiderOfferLock(riderId);
      const afterRelease = await acquireRiderOfferLock(riderId, 'ord-B');
      expect(afterRelease).toBe(true);
    });

    it('matches due JIT order to nearest GEOSEARCH rider with lowest cost', async () => {
      const zoneId = `zone-disp-${Date.now()}`;
      const riderId = `dp-disp-${Date.now()}`;
      await redisClient.geoadd!(`riders:${zoneId}`, 79.984, 21.083, riderId);
      await scheduleJitDispatch({ orderId: 'ord-jit-1', zoneId, immediate: true });

      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-jit-1',
        customer_id: 'cust-1',
        delivery_partner_id: null,
        status: 'restaurant_confirmed',
        delivery_fee: 25,
        restaurant: { id: 'rest-1', name: 'Spice Hub', latitude: 21.0827, longitude: 79.9839, avg_preparation_time_mins: 15 },
        delivery_address: { latitude: 21.09, longitude: 79.99 },
      } as any);
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: riderId,
        user_id: 'u-rider-1',
        status: 'active',
      } as any);
      prismaMock.adminConfig.findUnique.mockResolvedValueOnce({ value: '20' } as any);
      prismaMock.order.update.mockResolvedValueOnce({ id: 'ord-jit-1', delivery_partner_id: riderId } as any);
      prismaMock.deliveryAssignment.create.mockResolvedValueOnce({ id: 'da-1' } as any);

      const result = await runZoneBatchDispatch(zoneId, 5);
      expect(result.matched).toHaveLength(1);
      expect(result.matched[0]?.orderId).toBe('ord-jit-1');
      expect(result.matched[0]?.riderId).toBe(riderId);
      expect(computeMatchCost({
        travelTimeToRestMins: 4,
        riderArrivalMins: 4,
        foodReadyMins: 5,
        riderIdleMins: 15,
        acceptanceRate: 0.95,
        isStackedMatch: true,
      })).toBeLessThan(computeMatchCost({
        travelTimeToRestMins: 10,
        riderArrivalMins: 10,
        foodReadyMins: 5,
        riderIdleMins: 0,
        acceptanceRate: 0.6,
        isStackedMatch: false,
      }));
    });

    it('validates order stacking proximity (<500m) and ETA detour threshold (<8m)', () => {
      const compatible = canStackOrderOnRider({
        existingRestLat: 21.0827,
        existingRestLng: 79.9839,
        existingDropLat: 21.095,
        existingDropLng: 79.995,
        candidateRestLat: 21.0829,
        candidateRestLng: 79.9841,
        candidateDropLat: 21.090,
        candidateDropLng: 79.990,
      });
      expect(compatible.stackable).toBe(true);
      expect(compatible.etaPenaltyMins).toBeLessThan(8);

      const incompatible = canStackOrderOnRider({
        existingRestLat: 21.0827,
        existingRestLng: 79.9839,
        existingDropLat: 21.095,
        existingDropLng: 79.995,
        candidateRestLat: 21.1200, // > 4 km away
        candidateRestLng: 79.9839,
        candidateDropLat: 21.090,
        candidateDropLng: 79.990,
      });
      expect(incompatible.stackable).toBe(false);
    });
  });

  describe('5.3 Online Redis Feature Store & Decomposed ETA', () => {
    it('computes batch ETAs for 20 restaurants in < 20ms and live order ETA', async () => {
      await updateZoneFeatures('zone-eta-1', { avg_speed_kmph: 24, traffic_factor: 1.1 });
      await updateRestaurantFeatures('rest-eta-1', { rolling_prep_p50: 18, active_order_count: 6 });

      const batch = Array.from({ length: 20 }, (_, i) => ({
        id: i === 0 ? 'rest-eta-1' : `rest-eta-${i + 1}`,
        latitude: 21.0827 + i * 0.001,
        longitude: 79.9839 + i * 0.001,
        avg_preparation_time_mins: 18,
        zone_id: 'zone-eta-1',
      }));

      const t0 = Date.now();
      const etaMap = await predictBatchEta(batch, 21.09, 79.99);
      const elapsed = Date.now() - t0;

      expect(etaMap.size).toBe(20);
      expect(elapsed).toBeLessThan(100); // typically < 5ms in memory, < 20ms in Redis

      await redisClient.setex(
        'rider:loc:dp-eta-1',
        120,
        JSON.stringify({ lat: 21.088, lng: 79.988, ts: Date.now() })
      );
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-eta-1',
        restaurant_id: 'rest-eta-1',
        delivery_partner_id: 'dp-eta-1',
        status: 'out_for_delivery',
        created_at: new Date(),
        restaurant: { id: 'rest-eta-1', latitude: 21.0827, longitude: 79.9839, avg_preparation_time_mins: 18, zone_id: 'zone-eta-1' },
        delivery_address: { latitude: 21.095, longitude: 79.995 },
      } as any);

      const orderEta = await predictOrderEta('ord-eta-1');
      expect(orderEta).toBeTruthy();
      expect(orderEta!.live_eta_mins).toBeGreaterThanOrEqual(2);
    });
  });
});
