/**
 * Phase 4 — Database Hardening, Persistent Queues, Recovery Sweeper,
 * Admin Cleanup, Menu IDORs, PII Encryption & Structured Logging Tests
 * Covers: S-10, S-12, S-16.
 */
import fs from 'node:fs';
import path from 'node:path';
import { jest } from '@jest/globals';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase 4 — DB Hardening, Persistent Sweeper, Admin/Menu Cleanup & PII Protection', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;
  let cancelTimedOutOrder: (orderId: string, allowedStatuses?: string[]) => Promise<boolean>;
  let runRecoverySweepOnce: () => Promise<any>;
  let encryptPii: (v: string | null | undefined) => string | null | undefined;
  let decryptPii: (v: string | null | undefined) => string | null | undefined;
  let maskAccountNumber: (v: string | null | undefined) => string | null;
  let maskPan: (v: string | null | undefined) => string | null;
  let maskUpi: (v: string | null | undefined) => string | null;
  let redactSensitiveData: (v: unknown) => unknown;
  let enqueueWhatsAppAlerts: (orderId: string) => Promise<void>;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
    ({ cancelTimedOutOrder } = await import('../src/jobs/workers.js'));
    ({ runRecoverySweepOnce } = await import('../src/jobs/sweeper.js'));
    ({ encryptPii, decryptPii, maskAccountNumber, maskPan, maskUpi } = await import('../src/utils/piiCrypto.js'));
    ({ redactSensitiveData } = await import('../src/utils/logger.js'));
    ({ enqueueWhatsAppAlerts } = await import('../src/services/whatsapp.service.js'));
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

  const authFor = (id: string, role: string, phone = '9000000077') => {
    const token = signAuthToken({ id, email: `${role}@phase4.test`, phone });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: `${role}@phase4.test`,
      phone,
      name: `Phase4 ${role}`,
      role,
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  describe('Prisma Schema & Reproducible Migrations', () => {
    it('defines reconciled RestaurantLocationChangeRequest, nullable AdminAuditLog.admin_id, indexes, and reproducible migrations', () => {
      const prismaDir = path.resolve(process.cwd(), 'prisma');
      const schemaText = fs.readFileSync(path.join(prismaDir, 'schema.prisma'), 'utf8');

      expect(schemaText).toContain('model RestaurantLocationChangeRequest');
      expect(schemaText).toContain('enum LocationChangeRequestStatus');
      expect(schemaText).toContain('admin_id    String?  @db.Uuid');
      expect(schemaText).toContain('onDelete: SetNull');

      const baselineSql = path.join(prismaDir, 'migrations', '20260901000000_baseline_schema', 'migration.sql');
      const hardeningSql = path.join(prismaDir, 'migrations', '20261202000000_phase4_schema_hardening', 'migration.sql');
      expect(fs.existsSync(baselineSql)).toBe(true);
      expect(fs.existsSync(hardeningSql)).toBe(true);
      expect(fs.existsSync(path.join(prismaDir, 'add_variant_addon_columns.sql'))).toBe(false);

      const hardeningContent = fs.readFileSync(hardeningSql, 'utf8');
      expect(hardeningContent).toContain('ratings_food_rating_check');
      expect(hardeningContent).toContain('order_items_quantity_check');
      expect(hardeningContent).toContain('delivery_assignments_status_check');
      expect(hardeningContent).toContain('whatsapp_notification_logs_status_check');
    });
  });

  describe('S-10: Recovery Sweeper & System Audit Logs', () => {
    it('cancels timed-out order cleanly with nullable system admin_id, stock restore & assignment cleanup', async () => {
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-timeout-1',
        customer_id: 'cust-1',
        restaurant_id: 'rest-1',
        status: 'pending',
        payment_method: 'cod',
        payment_status: 'pending',
      });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.orderItem.findMany.mockResolvedValueOnce([
        { menu_item_id: 'item-1', quantity: 2 },
      ]);
      prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'audit-sys-1' });

      const cancelled = await cancelTimedOutOrder('ord-timeout-1', ['pending']);
      expect(cancelled).toBe(true);
      expect(prismaMock.adminAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          admin_id: null,
          action: 'ORDER_TIMEOUT_AUTO_CANCEL',
          details: expect.objectContaining({ actor: 'system' }),
        }),
      });
    });

    it('sweeps expired pending orders and due WhatsApp retries cleanly', async () => {
      prismaMock.adminConfig.findUnique.mockResolvedValueOnce({ key: 'ORDER_ACCEPT_TIMEOUT_MINS', value: '5' });
      prismaMock.order.findMany
        .mockResolvedValueOnce([{ id: 'ord-stale-1' }])
        .mockResolvedValueOnce([]); // stalled refunds
      prismaMock.order.findUnique.mockResolvedValueOnce({
        id: 'ord-stale-1',
        customer_id: 'cust-s1',
        restaurant_id: 'rest-s1',
        status: 'pending',
        payment_method: 'cod',
        payment_status: 'pending',
      });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.orderItem.findMany.mockResolvedValueOnce([]);
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'audit-sweep-1' });

      prismaMock.whatsAppNotificationLog.findMany.mockResolvedValueOnce([
        { id: 'wa-retry-1', attempts: 1 },
      ]);

      const summary = await runRecoverySweepOnce();
      expect(summary.expiredOrdersCancelled).toBe(1);
      expect(summary.whatsappRetriesQueued).toBe(1);
      expect(summary.stalledRefundsQueued).toBe(0);
    });
  });

  describe('Admin Hardening, Health Telemetry & Menu IDORs', () => {
    it('rejects unknown config keys in PUT /api/admin/config and accepts whitelisted keys', async () => {
      const adminToken = authFor('admin-p4-1', 'admin');

      const badRes = await request(app)
        .put('/api/admin/config')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ configs: [{ key: 'ARBITRARY_SECRET_OVERRIDE', value: 'hacked' }] });
      expect(badRes.status).toBe(400);
      expect(badRes.body.error.code).toBe('INVALID_CONFIG_KEY');

      prismaMock.adminConfig.upsert.mockResolvedValueOnce({ key: 'PLATFORM_FEE', value: '5' });
      prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'aud-cfg' });

      const okRes = await request(app)
        .put('/api/admin/config')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ configs: [{ key: 'PLATFORM_FEE', value: '5' }] });
      expect(okRes.status).toBe(200);
    });

    it('prevents cancelling delivered orders via PATCH /api/admin/support/:id/resolve and restores stock on pending cancel', async () => {
      const adminToken = authFor('admin-p4-2', 'admin');

      prismaMock.supportTicket.findUnique.mockResolvedValueOnce({
        id: 'tkt-deliv',
        order_id: 'ord-deliv',
        order: { id: 'ord-deliv', status: 'delivered', order_items: [] },
      });
      const deliveredRes = await request(app)
        .patch('/api/admin/support/tkt-deliv/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ resolution_notes: 'Late complaint', issue_refund: true, cancel_order: true });
      expect(deliveredRes.status).toBe(400);
      expect(deliveredRes.body.error.code).toBe('CANNOT_CANCEL_DELIVERED');

      prismaMock.supportTicket.findUnique.mockResolvedValueOnce({
        id: 'tkt-pend',
        order_id: 'ord-pend',
        order: {
          id: 'ord-pend',
          customer_id: 'cust-1',
          restaurant_id: 'rest-1',
          delivery_partner_id: null,
          status: 'preparing',
          payment_method: 'cod',
          payment_status: 'pending',
          total_amount: 190,
          order_items: [{ menu_item_id: 'item-p4', quantity: 3 }],
        },
      });
      prismaMock.supportTicket.update.mockResolvedValueOnce({ id: 'tkt-pend', status: 'resolved', order: {} });
      prismaMock.order.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
      prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 });
      prismaMock.adminAuditLog.create.mockResolvedValueOnce({ id: 'aud-tkt' });

      const pendRes = await request(app)
        .patch('/api/admin/support/tkt-pend/resolve')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ resolution_notes: 'Kitchen closed', issue_refund: true });
      expect(pendRes.status).toBe(200);
      expect(prismaMock.menuItem.updateMany).toHaveBeenCalledWith({
        where: { id: 'item-p4', stock_quantity: { not: null } },
        data: { stock_quantity: { increment: 3 } },
      });
    });

    it('blocks cross-restaurant IDORs on variant options & add-ons and allows deleting categories with only soft-deleted items', async () => {
      const restToken = authFor('rest-p4', 'restaurant_partner', '9111111199');
      prismaMock.restaurantPartner.findMany.mockResolvedValue([
        { id: 'rp-own', restaurant_id: 'rest-own', phone: '9111111199', is_active: true, restaurant: { id: 'rest-own' } },
      ]);

      prismaMock.menuItemCustomizationOption.findUnique.mockResolvedValueOnce({
        id: 'opt-foreign',
        customization: { menu_item: { restaurant_id: 'rest-other' } },
      });
      const optRes = await request(app)
        .patch('/api/menu/variants/options/opt-foreign/status')
        .set('Authorization', `Bearer ${restToken}`)
        .send({ is_available: false });
      expect(optRes.status).toBe(403);

      prismaMock.menuItemCustomization.findUnique.mockResolvedValueOnce({
        id: 'addon-foreign',
        is_addon: true,
        menu_item: { restaurant_id: 'rest-other' },
      });
      const addonRes = await request(app)
        .delete('/api/menu/addons/addon-foreign')
        .set('Authorization', `Bearer ${restToken}`);
      expect(addonRes.status).toBe(403);

      prismaMock.menuCategory.findFirst.mockResolvedValueOnce({ id: 'cat-1', restaurant_id: 'rest-own' });
      prismaMock.menuItem.count.mockResolvedValueOnce(0);
      prismaMock.menuCategory.delete.mockResolvedValueOnce({ id: 'cat-1' });
      const catDelRes = await request(app)
        .delete('/api/menu/categories/cat-1')
        .set('Authorization', `Bearer ${restToken}`);
      expect(catDelRes.status).toBe(200);
      expect(prismaMock.menuItem.count).toHaveBeenCalledWith({
        where: { category_id: 'cat-1', is_deleted: false },
      });
    });

    it('exposes real queue, Redis, socket & sweeper telemetry in GET /health and /api/admin/launch-status', async () => {
      prismaMock.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
      const healthRes = await request(app).get('/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.queueHealth).toBeDefined();
      expect(healthRes.body.redisMode).toBe('memory');
      expect(typeof healthRes.body.recoverySweeperActive).toBe('boolean');

      const adminToken = authFor('admin-p4-stat', 'admin');
      prismaMock.adminConfig.findMany.mockResolvedValueOnce([]);
      prismaMock.order.count.mockResolvedValue(0);
      const launchRes = await request(app)
        .get('/api/admin/launch-status')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(launchRes.status).toBe(200);
      expect(launchRes.body.data.queueHealth.queues.length).toBeGreaterThanOrEqual(5);
      expect(launchRes.body.data.redisMode).toBe('memory');
    });
  });

  describe('S-12 & S-16: PII Encryption, List Masking, WhatsApp Env & Logger Redaction', () => {
    it('encrypts/decrypts bank/PAN/UPI at rest, masks admin list outputs, and redacts sensitive log fields', async () => {
      const cipher = encryptPii('123456789012');
      expect(cipher).toMatch(/^enc:v1:/);
      expect(decryptPii(cipher)).toBe('123456789012');
      expect(decryptPii('legacy_plain')).toBe('legacy_plain');
      expect(maskAccountNumber(cipher)).toBe('••••••••9012');
      expect(maskPan(encryptPii('ABCDE1234F'))).toBe('AB•••••34F');
      expect(maskUpi(encryptPii('rider@okaxis'))).toBe('ri•••@okaxis');

      const redacted: any = redactSensitiveData({
        otp: '1234',
        bank_account_number: '99999999',
        nested: { token: 'jwt-secret' },
        safe: 'ok',
      });
      expect(redacted.otp).toBe('[REDACTED]');
      expect(redacted.bank_account_number).toBe('[REDACTED]');
      expect(redacted.nested.token).toBe('[REDACTED]');
      expect(redacted.safe).toBe('ok');

      const adminToken = authFor('admin-p4-pii', 'admin');
      prismaMock.deliveryPartner.findMany.mockResolvedValueOnce([
        { id: 'dp-mask', bank_account_number: cipher, upi_id: encryptPii('rider@okicici') },
      ]);
      prismaMock.deliveryPartner.count.mockResolvedValueOnce(1);

      const listRes = await request(app)
        .get('/api/admin/delivery-partners')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data[0].bank_account_number).toBe('••••••••9012');
      expect(listRes.body.data[0].upi_id).toBe('ri•••@okicici');
    });

    it('skips WhatsApp dispatch instead of texting hardcoded personal numbers when unconfigured', async () => {
      const prev = process.env.WHATSAPP_ALERT_RECIPIENTS;
      delete process.env.WHATSAPP_ALERT_RECIPIENTS;
      prismaMock.adminConfig.findUnique.mockResolvedValueOnce(null);

      await enqueueWhatsAppAlerts('ord-wa-none');
      expect(prismaMock.whatsAppNotificationLog.upsert).not.toHaveBeenCalled();

      if (prev !== undefined) process.env.WHATSAPP_ALERT_RECIPIENTS = prev;
    });
  });
});
