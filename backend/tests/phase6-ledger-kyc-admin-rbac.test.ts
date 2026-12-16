import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from './__mocks__/prisma.js';

const { default: app } = await import('../src/index.js');
const {
  postBalancedTransaction,
  recordOrderDeliverySettlementLedger,
  LedgerInvariantError,
} = await import('../src/services/ledger.service.js');
const { runFinanceReconciliationOnce } = await import('../src/jobs/financeReconciler.js');
const { verifyPartnerKyc } = await import('../src/services/kyc.service.js');
const { isKillSwitchEnabled, invalidateConfigCache } = await import('../src/utils/configCache.js');

function makeToken(id: string, role: string) {
  return jwt.sign({ id, role, jti: `jti-${id}-${Date.now()}` }, process.env.JWT_SECRET!, { expiresIn: '15m' });
}

describe('Phase 6 — Financial Ledger, Automated KYC & Admin RBAC/Kill-Switches', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.$transaction.mockImplementation(async (cb: any) => cb(prismaMock));
  });

  describe('6.1 Double-Entry Ledger & 3-Way Reconciliation', () => {
    it('rejects unbalanced ledger entries with LedgerInvariantError', async () => {
      await expect(
        postBalancedTransaction(prismaMock, {
          orderId: 'ord-unbal-1',
          entries: [
            { accountCode: 'customer_escrow', ownerType: 'customer', debit: 100, credit: 0, entryType: 'settlement' },
            { accountCode: 'platform_rev', ownerType: 'platform', debit: 0, credit: 90, entryType: 'commission' },
          ],
        })
      ).rejects.toBeInstanceOf(LedgerInvariantError);
      expect(prismaMock.ledgerEntry.create).not.toHaveBeenCalled();
    });

    it('posts balanced delivery settlement entries across restaurant, rider, tax, and platform', async () => {
      prismaMock.ledgerAccount.findUnique.mockResolvedValue(null);
      prismaMock.ledgerAccount.create.mockImplementation(async ({ data }: any) => ({
        id: `acc-${data.account_code}`,
        ...data,
      }));
      prismaMock.ledgerEntry.create.mockResolvedValue({ id: 'le-1' } as any);

      await recordOrderDeliverySettlementLedger(
        {
          id: 'ord-settle-1',
          restaurant_id: 'rest-1',
          delivery_partner_id: 'dp-1',
          total_amount: 500,
          restaurant_transfer: 400,
          tax_amount: 10,
        },
        30
      );

      expect(prismaMock.ledgerEntry.create).toHaveBeenCalledTimes(5);
      const createdEntries = prismaMock.ledgerEntry.create.mock.calls.map((c: any) => c[0].data);
      const sumDebit = createdEntries.reduce((s: number, e: any) => s + Number(e.debit), 0);
      const sumCredit = createdEntries.reduce((s: number, e: any) => s + Number(e.credit), 0);
      expect(sumDebit).toBe(500);
      expect(sumCredit).toBe(500);
    });

    it('computes 3-way finance reconciliation SLO (< 0.01% mismatch)', async () => {
      prismaMock.order.aggregate.mockResolvedValueOnce({ _sum: { total_amount: 10000 } } as any);
      prismaMock.ledgerEntry.aggregate.mockResolvedValueOnce({ _sum: { credit: 10000 } } as any);

      const report = await runFinanceReconciliationOnce();
      expect(report.withinSlo).toBe(true);
      expect(report.mismatchPct).toBe(0);
    });
  });

  describe('6.2 Pre-Signed Uploads & Automated KYC Verification', () => {
    it('returns pre-signed upload target on POST /api/onboarding/upload-url', async () => {
      const token = makeToken('partner-up-1', 'restaurant_partner');
      prismaMock.user.findUnique.mockResolvedValue({ id: 'partner-up-1', role: 'restaurant_partner', is_active: true } as any);

      const res = await request(app)
        .post('/api/onboarding/upload-url')
        .set('Authorization', `Bearer ${token}`)
        .send({ bucket: 'documents', folder: 'kyc', filename: 'fssai.pdf' });

      expect(res.status).toBe(200);
      expect(res.body.data.bucket).toBe('documents');
      expect(res.body.data.path).toContain('kyc/partner-up-1/');
    });

    it('flags invalid KYC fields and auto-activates valid restaurant KYC with outbox event', async () => {
      const bad = await verifyPartnerKyc({
        entityType: 'restaurant',
        entityId: 'rest-kyc-1',
        pan: 'BADPAN',
        fssai: '123',
        ifsc: 'BAD',
        bankAccount: '123',
      });
      expect(bad.autoApproved).toBe(false);
      expect(bad.exceptions.length).toBeGreaterThanOrEqual(4);

      prismaMock.restaurant.update.mockResolvedValueOnce({ id: 'rest-kyc-1', status: 'active' } as any);
      prismaMock.outboxEvent.create.mockResolvedValueOnce({ id: 'ob-kyc-1' } as any);

      const good = await verifyPartnerKyc({
        entityType: 'restaurant',
        entityId: 'rest-kyc-1',
        pan: 'ABCDE1234F',
        fssai: '12345678901234',
        ifsc: 'HDFC0001234',
        bankAccount: '123456789012',
      });
      expect(good.autoApproved).toBe(true);
      expect(good.topicEmitted).toBe('restaurant.activated');
    });
  });

  describe('6.3 Kill-Switches, Config Cache & Granular Admin RBAC', () => {
    it('blocks support_agent from finance_ops & super_admin routes (403) and allows finance_ops on reconcile', async () => {
      const supportToken = makeToken('adm-sup-1', 'admin');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'adm-sup-1',
        role: 'admin',
        is_active: true,
        admin_permissions: ['support_agent'],
      } as any);

      const resRefunds = await request(app)
        .get('/api/admin/refunds/failed')
        .set('Authorization', `Bearer ${supportToken}`);
      expect(resRefunds.status).toBe(403);

      const resConfig = await request(app)
        .put('/api/admin/config')
        .set('Authorization', `Bearer ${supportToken}`)
        .send({ configs: [{ key: 'SHED_RECOMMENDATIONS', value: 'true' }] });
      expect(resConfig.status).toBe(403);

      const financeToken = makeToken('adm-fin-1', 'admin');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'adm-fin-1',
        role: 'admin',
        is_active: true,
        admin_permissions: ['finance_ops'],
      } as any);
      prismaMock.order.aggregate.mockResolvedValueOnce({ _sum: { total_amount: 5000 } } as any);
      prismaMock.ledgerEntry.aggregate.mockResolvedValueOnce({ _sum: { credit: 5000 } } as any);

      const resRecon = await request(app)
        .get('/api/admin/ledger/reconcile')
        .set('Authorization', `Bearer ${financeToken}`);
      expect(resRecon.status).toBe(200);
      expect(resRecon.body.data.withinSlo).toBe(true);
    });

    it('propagates SHED_RECOMMENDATIONS kill-switch via configCache on PUT /api/admin/config', async () => {
      await invalidateConfigCache();
      const superToken = makeToken('adm-super-1', 'admin');
      prismaMock.user.findUnique.mockResolvedValue({
        id: 'adm-super-1',
        role: 'admin',
        is_active: true,
        admin_permissions: ['super_admin'],
      } as any);
      prismaMock.adminConfig.upsert.mockResolvedValue({ key: 'SHED_RECOMMENDATIONS', value: 'true' } as any);
      prismaMock.adminAuditLog.create.mockResolvedValue({ id: 'audit-1' } as any);

      const res = await request(app)
        .put('/api/admin/config')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ configs: [{ key: 'SHED_RECOMMENDATIONS', value: 'true' }] });

      expect(res.status).toBe(200);
      expect(await isKillSwitchEnabled('SHED_RECOMMENDATIONS')).toBe(true);
    });
  });
});
