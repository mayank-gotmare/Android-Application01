import { prisma } from '../utils/prisma.js';
import { confirmPaidOrder } from '../services/paymentLifecycle.service.js';
import { paymentRouter } from '../services/paymentRouter.service.js';
import { processRefund } from '../controllers/payment.controller.js';
import { adjustStockHash } from '../services/menuCache.service.js';
import { releaseCouponBudget } from '../services/pricing.service.js';
let reconcilerTimer = null;
let reconcileInFlight = false;
/**
 * Polls gateways for online-payment orders stuck in pending/processing > 2 minutes
 * so missed webhooks still confirm, late captures auto-refund, and abandoned orders clean up.
 */
export async function reconcilePendingPaymentsOnce() {
    if (reconcileInFlight) {
        return { checked: 0, confirmed: 0, lateRefunded: 0, abandonedCancelled: 0 };
    }
    reconcileInFlight = true;
    let checked = 0;
    let confirmed = 0;
    let lateRefunded = 0;
    let abandonedCancelled = 0;
    try {
        const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
        const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);
        const pendingOrders = await prisma.order.findMany({
            where: {
                payment_method: { not: 'cod' },
                payment_status: { in: ['pending', 'processing'] },
                created_at: { lt: twoMinutesAgo },
            },
            include: {
                restaurant: true,
                customer: { select: { name: true, phone: true } },
                order_items: true,
            },
            take: 25,
        });
        for (const order of pendingOrders) {
            checked += 1;
            const gatewayOrderId = order.razorpay_order_id;
            const gatewayStatus = gatewayOrderId
                ? await paymentRouter.fetchOrderPaymentStatus(gatewayOrderId, order.payment_gateway)
                : { status: 'unknown' };
            if ((gatewayStatus.status === 'captured' || gatewayStatus.status === 'authorized') && gatewayStatus.paymentId) {
                if (order.status === 'pending') {
                    const outcome = await confirmPaidOrder({ order, razorpayPaymentId: gatewayStatus.paymentId });
                    if (outcome.outcome === 'confirmed')
                        confirmed += 1;
                }
                else if (order.status === 'cancelled') {
                    await prisma.order.update({
                        where: { id: order.id },
                        data: { payment_status: 'success', razorpay_payment_id: gatewayStatus.paymentId },
                    }).catch(() => undefined);
                    await processRefund(order.id, 'Late-captured payment auto-refund').catch(() => undefined);
                    lateRefunded += 1;
                }
                continue;
            }
            if (gatewayStatus.status === 'failed' || order.created_at < fifteenMinutesAgo) {
                if (order.status === 'pending') {
                    const updated = await prisma.order.updateMany({
                        where: { id: order.id, status: 'pending', payment_status: { in: ['pending', 'processing'] } },
                        data: {
                            status: 'cancelled',
                            payment_status: 'failed',
                            cancelled_by: 'admin',
                            cancellation_reason: gatewayStatus.status === 'failed' ? 'Payment failed' : 'Payment abandoned',
                        },
                    });
                    if (updated.count === 1) {
                        abandonedCancelled += 1;
                        const deltas = [];
                        for (const item of order.order_items || []) {
                            await prisma.menuItem.updateMany({
                                where: { id: item.menu_item_id, stock_quantity: { not: null } },
                                data: { stock_quantity: { increment: item.quantity } },
                            });
                            deltas.push({ menu_item_id: item.menu_item_id, delta: item.quantity });
                        }
                        await adjustStockHash(order.restaurant_id, deltas);
                        await releaseCouponBudget(order.coupon_id);
                    }
                }
            }
        }
    }
    catch (err) {
        console.error('[PaymentReconciler] Poll failed:', err);
    }
    finally {
        reconcileInFlight = false;
    }
    return { checked, confirmed, lateRefunded, abandonedCancelled };
}
export function startPaymentReconciler(intervalMs = 60_000) {
    if (reconcilerTimer)
        return;
    reconcilerTimer = setInterval(() => {
        void reconcilePendingPaymentsOnce();
    }, intervalMs);
    reconcilerTimer.unref?.();
}
export function stopPaymentReconciler() {
    if (reconcilerTimer) {
        clearInterval(reconcilerTimer);
        reconcilerTimer = null;
    }
}
export function isPaymentReconcilerActive() {
    return reconcilerTimer !== null;
}
//# sourceMappingURL=paymentReconciler.js.map