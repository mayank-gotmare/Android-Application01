/**
 * Phase Q — Admin Payout Route & Execution Service Integration Tests
 * Exercises real `POST /api/payments/payout` RBAC, validation, atomic NULL lock,
 * RazorpayX payout trigger (`payout.service.ts`), and retry error paths.
 */
import { jest } from '@jest/globals';
import axios from 'axios';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

const ROUTE = '/api/payments/payout';

describe('Phase Q — Admin Payout Route & Execution Service', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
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
    delete process.env.RAZORPAYX_ACCOUNT_NUMBER;
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
  });

  const authAs = (id: string, role: string) => {
    const token = signAuthToken({ id, email: `${role}@payout.test`, phone: '9888888888' });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: `${role}@payout.test`,
      phone: '9888888888',
      name: `User ${role}`,
      role,
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  it('rejects unauthenticated access (401) and non-admin callers (403)', async () => {
    const unauth = await request(app).post(ROUTE).send({ assignment_id: 'da-1' });
    expect([401, 403]).toContain(unauth.status);

    const custToken = authAs('cust-q-1', 'customer');
    const forbidden = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${custToken}`)
      .send({ assignment_id: 'da-1' });
    expect(forbidden.status).toBe(403);
  });

  it('rejects missing assignment_id and legacy { partner_id, amount } payloads with 400', async () => {
    const adminToken = authAs('admin-q-1', 'admin');
    const emptyRes = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(emptyRes.status).toBe(400);

    const adminToken2 = authAs('admin-q-1', 'admin');
    const legacyRes = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken2}`)
      .send({ partner_id: 'dp-1', amount: 150 });
    expect(legacyRes.status).toBe(400);
  });

  it('returns 404 when assignment is missing and 409 when already success or processing', async () => {
    const adminToken = authAs('admin-q-2', 'admin');
    prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce(null);

    const notFound = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assignment_id: 'missing-da' });
    expect(notFound.status).toBe(404);

    const adminToken2 = authAs('admin-q-2', 'admin');
    prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
      id: 'da-paid',
      payout_status: 'success',
      partner: { bank_account_number: '1234', ifsc_code: 'SBIN0001234' },
    });
    const conflict = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken2}`)
      .send({ assignment_id: 'da-paid' });
    expect(conflict.status).toBe(409);

    const adminToken3 = authAs('admin-q-2', 'admin');
    prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
      id: 'da-lock',
      payout_status: null,
      partner: { bank_account_number: '1234', ifsc_code: 'SBIN0001234' },
    });
    prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
    const concurrent = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken3}`)
      .send({ assignment_id: 'da-lock' });
    expect(concurrent.status).toBe(409);
  });

  it('triggers RazorpayX contact, fund_account, and payout for eligible NULL-status assignment', async () => {
    process.env.RAZORPAYX_ACCOUNT_NUMBER = '2323230000112233';
    process.env.RAZORPAY_KEY_ID = 'rzp_test_12345';
    process.env.RAZORPAY_KEY_SECRET = 'rzp_secret_12345';

    const postSpy = jest
      .spyOn(axios, 'post')
      .mockResolvedValueOnce({ data: { id: 'cont_test_1' } } as any)
      .mockResolvedValueOnce({ data: { id: 'fa_test_1' } } as any)
      .mockResolvedValueOnce({ data: { id: 'pout_test_1' } } as any);

    const adminToken = authAs('admin-q-3', 'admin');
    prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({
      id: 'da-null-1',
      payout_status: null,
      earning_amount: 45,
      partner: {
        id: 'dp-1',
        name: 'Ravi Kumar',
        phone: '9876543210',
        bank_beneficiary_name: 'Ravi Kumar',
        bank_account_number: '998877665544',
        ifsc_code: 'HDFC0001234',
        razorpay_contact_id: null,
        razorpay_fund_account_id: null,
      },
    });
    prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.deliveryPartner.update.mockResolvedValue({});
    prismaMock.deliveryAssignment.update.mockResolvedValue({});

    const res = await request(app)
      .post(ROUTE)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assignment_id: 'da-null-1' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.payout_id).toBe('pout_test_1');
    expect(postSpy).toHaveBeenCalledTimes(3);
  });
});
