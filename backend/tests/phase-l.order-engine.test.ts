/**
 * Phase L — Centralized Order State Machine Integration Tests
 * Exercises real `PUT /api/orders/:id/status` RBAC, state transitions, unpaid online guard,
 * customer cancellation window, stock restoration, assignment cancellation, and delivery OTP check.
 */
import { jest } from '@jest/globals';
import { mockReset } from 'jest-mock-extended';
import request from 'supertest';
import { prismaMock } from './__mocks__/prisma.js';

describe('Phase L — Real Order State Machine & RBAC', () => {
  let app: any;
  let signAuthToken: (user: { id: string; email?: string; phone?: string }) => string;

  beforeAll(async () => {
    app = (await import('../src/index.js')).default;
    ({ signAuthToken } = await import('../src/utils/jwt.js'));
  });

  afterEach(() => {
    mockReset(prismaMock);
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  const authFor = (id: string, role: string, phone = '9000000022') => {
    const token = signAuthToken({ id, email: `${role}@order.test`, phone });
    prismaMock.user.findUnique.mockResolvedValue({
      id,
      email: `${role}@order.test`,
      phone,
      name: `User ${role}`,
      role,
      is_active: true,
      profile_photo_url: null,
    });
    return token;
  };

  it('returns 401 without authentication', async () => {
    const res = await request(app).put('/api/orders/order-1/status').send({ status: 'preparing' });
    expect([401, 403]).toContain(res.status);
  });

  it('allows customer to cancel pending COD order and restores item stock', async () => {
    const token = authFor('cust-l-1', 'customer');
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-1',
      customer_id: 'cust-l-1',
      restaurant_id: 'rest-1',
      status: 'pending',
      payment_method: 'cod',
      payment_status: 'pending',
      order_items: [{ menu_item_id: 'item-1', quantity: 2 }],
      customer: { phone: '9000000022' },
    });
    prismaMock.order.update.mockResolvedValueOnce({
      id: 'ord-l-1',
      status: 'cancelled',
      payment_status: 'pending',
      cancelled_by: 'customer',
    });
    prismaMock.restaurantPartner.findFirst.mockResolvedValueOnce(null);
    prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 0 });
    prismaMock.menuItem.updateMany.mockResolvedValueOnce({ count: 1 });

    const res = await request(app)
      .put('/api/orders/ord-l-1/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled', cancellation_reason: 'Changed mind' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('cancelled');
    expect(prismaMock.menuItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { stock_quantity: { increment: 2 } },
      })
    );
    expect(prismaMock.deliveryAssignment.updateMany).toHaveBeenCalled();
  });

  it('blocks customer from cancelling once food is preparing (403 FORBIDDEN)', async () => {
    const token = authFor('cust-l-2', 'customer');
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-2',
      customer_id: 'cust-l-2',
      restaurant_id: 'rest-1',
      status: 'preparing',
      payment_method: 'cod',
      order_items: [],
    });

    const res = await request(app)
      .put('/api/orders/ord-l-2/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled' });

    expect(res.status).toBe(403);
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it('blocks restaurant from confirming unpaid online order (400 PAYMENT_PENDING)', async () => {
    const token = authFor('rest-l-1', 'restaurant_partner', '9111111122');
    prismaMock.restaurantPartner.findMany.mockResolvedValueOnce([
      { restaurant_id: 'rest-1', is_active: true, phone: '9111111122' },
    ]);
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-3',
      restaurant_id: 'rest-1',
      status: 'pending',
      payment_method: 'upi',
      payment_status: 'processing',
      order_items: [],
    });

    const res = await request(app)
      .put('/api/orders/ord-l-3/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'restaurant_confirmed' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PAYMENT_PENDING');
    expect(prismaMock.order.update).not.toHaveBeenCalled();
  });

  it('blocks illegal state machine transitions such as delivered -> cancelled with 400', async () => {
    const token = authFor('admin-l-1', 'admin');
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-4',
      status: 'delivered',
      payment_method: 'cod',
      order_items: [],
    });

    const res = await request(app)
      .put('/api/orders/ord-l-4/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'cancelled' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('enforces 4-digit delivery OTP when delivery partner transitions out_for_delivery -> delivered', async () => {
    const token = authFor('rider-l-1', 'delivery_partner', '9222222233');
    prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-l-1', user_id: 'rider-l-1' });
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-5',
      customer_id: 'cust-l-5',
      restaurant_id: 'rest-1',
      delivery_partner_id: 'dp-l-1',
      status: 'out_for_delivery',
      payment_method: 'cod',
      payment_status: 'pending',
      delivery_otp: '8429',
      order_items: [],
    });

    const wrongRes = await request(app)
      .put('/api/orders/ord-l-5/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'delivered', otp: '1111' });

    expect(wrongRes.status).toBe(400);
    expect(wrongRes.body.error.code).toBe('INVALID_OTP');

    prismaMock.deliveryPartner.findUnique.mockResolvedValueOnce({ id: 'dp-l-1', user_id: 'rider-l-1' });
    prismaMock.order.findFirst.mockResolvedValueOnce({
      id: 'ord-l-5',
      customer_id: 'cust-l-5',
      restaurant_id: 'rest-1',
      delivery_partner_id: 'dp-l-1',
      status: 'out_for_delivery',
      payment_method: 'cod',
      payment_status: 'pending',
      delivery_otp: '8429',
      order_items: [],
    });
    prismaMock.order.update.mockResolvedValueOnce({
      id: 'ord-l-5',
      status: 'delivered',
      payment_status: 'success',
    });
    prismaMock.deliveryAssignment.updateMany.mockResolvedValueOnce({ count: 1 });
    prismaMock.deliveryAssignment.findUnique.mockResolvedValueOnce({ id: 'da-l-5' });
    prismaMock.restaurantPartner.findFirst.mockResolvedValueOnce(null);

    const okRes = await request(app)
      .put('/api/orders/ord-l-5/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'delivered', otp: '8429' });

    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('delivered');
    expect(okRes.body.data.payment_status).toBe('success');
  });
});
