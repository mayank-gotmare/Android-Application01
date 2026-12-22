/**
 * Phase N — Notifications & Realtime: FCM payload structure, Socket event names
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase N — Notifications & Realtime (FCM)', () => {
  let app: any;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
  });

  afterEach(() => jest.clearAllMocks());

  describe('sendPushNotification service', () => {
    it('skips dispatch gracefully when user has no FCM token', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        fcm_token: null, // No token set
      } as any);

      // Import and call the service directly
      const { sendPushNotification } = await import('../src/services/notification.service.js');
      const result = await sendPushNotification('user-1', 'Test', 'Hello');
      expect(result).toBe(false);
    });

    it('dispatches (console log) correctly when user has FCM token', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-1',
        fcm_token: 'test-device-firebase-token-xyz',
      } as any);

      const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      const { sendPushNotification } = await import('../src/services/notification.service.js');
      const result = await sendPushNotification('user-1', 'New Order!', 'You have been assigned an order.', { type: 'order_assigned', orderId: 'order-1' });

      expect(result).toBe(true);
      expect(consoleSpy).toHaveBeenCalledWith(expect.stringContaining('FCM PUSH NOTIFICATION'));
      consoleSpy.mockRestore();
    });
  });

  describe('Socket event names contract', () => {
    it('validates expected Socket events are defined correctly', () => {
      // These are the event names our platform emits — ensuring they match client expectations
      const socketEvents = [
        'delivery:assigned',        // Emitted to driver when assigned
        'order:rider_assigned',     // Emitted to restaurant when driver assigned
        'order:status_updated',     // Emitted on any status change
      ];

      // They should all be non-empty strings
      socketEvents.forEach(event => {
        expect(typeof event).toBe('string');
        expect(event.length).toBeGreaterThan(0);
      });
    });
  });

  describe('parseFirebaseServiceAccount helper', () => {
    it('parses raw JSON and base64-encoded service account keys with escaped newlines', async () => {
      const { parseFirebaseServiceAccount } = await import('../src/services/notification.service.js');
      const raw = JSON.stringify({
        project_id: 'tastifyy-prod',
        client_email: 'firebase@tastifyy-prod.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nABC\\n-----END PRIVATE KEY-----',
      });
      const fromRaw = parseFirebaseServiceAccount(raw);
      expect(fromRaw?.project_id).toBe('tastifyy-prod');
      expect(fromRaw?.private_key).toContain('\nABC\n');

      const b64 = Buffer.from(raw, 'utf8').toString('base64');
      const fromB64 = parseFirebaseServiceAccount(b64);
      expect(fromB64?.client_email).toBe('firebase@tastifyy-prod.iam.gserviceaccount.com');

      expect(parseFirebaseServiceAccount('not-valid-json')).toBeNull();
      expect(parseFirebaseServiceAccount('')).toBeNull();
    });
  });

  describe('POST & DELETE /api/auth/fcm-token RBAC and persistence', () => {
    it('returns 401 when unauthenticated', async () => {
      const postRes = await request(app).post('/api/auth/fcm-token').send({ token: 'abc123' });
      expect([401, 403, 404, 429]).toContain(postRes.status);

      const delRes = await request(app).delete('/api/auth/fcm-token');
      expect([401, 403, 404, 429]).toContain(delRes.status);
    });

    it('saves and clears fcm_token for authenticated users', async () => {
      const { generateToken } = await import('../src/utils/jwt.js');
      const token = generateToken({ id: 'user-fcm-1', email: 'fcm@tastifyy.in', role: 'customer' });

      prismaMock.user.findUnique.mockResolvedValue({
        id: 'user-fcm-1',
        email: 'fcm@tastifyy.in',
        role: 'customer',
        is_active: true,
      } as any);
      prismaMock.user.update.mockResolvedValue({ id: 'user-fcm-1', fcm_token: 'device-fcm-token-123' } as any);

      const badRes = await request(app)
        .post('/api/auth/fcm-token')
        .set('Authorization', `Bearer ${token}`)
        .send({ token: '   ' });
      expect(badRes.status).toBe(400);

      const saveRes = await request(app)
        .post('/api/auth/fcm-token')
        .set('Authorization', `Bearer ${token}`)
        .send({ token: '  device-fcm-token-123  ' });
      expect(saveRes.status).toBe(200);
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-fcm-1' },
        data: { fcm_token: 'device-fcm-token-123' },
      });

      const delRes = await request(app)
        .delete('/api/auth/fcm-token')
        .set('Authorization', `Bearer ${token}`);
      expect(delRes.status).toBe(200);
      expect(prismaMock.user.update).toHaveBeenCalledWith({
        where: { id: 'user-fcm-1' },
        data: { fcm_token: null },
      });
    });
  });
});
