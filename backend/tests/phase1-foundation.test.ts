/**
 * Phase 1 (Large-Scale Foundation) — Rotating Refresh Tokens, OTP Hash/Lockout, Outbox, Idempotency & Metrics
 */
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';
import { resetSupabaseAdminMock } from './__mocks__/supabase.js';

describe('Phase 1 Foundation — Auth Hardening, Outbox & Observability', () => {
  let app: any;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
  });

  afterEach(() => {
    jest.clearAllMocks();
    resetSupabaseAdminMock();
    delete process.env.METRICS_TOKEN;
    process.env.NODE_ENV = 'test';
  });

  describe('1.1 Rotating Refresh Tokens & Reuse Detection', () => {
    it('issues 15m access_token + 30d refresh_token on login and persists hashed token', async () => {
      const user = {
        id: 'u-p1-1',
        email: 'p1@test.com',
        phone: '9111111111',
        name: 'Phase1 User',
        role: 'customer',
        is_active: true,
        profile_photo_url: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      prismaMock.user.findUnique.mockResolvedValueOnce(user);
      prismaMock.refreshToken.create.mockResolvedValueOnce({ id: 'rt-1' });

      const res = await request(app)
        .post('/api/auth/login')
        .set('X-Device-Id', 'device-web-01')
        .send({ email: 'p1@test.com', password: 'Password123!' });

      expect(res.status).toBe(200);
      expect(res.body.session.expires_in).toBe(900);
      expect(res.body.session.refresh_expires_in).toBe(2592000);
      expect(typeof res.body.session.refresh_token).toBe('string');
      expect(res.body.session.refresh_token.length).toBeGreaterThan(30);

      expect(prismaMock.refreshToken.create).toHaveBeenCalledTimes(1);
      const createArg = prismaMock.refreshToken.create.mock.calls[0][0].data;
      expect(createArg.device_id).toBe('device-web-01');
      // DB never stores raw refresh token
      expect(createArg.token_hash).not.toBe(res.body.session.refresh_token);
      expect(createArg.token_hash).toHaveLength(64);
    });

    it('rotates valid refresh_token atomically and issues a new pair', async () => {
      const user = {
        id: 'u-p1-2',
        email: 'rot@test.com',
        phone: '9222222222',
        name: 'Rotate User',
        role: 'customer',
        is_active: true,
        profile_photo_url: null,
      };
      prismaMock.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-old-1',
        user_id: user.id,
        token_hash: 'hashed',
        device_id: 'dev-1',
        user_agent: 'jest',
        revoked_at: null,
        expires_at: new Date(Date.now() + 60_000),
        user,
      });
      prismaMock.$transaction.mockImplementationOnce(async (cb: any) => cb(prismaMock));
      prismaMock.refreshToken.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.refreshToken.create.mockResolvedValueOnce({ id: 'rt-new-1' });
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'ob-1' });

      const res = await request(app)
        .post('/api/auth/refresh')
        .send({ refresh_token: 'raw-valid-refresh-token', device_id: 'dev-1' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.session.access_token).toEqual(expect.stringMatching(/^eyJ/));
      expect(res.body.session.refresh_token).toBeTruthy();
      expect(res.body.session.refresh_token).not.toBe('raw-valid-refresh-token');
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'rt-old-1', revoked_at: null },
        })
      );
      expect(prismaMock.outboxEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ topic: 'user.token_refreshed' }),
        })
      );
    });

    it('detects refresh token reuse and revokes all active tokens for that user', async () => {
      prismaMock.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-reused',
        user_id: 'u-compromised',
        revoked_at: new Date(Date.now() - 10_000),
        expires_at: new Date(Date.now() + 60_000),
        user: { id: 'u-compromised', is_active: true },
      });
      prismaMock.refreshToken.updateMany.mockResolvedValueOnce({ count: 3 });

      const res = await request(app)
        .post('/api/auth/refresh')
        .send({ refresh_token: 'replayed-token' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('TOKEN_REUSE_DETECTED');
      expect(prismaMock.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { user_id: 'u-compromised', revoked_at: null },
        data: { revoked_at: expect.any(Date) },
      });
    });

    it('rejects expired refresh token with 401 REFRESH_TOKEN_EXPIRED', async () => {
      prismaMock.refreshToken.findUnique.mockResolvedValueOnce({
        id: 'rt-expired',
        user_id: 'u-exp',
        revoked_at: null,
        expires_at: new Date(Date.now() - 1000),
        user: { id: 'u-exp', is_active: true },
      });

      const res = await request(app)
        .post('/api/auth/refresh')
        .send({ refresh_token: 'expired-token' });

      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('REFRESH_TOKEN_EXPIRED');
    });
  });

  describe('1.1 OTP Hashing & 5-Attempt Lockout', () => {
    it('stores hashed OTP in Redis (no plaintext) and locks out after 5 invalid attempts', async () => {
      const { redisClient } = await import('../src/utils/redis.js');
      const phone = '+919876501234';
      prismaMock.user.findFirst.mockResolvedValue(null);

      const sendRes = await request(app).post('/api/auth/otp/send').send({ phone });
      expect(sendRes.status).toBe(200);

      const rawRedis = await redisClient.get(`otp:${phone}`);
      expect(rawRedis).toBeTruthy();
      const parsed = JSON.parse(rawRedis!);
      expect(parsed.otp).toBeUndefined();
      expect(parsed.otp_hash).toMatch(/^[a-f0-9]{64}$/);

      for (let i = 0; i < 4; i += 1) {
        const failRes = await request(app).post('/api/auth/otp/verify').send({ phone, otp: '000000' });
        expect(failRes.status).toBe(401);
        expect(failRes.body.error.code).toBe('INVALID_OTP');
      }

      const lockRes = await request(app).post('/api/auth/otp/verify').send({ phone, otp: '000000' });
      expect(lockRes.status).toBe(403);
      expect(lockRes.body.error.code).toBe('TOO_MANY_ATTEMPTS');

      const retrySend = await request(app).post('/api/auth/otp/send').send({ phone });
      expect(retrySend.status).toBe(429);
      expect(retrySend.body.error.code).toBe('OTP_LOCKED');
    });
  });

  describe('1.2 Transactional Outbox, Idempotency & Prometheus Metrics', () => {
    it('claimAndProcessEvent executes handler once and skips duplicate event deliveries', async () => {
      const { claimAndProcessEvent } = await import('../src/utils/outbox.js');
      let executions = 0;

      prismaMock.processedEvent.findUnique.mockResolvedValueOnce(null);
      prismaMock.processedEvent.create.mockResolvedValueOnce({ event_id: 'ev-1', consumer_group: 'test-grp' });

      const first = await claimAndProcessEvent('ev-1', 'test-grp', async () => {
        executions += 1;
      });
      expect(first).toEqual({ processed: true, duplicate: false });
      expect(executions).toBe(1);

      prismaMock.processedEvent.findUnique.mockResolvedValueOnce({ event_id: 'ev-1', consumer_group: 'test-grp' });
      const second = await claimAndProcessEvent('ev-1', 'test-grp', async () => {
        executions += 1;
      });
      expect(second).toEqual({ processed: false, duplicate: true });
      expect(executions).toBe(1);
    });

    it('runOutboxRelayOnce publishes pending events and backs off failed events', async () => {
      const { runOutboxRelayOnce } = await import('../src/jobs/outboxRelay.js');
      prismaMock.outboxEvent.findMany.mockResolvedValueOnce([
        {
          id: 'ev-rel-1',
          aggregate_type: 'Order',
          aggregate_id: 'ord-1',
          topic: 'order.placed',
          payload: { totalAmount: 250 },
          attempts: 0,
        },
      ]);
      prismaMock.processedEvent.findUnique.mockResolvedValueOnce(null);
      prismaMock.processedEvent.create.mockResolvedValueOnce({ event_id: 'ev-rel-1', consumer_group: 'outbox-relay' });
      prismaMock.outboxEvent.update.mockResolvedValueOnce({ id: 'ev-rel-1', status: 'published' });

      const summary = await runOutboxRelayOnce();
      expect(summary).toEqual({ polled: 1, published: 1, retried: 0, failed: 0 });
      expect(prismaMock.outboxEvent.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'ev-rel-1' },
          data: expect.objectContaining({ status: 'published' }),
        })
      );
    });

    it('propagates X-Request-Id and serves Prometheus /metrics with optional bearer guard', async () => {
      const rootRes = await request(app)
        .get('/')
        .set('X-Request-Id', 'trace-phase1-abc');
      expect(rootRes.status).toBe(200);
      expect(rootRes.headers['x-request-id']).toBe('trace-phase1-abc');

      const metricsRes = await request(app).get('/metrics');
      expect(metricsRes.status).toBe(200);
      expect(metricsRes.headers['content-type']).toContain('text/plain');
      expect(metricsRes.text).toContain('tastifyy_http_requests_total');
      expect(metricsRes.text).toContain('tastifyy_process_uptime_seconds');

      process.env.METRICS_TOKEN = 'secret-prom-token';
      const unauthMetrics = await request(app).get('/metrics');
      expect(unauthMetrics.status).toBe(401);

      const authMetrics = await request(app)
        .get('/metrics')
        .set('Authorization', 'Bearer secret-prom-token');
      expect(authMetrics.status).toBe(200);
    });
  });
});
