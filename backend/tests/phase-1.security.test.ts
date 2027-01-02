/**
 * Phase 1 — Emergency Security, Auth & Realtime Restoration Tests (S-01, S-05, S-06, S-13)
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';
import { resetSupabaseAdminMock, supabaseMock } from './__mocks__/supabase.js';

describe('Phase 1 — Security, Auth, OTP Lock, JWT & Socket Auth', () => {
  let app: any;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
  });

  afterEach(() => {
    jest.clearAllMocks();
    resetSupabaseAdminMock();
    prismaMock.user.findUnique.mockReset();
    prismaMock.user.findFirst.mockReset();
    prismaMock.deliveryPartner.findUnique.mockReset();
    prismaMock.order.findFirst.mockReset();
    delete process.env.JWT_SECRET;
    process.env.NODE_ENV = 'test';
  });

  describe('S-01: POST /api/auth/register takeover prevention', () => {
    it('rejects duplicate Prisma user before touching Supabase Auth', async () => {
      prismaMock.user.findFirst.mockResolvedValueOnce({ id: 'existing-admin-id' });

      const res = await request(app).post('/api/auth/register').send({
        email: 'admin@tastifyy.in',
        password: 'AttackerPassword123!',
        phone: '9999999999',
        name: 'Attacker',
        role: 'customer',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('DUPLICATE');
      expect(supabaseMock.auth.admin.createUser).not.toHaveBeenCalled();
    });

    it('rejects Supabase email_exists without overwriting password', async () => {
      prismaMock.user.findFirst.mockResolvedValueOnce(null);
      supabaseMock.auth.admin.createUser.mockResolvedValueOnce({
        data: { user: null },
        error: { code: 'email_exists', message: 'A user with this email has already been registered' },
      });

      const res = await request(app).post('/api/auth/register').send({
        email: 'orphan@tastifyy.in',
        password: 'NewPassword123!',
        phone: '9888888888',
        name: 'Test User',
        role: 'customer',
      });

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ACCOUNT_EXISTS');
      expect((supabaseMock.auth.admin as any).updateUserById).toBeUndefined();
    });

    it('rejects invalid non-whitelisted roles', async () => {
      const res = await request(app).post('/api/auth/register').send({
        email: 'badrole@tastifyy.in',
        password: 'Password123!',
        phone: '9777777777',
        name: 'Test',
        role: 'superadmin',
      });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('S-06: OTP verification lock release on failure', () => {
    it('releases verification lock immediately after invalid OTP failures', async () => {
      const phone = '+919123456789';
      prismaMock.user.findFirst.mockResolvedValue(null);

      const sendRes = await request(app).post('/api/auth/otp/send').send({ phone });
      expect(sendRes.status).toBe(200);

      // Wrong OTP 1
      const fail1 = await request(app).post('/api/auth/otp/verify').send({ phone, otp: '000000' });
      expect(fail1.status).toBe(401);
      expect(fail1.body.error.code).toBe('INVALID_OTP');

      // Wrong OTP 2 MUST return 401 INVALID_OTP (NOT 409 CONCURRENT_REQUEST)
      const fail2 = await request(app).post('/api/auth/otp/verify').send({ phone, otp: '111111' });
      expect(fail2.status).toBe(401);
      expect(fail2.body.error.code).toBe('INVALID_OTP');
    });
  });

  describe('S-13: JWT secret startup check & logout token revocation', () => {
    it('throws in production when JWT_SECRET is missing or fallback placeholder', async () => {
      const { assertJwtConfig } = await import('../src/utils/jwt.js');
      process.env.NODE_ENV = 'production';
      delete process.env.JWT_SECRET;
      expect(() => assertJwtConfig()).toThrow();

      process.env.JWT_SECRET = 'fallback_development_secret';
      expect(() => assertJwtConfig()).toThrow();

      process.env.JWT_SECRET = 'short';
      expect(() => assertJwtConfig()).toThrow();

      process.env.JWT_SECRET = 'a-very-strong-production-secret-32chars';
      expect(() => assertJwtConfig()).not.toThrow();
    });

    it('revokes issued JWT on POST /api/auth/logout so /auth/me rejects it', async () => {
      const { signAuthToken } = await import('../src/utils/jwt.js');
      const token = signAuthToken({ id: 'cust-revoke-1', email: 'c@test.com', phone: '9000000010' });

      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'cust-revoke-1',
        email: 'c@test.com',
        phone: '9000000010',
        name: 'Revoke User',
        role: 'customer',
        is_active: true,
        profile_photo_url: null,
      });

      const okRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(okRes.status).toBe(200);

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Authorization', `Bearer ${token}`);
      expect(logoutRes.status).toBe(200);

      prismaMock.user.findUnique.mockClear();
      const revokedRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(revokedRes.status).toBe(401);
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    });
  });

  describe('S-05: CORS allowlist & Socket.IO DB-backed auth', () => {
    it('never emits wildcard * in getAllowedOrigins', async () => {
      const { getAllowedOrigins } = await import('../src/utils/cors.js');
      delete process.env.CORS_ORIGIN;
      const defaults = getAllowedOrigins();
      expect(defaults).not.toContain('*');
      expect(defaults).toContain('https://www.tastifyy.in');

      process.env.CORS_ORIGIN = '*, https://android-application01.vercel.app';
      const filtered = getAllowedOrigins();
      expect(filtered).not.toContain('*');
      expect(filtered).toContain('https://android-application01.vercel.app');
      delete process.env.CORS_ORIGIN;
    });

    it('resolves live DB role for Socket.IO handshake even though JWT role claim is authenticated', async () => {
      const { signAuthToken } = await import('../src/utils/jwt.js');
      const { authenticateSocketToken, resolveUserSocketRooms } = await import('../src/utils/socketAuth.js');

      const token = signAuthToken({ id: 'rest-user-1', email: 'r@test.com', phone: '9000000011' });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'rest-user-1',
        role: 'restaurant_partner',
        is_active: true,
      });

      const socketUser = await authenticateSocketToken(token);
      expect(socketUser).toEqual({ id: 'rest-user-1', role: 'restaurant_partner' });

      const rooms = await resolveUserSocketRooms(socketUser);
      expect(rooms).toContain('restaurant_partner_rest-user-1');
    });

    it('rejects inactive or revoked Socket.IO users', async () => {
      const { signAuthToken, revokeToken } = await import('../src/utils/jwt.js');
      const { authenticateSocketToken } = await import('../src/utils/socketAuth.js');

      const token = signAuthToken({ id: 'inactive-1' });
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'inactive-1',
        role: 'customer',
        is_active: false,
      });
      await expect(authenticateSocketToken(token)).rejects.toThrow(/inactive/i);

      await revokeToken(token);
      await expect(authenticateSocketToken(token)).rejects.toThrow(/revoked/i);
    });

    it('authorizes update_location strictly for assigned active delivery partner', async () => {
      const { verifyDeliveryLocationAccess, clearLocationAuthCache } = await import('../src/utils/socketAuth.js');
      clearLocationAuthCache();

      // Non-delivery role blocked
      expect(
        await verifyDeliveryLocationAccess({ id: 'cust-1', role: 'customer' }, 'ord-1', 'cust-1')
      ).toBe(false);

      // Active rider with matching assignment allowed
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-1', status: 'active' });
      prismaMock.order.findFirst.mockResolvedValueOnce({ id: 'ord-1' });
      expect(
        await verifyDeliveryLocationAccess({ id: 'dp-user-1', role: 'delivery_partner' }, 'ord-1', 'cust-1')
      ).toBe(true);

      // Spoofed wrong order/customer blocked
      prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-1', status: 'active' });
      prismaMock.order.findFirst.mockResolvedValueOnce(null);
      expect(
        await verifyDeliveryLocationAccess({ id: 'dp-user-1', role: 'delivery_partner' }, 'ord-2', 'other-cust')
      ).toBe(false);
    });
  });

  describe('Category separation & restaurant geo location updates', () => {
    it('blocks admin role on POST /api/auth/google with 403 ROLE_MISMATCH', async () => {
      const res = await request(app).post('/api/auth/google').send({
        credential: 'mock-id-token',
        role: 'admin',
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ROLE_MISMATCH');
    });

    it('returns 401 GOOGLE_CLIENT_MISMATCH instead of 500 when Google token audience mismatches', async () => {
      const prevClientId = process.env.GOOGLE_CLIENT_ID;
      process.env.GOOGLE_CLIENT_ID = ' "1028956766177-qvoti5b218bob87h3gou6uieosbghii0.apps.googleusercontent.com" ';
      const payloadSegment = Buffer.from(
        JSON.stringify({ aud: '659404659092-4sit9srf6eu77bmo6cnj78l1mu47lqdh.apps.googleusercontent.com' })
      ).toString('base64url');
      const fakeToken = `header.${payloadSegment}.sig`;
      const { OAuth2Client } = await import('google-auth-library');
      const verifySpy = jest
        .spyOn(OAuth2Client.prototype, 'verifyIdToken')
        .mockRejectedValueOnce(new Error('Wrong recipient, payload audience != requiredAudience') as never);

      try {
        const res = await request(app).post('/api/auth/google').send({
          credential: fakeToken,
          role: 'customer',
        });
        expect(verifySpy).toHaveBeenCalledWith({
          idToken: fakeToken,
          audience: '1028956766177-qvoti5b218bob87h3gou6uieosbghii0.apps.googleusercontent.com',
        });
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe('GOOGLE_CLIENT_MISMATCH');
        expect(res.body.error.message).toContain('659404659092-4sit9srf6eu77bmo6cnj78l1mu47lqdh.apps.googleusercontent.com');
        expect(res.body.error.message).toContain('1028956766177-qvoti5b218bob87h3gou6uieosbghii0.apps.googleusercontent.com');
      } finally {
        verifySpy.mockRestore();
        if (prevClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
        else process.env.GOOGLE_CLIENT_ID = prevClientId;
      }
    });

    it('blocks admin login on POST /api/auth/login when role is omitted or not admin', async () => {
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: 'admin-portal-1',
        email: 'admin@gmail.com',
        phone: '1000000000',
        name: 'Master Admin',
        role: 'admin',
        is_active: true,
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'admin@gmail.com',
        password: 'Password@123',
      });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ROLE_MISMATCH');
    });

    it('saves validated restaurant latitude and longitude via PUT /api/profile and rejects out-of-range coordinates', async () => {
      const { signAuthToken } = await import('../src/utils/jwt.js');
      const token = signAuthToken({ id: 'rp-geo-1', phone: '9333334444', email: 'geo@rest.test' });
      const dbUser = {
        id: 'rp-geo-1',
        role: 'restaurant_partner',
        phone: '9333334444',
        email: 'geo@rest.test',
        is_active: true,
      };
      prismaMock.user.findUnique.mockResolvedValue(dbUser);
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        {
          id: 'rp-rec-1',
          restaurant_id: 'rest-geo-1',
          phone: '9333334444',
          email: 'geo@rest.test',
          is_active: true,
          restaurant: { id: 'rest-geo-1', name: 'Geo Kitchen' },
        },
      ]);

      const badRes = await request(app)
        .put('/api/profile')
        .set('Authorization', `Bearer ${token}`)
        .send({ latitude: 150, longitude: 79.98 });
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

      prismaMock.restaurant.update.mockResolvedValueOnce({
        id: 'rest-geo-1',
        name: 'Geo Kitchen',
        pincode: '441802',
        city: 'Sakoli',
        state: 'Maharashtra',
        latitude: 21.084,
        longitude: 79.985,
        operating_hours: [],
      });

      const okRes = await request(app)
        .put('/api/profile')
        .set('Authorization', `Bearer ${token}`)
        .send({
          city: 'Sakoli',
          state: 'Maharashtra',
          pincode: '441802',
          latitude: 21.084,
          longitude: 79.985,
        });

      expect(okRes.status).toBe(200);
      expect(prismaMock.restaurant.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rest-geo-1' },
          data: expect.objectContaining({
            pincode: '441802',
            latitude: 21.084,
            longitude: 79.985,
          }),
        })
      );
    });
  });

  describe('Play Store Compliance: Self-Service Account Deletion', () => {
    it('blocks deletion when customer has active orders and anonymizes PII + revokes JWT when clear', async () => {
      const { signAuthToken } = await import('../src/utils/jwt.js');
      const userId = '11111111-2222-3333-4444-555555555555';
      const token = signAuthToken({ id: userId, role: 'customer', email: 'del@tastifyy.in' });

      prismaMock.user.findUnique.mockResolvedValue({
        id: userId,
        role: 'customer',
        is_active: true,
        profile_photo_url: null,
      });
      prismaMock.order.count.mockResolvedValueOnce(1);

      const blockedRes = await request(app)
        .delete('/api/auth/account')
        .set('Authorization', `Bearer ${token}`);
      expect(blockedRes.status).toBe(409);
      expect(blockedRes.body.error.code).toBe('ACTIVE_ORDERS_EXIST');

      prismaMock.order.count.mockResolvedValueOnce(0);
      let capturedUserUpdate: any = null;
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) => {
        const tx = {
          address: { updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }) },
          userFavorite: { deleteMany: jest.fn<any>().mockResolvedValue({ count: 2 }) },
          refreshToken: { updateMany: jest.fn<any>().mockResolvedValue({ count: 1 }) },
          user: {
            update: jest.fn<any>().mockImplementation(async ({ data }: any) => {
              capturedUserUpdate = data;
              return { id: userId, ...data };
            }),
          },
        };
        return cb(tx);
      });

      const okRes = await request(app)
        .delete('/api/auth/account')
        .set('Authorization', `Bearer ${token}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.success).toBe(true);
      expect(capturedUserUpdate).toEqual(
        expect.objectContaining({
          is_active: false,
          name: 'Deleted User',
          email: null,
          fcm_token: null,
        })
      );
      expect(capturedUserUpdate.phone).toMatch(/^del_[a-f0-9]{11}$/i);

      const afterRes = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);
      expect(afterRes.status).toBe(401);
    });
  });
});
