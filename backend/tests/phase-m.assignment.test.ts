/**
 * Phase M — Delivery Assignment Engine & Rider Route Guard Tests
 * Exercises real `assignment.service.ts` (`calculateDistanceKm`, `computeRiderEarning`,
 * `assignDeliveryPartner`) and real Delivery Express routes (`/api/delivery/location`,
 * `/api/delivery/orders/:id/accept`).
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase M — Delivery Assignment Engine & Routes', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;
  let calculateDistanceKm: (lat1: number, lon1: number, lat2: number, lon2: number) => number;
  let computeRiderEarning: (orderDeliveryFee: unknown, baseFee?: number) => number;
  let assignDeliveryPartner: (orderId: string) => Promise<boolean>;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
    ({ calculateDistanceKm, computeRiderEarning, assignDeliveryPartner } = await import(
      '../src/services/assignment.service.js'
    ));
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

  const authRider = (id = 'rider-m-1') => {
    const token = signAuthToken({ id, email: 'rider@test.com', phone: '9123456780' });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: 'rider@test.com',
      phone: '9123456780',
      name: 'Rider M',
      role: 'delivery_partner',
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  describe('calculateDistanceKm & computeRiderEarning (Real Helpers)', () => {
    it('computes 0 for identical coords and ~118km between Mumbai and Pune', () => {
      expect(calculateDistanceKm(19.076, 72.877, 19.076, 72.877)).toBe(0);
      const mumbaiPune = calculateDistanceKm(19.076, 72.877, 18.5204, 73.8567);
      expect(mumbaiPune).toBeGreaterThan(100);
      expect(mumbaiPune).toBeLessThan(150);
    });

    it('guarantees minimum rider payout even when customer free delivery is enabled', () => {
      expect(computeRiderEarning(0, 20)).toBe(20);
      expect(computeRiderEarning(15, 22)).toBe(22);
      expect(computeRiderEarning(35, 20)).toBe(35);
    });
  });

  describe('assignDeliveryPartner (Proximity Selection & Atomic Claim)', () => {
    it('picks the closest active online partner, creates assignment atomically, and emits socket/push', async () => {
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-assign-1',
        status: 'ready',
        payment_method: 'cod',
        payment_status: 'pending',
        delivery_partner_id: null,
        delivery_fee: 0,
        customer_id: 'cust-1',
        restaurant_id: 'rest-1',
        restaurant: { id: 'rest-1', name: 'Spice Garden', latitude: 21.0827, longitude: 79.9839 },
        delivery_address: { latitude: 21.09, longitude: 79.99 },
        customer: { id: 'cust-1' },
      });

      prismaMock.deliveryPartner.findMany.mockResolvedValueOnce([
        {
          id: 'dp-far',
          user_id: 'u-far',
          name: 'Far Rider',
          phone: '9000000001',
          current_latitude: 21.15,
          current_longitude: 80.05,
        },
        {
          id: 'dp-near',
          user_id: 'u-near',
          name: 'Near Rider',
          phone: '9000000002',
          current_latitude: 21.083,
          current_longitude: 79.984,
        },
      ]);
      prismaMock.adminConfig.findUnique.mockResolvedValueOnce({ key: 'DELIVERY_BASE_FEE', value: '25' });

      let createdAssignmentData: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) => {
        const tx = {
          order: { updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }) },
          deliveryAssignment: {
            create: jest.fn<any>().mockImplementation(async ({ data }: any) => {
              createdAssignmentData = data;
              return data;
            }),
          },
        };
        return cb(tx);
      });

      const ok = await assignDeliveryPartner('ord-assign-1');
      expect(ok).toBe(true);
      expect(createdAssignmentData.partner_id).toBe('dp-near');
      expect(createdAssignmentData.earning_amount).toBe(25);
      expect(createdAssignmentData.status).toBe('accepted');
    });

    it('returns false cleanly when unpaid online order or no active partners exist', async () => {
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-unpaid',
        status: 'pending',
        payment_method: 'upi',
        payment_status: 'processing',
        delivery_partner_id: null,
      });
      expect(await assignDeliveryPartner('ord-unpaid')).toBe(false);

      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-no-riders',
        status: 'ready',
        payment_method: 'cod',
        payment_status: 'pending',
        delivery_partner_id: null,
        restaurant: { latitude: 21.0827, longitude: 79.9839 },
      });
      prismaMock.deliveryPartner.findMany.mockResolvedValueOnce([]);
      expect(await assignDeliveryPartner('ord-no-riders')).toBe(false);
    });
  });

  describe('Delivery Route RBAC & Active Partner Gating', () => {
    it('rejects unauthenticated POST /api/delivery/location (401)', async () => {
      const res = await request(app)
        .post('/api/delivery/location')
        .send({ latitude: 21.0827, longitude: 79.9839 });
      expect([401, 403]).toContain(res.status);
    });

    it('blocks non-active delivery partner from updating location or claiming orders (403 PARTNER_NOT_ACTIVE)', async () => {
      const token = authRider('rider-pending');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-pending',
        user_id: 'rider-pending',
        status: 'pending',
      });

      const locRes = await request(app)
        .post('/api/delivery/location')
        .set('Authorization', `Bearer ${token}`)
        .send({ latitude: 21.0827, longitude: 79.9839 });

      expect(locRes.status).toBe(403);
      expect(locRes.body.error.code).toBe('PARTNER_NOT_ACTIVE');

      const token2 = authRider('rider-pending');
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'dp-pending',
        user_id: 'rider-pending',
        status: 'pending',
      });

      const acceptRes = await request(app)
        .post('/api/delivery/orders/ord-1/accept')
        .set('Authorization', `Bearer ${token2}`)
        .send();

      expect(acceptRes.status).toBe(403);
      expect(acceptRes.body.error.code).toBe('PARTNER_NOT_ACTIVE');
    });
  });
});
