import crypto from 'node:crypto';
import { prisma } from '../utils/prisma.js';
import { getIO } from '../socket.js';
import { cancelOrderTimeout, assignmentQueue, notificationQueue, refundQueue } from '../jobs/queues.js';
import { enqueueWhatsAppAlerts } from './whatsapp.service.js';
import { findRestaurantUserByRestaurantId } from '../utils/restaurantPartner.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
import { recordOrderCaptureLedger } from './ledger.service.js';
export function isRazorpayConfigured() {
    return Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
}
export function getRazorpayAuthHeader() {
    return 'Basic ' + Buffer.from(`${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`).toString('base64');
}
/**
 * Constant-time string comparison guarding against length mismatches so
 * `crypto.timingSafeEqual` never throws on malformed signatures.
 */
export function timingSafeStringEqual(expected, actual) {
    if (!expected || !actual || typeof expected !== 'string' || typeof actual !== 'string') {
        return false;
    }
    const a = Buffer.from(expected.trim(), 'utf8');
    const b = Buffer.from(actual.trim(), 'utf8');
    if (a.length !== b.length) {
        return false;
    }
    return crypto.timingSafeEqual(a, b);
}
export function verifyRazorpayPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature, secret) {
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature || !secret) {
        return false;
    }
    const expected = crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');
    return timingSafeStringEqual(expected, razorpaySignature);
}
export function verifyRazorpayWebhookSignature(rawBody, signature, secret) {
    if (!rawBody || !signature || !secret) {
        return false;
    }
    const expected = crypto
        .createHmac('sha256', secret)
        .update(rawBody)
        .digest('hex');
    return timingSafeStringEqual(expected, signature);
}
/**
 * Atomically transitions an online-paid `pending` order to `restaurant_confirmed`,
 * cancels its checkout timeout, notifies the kitchen/customer/admin, and prevents
 * cancelled or timed-out orders from being resurrected (queuing a refund instead).
 */
export async function confirmPaidOrder(params) {
    const { order, razorpayPaymentId } = params;
    const claimed = await prisma.order.updateMany({
        where: {
            id: order.id,
            status: 'pending',
            payment_status: { notIn: ['success', 'refunded'] },
        },
        data: {
            payment_status: 'success',
            razorpay_payment_id: razorpayPaymentId,
            status: 'restaurant_confirmed',
        },
    });
    if (claimed.count === 1) {
        await enqueueOutboxEvent(prisma, {
            aggregateType: 'Order',
            aggregateId: order.id,
            topic: 'payment.succeeded',
            payload: {
                razorpayPaymentId,
                customerId: order.customer_id,
                restaurantId: order.restaurant_id,
                totalAmount: Number(order.total_amount || 0),
            },
        });
        await cancelOrderTimeout(order.id);
        await recordOrderCaptureLedger(order).catch(() => undefined);
        if (!order.delivery_partner_id) {
            await assignmentQueue.add('assign-partner', { orderId: order.id });
        }
        try {
            const io = getIO();
            const confirmedPayload = {
                orderId: order.id,
                status: 'restaurant_confirmed',
                payment_status: 'success',
                created_at: order.created_at,
                totalAmount: Number(order.total_amount || 0),
                customer: order.customer ? { name: order.customer.name, phone: order.customer.phone } : undefined,
                restaurant: order.restaurant,
                order_items: order.order_items,
            };
            io.to(`restaurant_${order.restaurant_id}`).emit('order:created', confirmedPayload);
            io.to(`restaurant_${order.restaurant_id}`).emit('order:restaurant_confirmed', confirmedPayload);
            io.to(`customer_${order.customer_id}`).emit('order:restaurant_confirmed', confirmedPayload);
            io.to('admin').emit('order:restaurant_confirmed', confirmedPayload);
        }
        catch {
            // Socket may not be active in isolated unit tests
        }
        await notificationQueue.add('notify', {
            type: 'both',
            userId: order.customer_id,
            userRole: 'customer',
            title: 'Order Confirmed',
            body: 'Payment confirmed! Your order has been sent to the restaurant.',
            data: { type: 'order_status', orderId: order.id, status: 'restaurant_confirmed' },
        });
        const restaurantUser = await findRestaurantUserByRestaurantId(order.restaurant_id);
        if (restaurantUser) {
            await notificationQueue.add('notify', {
                type: 'both',
                userId: restaurantUser.id,
                userRole: 'restaurant_partner',
                title: 'New Paid Order Confirmed!',
                body: `Order #${order.id.slice(0, 8).toUpperCase()} paid (₹${Number(order.total_amount || 0).toFixed(2)}) and confirmed.`,
                data: { type: 'order_created', orderId: order.id },
            });
        }
        try {
            await enqueueWhatsAppAlerts(order.id);
        }
        catch (whatsappErr) {
            console.error(`[WhatsApp] Failed to enqueue alerts after payment for order ${order.id}:`, whatsappErr);
        }
        return { outcome: 'confirmed', orderId: order.id };
    }
    const latest = await prisma.order.findUnique({ where: { id: order.id } });
    if (latest && ['cancelled', 'rejected'].includes(latest.status)) {
        if (latest.payment_status !== 'success' && latest.payment_status !== 'refunded') {
            const markedPaid = await prisma.order.updateMany({
                where: {
                    id: latest.id,
                    payment_status: { notIn: ['success', 'refunded'] },
                },
                data: {
                    payment_status: 'success',
                    razorpay_payment_id: razorpayPaymentId,
                },
            });
            if (markedPaid.count === 1) {
                await refundQueue.add('refund-order', {
                    orderId: latest.id,
                    reason: 'Payment captured after order cancellation or timeout',
                });
            }
            return { outcome: 'refund_queued', orderId: latest.id };
        }
        return { outcome: 'already_confirmed', orderId: latest.id };
    }
    if (latest?.payment_status === 'success') {
        return { outcome: 'already_confirmed', orderId: latest.id };
    }
    return { outcome: 'not_eligible', orderId: order.id };
}
//# sourceMappingURL=paymentLifecycle.service.js.map