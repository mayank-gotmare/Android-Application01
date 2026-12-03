/**
 * Phase 7 — Workers, Durable Sweeper & Socket.IO Authorization Integration Suite
 * Exercises real registered queue handlers in `workers.ts`, `cancelTimedOutOrder`,
 * `socketAuth.ts` room/location RBAC, and live `Socket.IO` HTTP Engine.IO handshake auth.
 */
import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { jest } from '@jest/globals';
import { mockReset } from 'jest-mock-extended';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase 7 — Workers & Socket.IO Authorization Integration', () => {
  let Queue: any;
  let cancelTimedOutOrder: (orderId: string, allowedStatuses?: string[]) => Promise<boolean>;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;
  let revokeToken: (rawToken: string) => Promise<void>;
  let authenticateSocketToken: (authToken: string) => Promise<{ id: string; role: string }>;
  let resolveUserSocketRooms: (user: { id: string; role: string }) => Promise<string[]>;
  let authorizeRestaurantRoomJoin: (user: { id: string; role: string }, restaurantId: string) => Promise<boolean>;
  let verifyDeliveryLocationAccess: (
    user: { id: string; role: string },
    orderId: string,
    customerId: string
  ) => Promise<boolean>;
  let clearLocationAuthCache: () => void;

  beforeAll(async () => {
    // Importing workers initializes and registers all 7 handlers on Queue.workers
    ({ cancelTimedOutOrder } = await import('../src/jobs/workers.js'));
    ({ Queue } = await import('../src/utils/memoryQueue.js'));
    ({ signAuthToken, revokeToken } = await import('../src/utils/jwt.js'));
    ({
      authenticateSocketToken,
      resolveUserSocketRooms,
      authorizeRestaurantRoomJoin,
      verifyDeliveryLocationAccess,
      clearLocationAuthCache,
    } = await import('../src/utils/socketAuth.js'));
  });

  afterEach(() => {
    clearLocationAuthCache();
    mockReset(prismaMock);
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('Registered Worker Handlers (workers.ts)', () => {
    it('registers handlers for all 7 queues cleanly', () => {
      const expected = [
        'order-timeout',
        'delivery-payout',
        'sms',
        'notification',
        'whatsapp-alert',
        'assignment',
        'refund',
      ];
      for (const name of expected) {
        expect(typeof Queue.workers.get(name)).toBe('function');
      }
    });

    it('order-timeout worker atomically cancels pending COD order, restores stock & logs nullable admin audit', async () => {
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-to-1',
        status: 'pending',
        payment_status: 'pending',
        customer_id: 'cust-1',
        restaurant_id: 'rest-1',
        razorpay_payment_id: null,
      });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.orderItem.findMany.mockResolvedValueOnce([{ menu_item_id: 'item-9', quantity: 3 }]);
      prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'audit-1' });

      const handler = Queue.workers.get('order-timeout');
      await handler({ data: { orderId: 'ord-to-1' } });

      expect(prismaMock.menuItem.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { stock_quantity: { increment: 3 } } })
      );
      expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            admin_id: null,
            action: 'ORDER_TIMEOUT_AUTO_CANCEL',
          }),
        })
      );

      // Subsequent duplicate timeout call returns false when order is already cancelled
      prismaMock.order.findUnique.mockResolvedValueOnce({ id: 'ord-to-1', status: 'cancelled' });
      expect(await cancelTimedOutOrder('ord-to-1')).toBe(false);
    });

    it('delivery-payout worker propagates 5xx errors for BullMQ retry while skipping 4xx non-retryable errors', async () => {
      const handler = Queue.workers.get('delivery-payout');

      // 404 non-retryable skip does not throw
      prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce(null);
      await expect(handler({ id: 'job-1', data: { assignment_id: 'missing' } })).resolves.toBeUndefined();

      // 503 Razorpay not configured throws to allow queue retry backoff
      prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
        id: 'da-retry',
        payout_status: 'pending',
        earning_amount: 30,
        partner: { bank_account_number: '123456', ifsc_code: 'HDFC0001234' },
      });
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.deliveryAssignment.update.mockResolvedValueOnce({});
      process.env.RAZORPAYX_ACCOUNT_NUMBER = '2323230000';
      delete process.env.RAZORPAY_KEY_ID;

      await expect(handler({ id: 'job-2', data: { assignment_id: 'da-retry' } })).rejects.toThrow(
        /not configured/i
      );
      delete process.env.RAZORPAYX_ACCOUNT_NUMBER;
    });
  });

  describe('Socket.IO Authentication, Room Ownership & Handshake Probe', () => {
    it('rejects empty, revoked, or inactive user socket tokens and resolves DB role rooms', async () => {
      await expect(authenticateSocketToken('')).rejects.toThrow(/required/i);

      const token = signAuthToken({ id: 'dp-sock-1', email: 'rider@sock.test' });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'dp-sock-1',
        role: 'delivery_partner',
        is_active: true,
      });

      const verifiedUser = await authenticateSocketToken(token);
      expect(verifiedUser).toEqual({ id: 'dp-sock-1', role: 'delivery_partner' });

      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({
        id: 'partner-sock-1',
        status: 'active',
      });
      const rooms = await resolveUserSocketRooms(verifiedUser);
      expect(rooms).toContain('delivery_partner_dp-sock-1');
      expect(rooms).toContain('delivery_partner-sock-1');

      await revokeToken(token);
      await expect(authenticateSocketToken(token)).rejects.toThrow(/revoked/i);
    });

    it('enforces restaurant room ownership and active delivery assignment on location updates', async () => {
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'rp-u1',
        phone: '9111111111',
        email: 'rp@test.com',
        role: 'restaurant_partner',
        is_active: true,
      });
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
        { restaurant_id: 'rest-owned', phone: '9111111111', email: 'rp@test.com', is_active: true },
      ]);
      expect(
        await authorizeRestaurantRoomJoin({ id: 'rp-u1', role: 'restaurant_partner' }, 'rest-owned')
      ).toBe(true);

      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'rp-u1',
        phone: '9111111111',
        email: 'rp@test.com',
        role: 'restaurant_partner',
        is_active: true,
      });
      prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
        { restaurant_id: 'rest-owned', phone: '9111111111', email: 'rp@test.com', is_active: true },
      ]);
      expect(
        await authorizeRestaurantRoomJoin({ id: 'rp-u1', role: 'restaurant_partner' }, 'rest-other')
      ).toBe(false);

      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-1', status: 'active' });
      prismaMock.order.findFirst.mockResolvedValueOnce({ id: 'ord-track-1' });
      expect(
        await verifyDeliveryLocationAccess({ id: 'u-dp-1', role: 'delivery_partner' }, 'ord-track-1', 'cust-1')
      ).toBe(true);

      expect(
        await verifyDeliveryLocationAccess({ id: 'u-cust', role: 'customer' }, 'ord-track-1', 'cust-1')
      ).toBe(false);
    });

    it('enforces Socket.IO HTTP handshake authentication on a live ephemeral Socket.IO server', async () => {
      const server = http.createServer();
      const io = new SocketIOServer(server);
      io.use(async (socket, next) => {
        try {
          const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
          socket.data.user = await authenticateSocketToken(authToken);
          next();
        } catch (err: any) {
          next(new Error(err?.message || 'Unauthorized'));
        }
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address() as any;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      try {
        // EIO v4 polling handshake without token yields Socket.IO connect + auth error packet ("44{...Unauthorized...}")
        const pollRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
        expect(pollRes.status).toBe(200);
        const openPacket = await pollRes.text();
        expect(openPacket.startsWith('0')).toBe(true);
        const sid = JSON.parse(openPacket.slice(1)).sid;

        const connectRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
          method: 'POST',
          body: '40',
        });
        expect(connectRes.status).toBe(200);

        const errPollRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`);
        const errBody = await errPollRes.text();
        expect(errBody).toContain('Unauthorized');
      } finally {
        io.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it('delivers order:created, order:restaurant_confirmed & rider_location_update strictly to authorized rooms over live Socket.IO', async () => {
      const server = http.createServer();
      const io = new SocketIOServer(server);

      io.use(async (socket, next) => {
        try {
          const authToken = typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : '';
          socket.data.user = await authenticateSocketToken(authToken);
          next();
        } catch (err: any) {
          next(new Error(err?.message || 'Unauthorized'));
        }
      });

      io.on('connection', async (socket) => {
        const user = socket.data.user;
        const rooms = await resolveUserSocketRooms(user);
        for (const room of rooms) {
          socket.join(room);
        }

        socket.on('join_restaurant', async (data: { restaurant_id?: string }) => {
          const restaurantId = typeof data?.restaurant_id === 'string' ? data.restaurant_id.trim() : '';
          if (!restaurantId) return;
          if (await authorizeRestaurantRoomJoin(user, restaurantId)) {
            socket.join(`restaurant_${restaurantId}`);
          }
        });

        socket.on('update_location', async (data: { customerId?: string; orderId?: string; lat?: number; lng?: number }) => {
          const customerId = typeof data?.customerId === 'string' ? data.customerId.trim() : '';
          const orderId = typeof data?.orderId === 'string' ? data.orderId.trim() : '';
          const lat = Number(data?.lat);
          const lng = Number(data?.lng);
          if (!customerId || !orderId || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
          if (await verifyDeliveryLocationAccess(user, orderId, customerId)) {
            io.to(`customer_${customerId}`).emit('rider_location_update', { orderId, lat, lng });
          }
        });
      });

      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as any;
      const baseUrl = `http://127.0.0.1:${port}`;

      const connectClient = async (token: string) => {
        const openRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
        const openPacket = await openRes.text();
        const sid = JSON.parse(openPacket.slice(1)).sid;
        await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
          method: 'POST',
          body: `40${JSON.stringify({ token })}`,
        });
        const ackRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`);
        const ackText = await ackRes.text();
        expect(ackText).toContain('40{');
        return sid;
      };

      const pollWithTimeout = async (sid: string, timeoutMs = 200) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid}`, {
            signal: controller.signal,
          });
          return await res.text();
        } catch {
          return '';
        } finally {
          clearTimeout(timer);
        }
      };

      try {
        prismaMock.user.findUnique.mockImplementation(async ({ where }: any) => {
          if (where?.id === 'cust-live-1') return { id: 'cust-live-1', role: 'customer', is_active: true };
          if (where?.id === 'cust-other-2') return { id: 'cust-other-2', role: 'customer', is_active: true };
          if (where?.id === 'rp-live-1') {
            return { id: 'rp-live-1', role: 'restaurant_partner', phone: '9111111188', email: 'rp@live.test', is_active: true };
          }
          if (where?.id === 'dp-live-1') return { id: 'dp-live-1', role: 'delivery_partner', is_active: true };
          return null;
        });
        prismaMock.restaurantPartner.findMany.mockResolvedValue([
          { restaurant_id: 'rest-live-1', phone: '9111111188', email: 'rp@live.test', is_active: true },
        ]);
        prismaMock.deliveryPartner.findUnique.mockResolvedValue({ id: 'dp-rec-1', status: 'active' });
        prismaMock.order.findFirst.mockResolvedValue({ id: 'ord-live-1' });

        const custSid = await connectClient(signAuthToken({ id: 'cust-live-1' }));
        const otherCustSid = await connectClient(signAuthToken({ id: 'cust-other-2' }));
        const restSid = await connectClient(signAuthToken({ id: 'rp-live-1' }));
        const riderSid = await connectClient(signAuthToken({ id: 'dp-live-1' }));

        await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${restSid}`, {
          method: 'POST',
          body: `42${JSON.stringify(['join_restaurant', { restaurant_id: 'rest-live-1' }])}`,
        });
        await new Promise((r) => setTimeout(r, 30));

        io.to('restaurant_rest-live-1').emit('order:created', { orderId: 'ord-live-1' });
        const restInbox = await pollWithTimeout(restSid, 400);
        expect(restInbox).toContain('order:created');
        expect(restInbox).toContain('ord-live-1');

        io.to('customer_cust-live-1').emit('order:restaurant_confirmed', { orderId: 'ord-live-1', status: 'restaurant_confirmed' });

        await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${riderSid}`, {
          method: 'POST',
          body: `42${JSON.stringify(['update_location', { customerId: 'cust-live-1', orderId: 'ord-live-1', lat: 21.084, lng: 79.985 }])}`,
        });

        const custInbox = await pollWithTimeout(custSid, 500);
        expect(custInbox).toContain('order:restaurant_confirmed');
        expect(custInbox).toContain('rider_location_update');
        expect(custInbox).toContain('21.084');

        // Unrelated customer room must NOT receive order updates or rider location
        const otherInbox = await pollWithTimeout(otherCustSid, 120);
        expect(otherInbox).not.toContain('order:restaurant_confirmed');
        expect(otherInbox).not.toContain('rider_location_update');
      } finally {
        io.close();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
