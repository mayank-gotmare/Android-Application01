import crypto from 'node:crypto';
import { Queue, Worker } from '../utils/memoryQueue.js';
import { prisma } from '../utils/prisma.js';
import { getIO } from '../socket.js';
import { scheduleOrderTimeout } from './queues.js';
export const orderDelayQueue = new Queue('order-delay');
/**
 * Schedules both the T+60s IVR unacknowledged-order check and the T+5m auto-cancel timeout.
 */
export async function scheduleOrderAckAndTimeout(orderId, timeoutMins = 5) {
    await orderDelayQueue.add('ivr-ack-check', { orderId }, { delay: 60_000, jobId: `ivr-${orderId}` });
    await scheduleOrderTimeout(orderId, Math.max(1, timeoutMins) * 60_000);
}
/**
 * Triggers an automated IVR voice call fallback if an order remains unacknowledged at T+60s.
 */
export async function triggerIvrVoiceFallback(orderId) {
    const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
            restaurant: { select: { id: true, name: true, phone: true } },
        },
    });
    if (!order)
        return { triggered: false, reason: 'order_not_found' };
    if (order.status !== 'pending') {
        return { triggered: false, reason: `already_${order.status}` };
    }
    const targetPhone = order.restaurant?.phone;
    if (!targetPhone)
        return { triggered: false, reason: 'no_restaurant_phone' };
    const ivrUrl = process.env.IVR_WEBHOOK_URL;
    if (ivrUrl) {
        try {
            await fetch(ivrUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    orderId: order.id,
                    restaurantId: order.restaurant_id,
                    restaurantName: order.restaurant?.name,
                    phone: targetPhone,
                    message: `New Tastifyy order ${order.id.slice(0, 8)} is waiting for confirmation.`,
                }),
                signal: AbortSignal.timeout(5000),
            });
        }
        catch (err) {
            console.warn('[IVR Fallback] Webhook dispatch failed:', err);
        }
    }
    else {
        console.log(`[IVR-FALLBACK] Calling restaurant ${order.restaurant?.name} (${targetPhone}) for unacknowledged order ${order.id}`);
    }
    try {
        getIO().to('admin').emit('order:ivr_triggered', {
            orderId: order.id,
            restaurantId: order.restaurant_id,
            phone: targetPhone,
        });
    }
    catch {
        // Non-fatal
    }
    return { triggered: true };
}
/**
 * Dispatches an HMAC-SHA256 signed webhook to a restaurant's configured `pos_webhook_url`.
 */
export async function dispatchPosWebhook(restaurantId, event, payload) {
    try {
        const restaurant = await prisma.restaurant.findUnique({
            where: { id: restaurantId },
            select: { pos_webhook_url: true },
        });
        const webhookUrl = restaurant?.pos_webhook_url;
        if (!webhookUrl)
            return { sent: false };
        const body = JSON.stringify({ event, restaurantId, timestamp: new Date().toISOString(), data: payload });
        const secret = process.env.POS_WEBHOOK_SECRET || process.env.JWT_SECRET || 'tastifyy_pos_secret';
        const signature = crypto.createHmac('sha256', secret).update(body).digest('hex');
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Tastifyy-Event': event,
                'X-Tastifyy-Signature': signature,
            },
            body,
            signal: AbortSignal.timeout(5000),
        });
        return { sent: response.ok, status: response.status };
    }
    catch (err) {
        console.warn(`[POS Webhook] Failed for restaurant ${restaurantId}:`, err);
        return { sent: false };
    }
}
export const orderDelayWorker = new Worker('order-delay', async (job) => {
    if (job.name === 'ivr-ack-check' && job.data?.orderId) {
        await triggerIvrVoiceFallback(job.data.orderId);
    }
});
//# sourceMappingURL=delayQueue.js.map