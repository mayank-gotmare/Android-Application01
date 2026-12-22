import { Worker } from '../utils/memoryQueue.js';
import { prisma } from '../utils/prisma.js';
import { getIO } from '../socket.js';
import { processRefund } from '../controllers/payment.controller.js';
import { triggerPayoutForAssignment } from '../services/payout.service.js';
import { sendOTP, sendDeliveryOTP } from '../services/sms.service.js';
import { sendPushNotification, createNotification, dispatchNotificationWithFallback } from '../services/notification.service.js';
import { assignDeliveryPartner } from '../services/assignment.service.js';
import { processWhatsAppAlert } from '../services/whatsapp.service.js';
import { processBulkImportCsv } from '../services/menuCache.service.js';
/**
 * Atomically cancels a timed-out order, refunds online captures, restores stock,
 * cancels open rider assignments, and records a nullable-admin system audit entry.
 */
export async function cancelTimedOutOrder(orderId, allowedStatuses = ['pending', 'restaurant_confirmed']) {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order || !allowedStatuses.includes(order.status)) {
        return false;
    }
    const claimed = await prisma.order.updateMany({
        where: {
            id: orderId,
            status: { in: allowedStatuses },
        },
        data: {
            status: 'cancelled',
            cancelled_by: 'admin',
            cancellation_reason: 'Restaurant did not respond in time',
        },
    });
    if (claimed.count !== 1) {
        return false;
    }
    console.log(`[Order Timeout] Order ${orderId} timed out. Auto-cancelled.`);
    if (order.payment_status === 'success' && order.razorpay_payment_id) {
        console.log(`[Order Timeout] Processing refund for order ${orderId}`);
        try {
            const refundResult = await processRefund(orderId, 'Restaurant did not respond in time');
            if (!refundResult.success) {
                console.error(`[Order Timeout] Refund failed for ${orderId}: ${refundResult.error}`);
            }
        }
        catch (e) {
            console.error(`[Order Timeout] Refund exception for ${orderId}:`, e);
        }
    }
    const items = await prisma.orderItem.findMany({ where: { order_id: orderId } });
    for (const item of items) {
        await prisma.menuItem.updateMany({
            where: {
                id: item.menu_item_id,
                stock_quantity: { not: null },
            },
            data: {
                stock_quantity: { increment: item.quantity },
            },
        });
    }
    await prisma.deliveryAssignment.updateMany({
        where: { order_id: orderId, status: { not: 'delivered' } },
        data: { status: 'cancelled' },
    });
    try {
        await prisma.adminAuditLog.create({
            data: {
                admin_id: null,
                action: 'ORDER_TIMEOUT_AUTO_CANCEL',
                target_type: 'Order',
                target_id: orderId,
                details: {
                    actor: 'system',
                    reason: 'Restaurant did not respond in time',
                    payment_status: order.payment_status,
                },
            },
        });
    }
    catch (e) {
        console.error('[Order Timeout] Failed to write audit log', e);
    }
    try {
        const io = getIO();
        const payload = {
            orderId,
            status: 'cancelled',
            cancellation_reason: 'Restaurant did not respond in time',
        };
        io.to(`customer_${order.customer_id}`).emit('order:cancelled', payload);
        io.to(`restaurant_${order.restaurant_id}`).emit('order:cancelled', payload);
        io.to('admin').emit('order:cancelled', payload);
    }
    catch (e) {
        console.error('[Order Timeout] Socket emit failed', e);
    }
    return true;
}
// Order Timeout Worker
export const orderTimeoutWorker = new Worker('order-timeout', async (job) => {
    await cancelTimedOutOrder(job.data.orderId, ['pending', 'restaurant_confirmed']);
});
// Payout Worker
export const payoutWorker = new Worker('delivery-payout', async (job) => {
    const { assignment_id } = job.data;
    console.log(`[Payout Worker] Triggering payout for assignment ${assignment_id}`);
    const result = await triggerPayoutForAssignment(assignment_id, { retryTag: job.id });
    if (!result.ok) {
        if (result.status >= 500) {
            throw new Error(result.message);
        }
        console.warn(`[Payout Worker] Non-retryable payout skip for ${assignment_id}: ${result.message}`);
    }
});
// SMS Worker
export const smsWorker = new Worker('sms', async (job) => {
    const { type, phone, otp } = job.data;
    console.log(`[SMS Worker] Sending ${type} OTP to ${phone}`);
    let success = false;
    if (type === 'auth') {
        success = await sendOTP(phone, otp);
    }
    else if (type === 'delivery') {
        success = await sendDeliveryOTP(phone, otp);
    }
    if (!success) {
        throw new Error(`Failed to send SMS to ${phone} (type: ${type})`);
    }
});
// Notification Worker
export const notificationWorker = new Worker('notification', async (job) => {
    const { type, userId, userRole, title, body, data } = job.data;
    console.log(`[Notification Worker] Sending ${type} to ${userId}`);
    if (type === 'push_only' || type === 'both') {
        await sendPushNotification(userId, title, body, data);
    }
    if (type === 'db_only' || type === 'both') {
        await createNotification(userId, userRole, 'system', title, body, data);
    }
});
// WhatsApp worker: failures are persisted and retried without affecting the order.
export const whatsappWorker = new Worker('whatsapp-alert', async (job) => {
    await processWhatsAppAlert(job.data.logId);
});
// Assignment Worker
export const assignmentWorker = new Worker('assignment', async (job) => {
    const { orderId } = job.data;
    console.log(`[Assignment Worker] Processing assignment for order ${orderId}`);
    await assignDeliveryPartner(orderId);
});
// Refund Worker
export const refundWorker = new Worker('refund', async (job) => {
    const { orderId, reason } = job.data;
    console.log(`[Refund Worker] Processing refund for order ${orderId}`);
    const refundResult = await processRefund(orderId, reason);
    if (!refundResult.success) {
        console.error(`[Refund Worker] Refund failed for ${orderId}: ${refundResult.error}`);
        throw new Error(`Refund failed: ${refundResult.error}`);
    }
});
// Menu Bulk Import Worker
export const menuImportWorker = new Worker('menu-bulk-import', async (job) => {
    const { restaurantId, csvContent, jobId } = job.data;
    console.log(`[MenuImport Worker] Processing bulk import job ${jobId} for restaurant ${restaurantId}`);
    await processBulkImportCsv({ restaurantId, csvContent, jobId });
});
// Phase 4 Priority Notification Workers (Transactional vs Marketing)
export const transactionalNotificationWorker = new Worker('notif-transactional', async (job) => {
    const { userId, userRole, eventId, title, body, data } = job.data;
    await dispatchNotificationWithFallback({
        userId,
        userRole: userRole || 'customer',
        eventId,
        priority: 'transactional',
        title,
        body,
        data,
    });
});
export const marketingNotificationWorker = new Worker('notif-marketing', async (job) => {
    const { userId, userRole, eventId, title, body, data } = job.data;
    await dispatchNotificationWithFallback({
        userId,
        userRole: userRole || 'customer',
        eventId,
        priority: 'marketing',
        title,
        body,
        data,
    });
});
//# sourceMappingURL=workers.js.map