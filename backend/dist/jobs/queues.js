import { Queue } from '../utils/memoryQueue.js';
// import { redisClient } from '../utils/redis.js'; // Disabled to avoid Redis dependency
// Order Timeout Queue: Handles auto-cancellation if restaurant doesn't respond
export const orderTimeoutQueue = new Queue('order-timeout');
export async function scheduleOrderTimeout(orderId, delayMs) {
    await orderTimeoutQueue.add('check-timeout', { orderId }, {
        delay: delayMs,
        jobId: `timeout-${orderId}` // Idempotent key so we can easily cancel it
    });
}
export async function cancelOrderTimeout(orderId) {
    const job = await orderTimeoutQueue.getJob(`timeout-${orderId}`);
    if (job) {
        await job.remove();
    }
}
// Delivery Payout Queue: Handles triggering RazorpayX payout after delivery
export const payoutQueue = new Queue('delivery-payout');
// SMS Queue: Handles asynchronous Auth and Delivery SMS sending
export const smsQueue = new Queue('sms');
// Notification Queues: Priority separation (Transactional vs Marketing)
export const notificationQueue = new Queue('notification');
export const transactionalNotificationQueue = new Queue('notif-transactional');
export const marketingNotificationQueue = new Queue('notif-marketing');
// WhatsApp order alerts: provider calls run in a worker.
export const whatsappQueue = new Queue('whatsapp-alert');
// Assignment Queue: Handles geospatial delivery partner assignment
export const assignmentQueue = new Queue('assignment');
// Refund Queue: Handles Razorpay refunds asynchronously
export const refundQueue = new Queue('refund');
// Menu Bulk Import Queue: Handles async CSV menu imports
export const menuImportQueue = new Queue('menu-bulk-import');
//# sourceMappingURL=queues.js.map