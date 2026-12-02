import { prisma } from '../utils/prisma.js';
import { cancelTimedOutOrder } from './workers.js';
import { whatsappQueue, refundQueue } from './queues.js';
let sweeperTimer = null;
let sweepInFlight = false;
/**
 * Executes one durable recovery sweep over PostgreSQL state so Render restarts or
 * ephemeral timers never strand pending orders, WhatsApp alert retries, or refunds.
 */
export async function runRecoverySweepOnce() {
    if (sweepInFlight) {
        return { expiredOrdersCancelled: 0, whatsappRetriesQueued: 0, stalledRefundsQueued: 0 };
    }
    sweepInFlight = true;
    let expiredOrdersCancelled = 0;
    let whatsappRetriesQueued = 0;
    let stalledRefundsQueued = 0;
    try {
        // 1. Expired pending orders beyond ORDER_ACCEPT_TIMEOUT_MINS
        const timeoutConfig = await prisma.adminConfig.findUnique({ where: { key: 'ORDER_ACCEPT_TIMEOUT_MINS' } });
        const parsedMins = Number(timeoutConfig?.value);
        const timeoutMins = Number.isFinite(parsedMins) && parsedMins > 0 ? parsedMins : 5;
        const orderCutoff = new Date(Date.now() - timeoutMins * 60 * 1000);
        const staleOrders = await prisma.order.findMany({
            where: {
                status: 'pending',
                created_at: { lt: orderCutoff },
            },
            select: { id: true },
            take: 25,
        });
        for (const stale of staleOrders) {
            const cancelled = await cancelTimedOutOrder(stale.id, ['pending']);
            if (cancelled)
                expiredOrdersCancelled += 1;
        }
        // 2. Due WhatsApp alert retries persisted in Postgres
        const dueAlerts = await prisma.whatsAppNotificationLog.findMany({
            where: {
                status: 'failed',
                next_retry_at: { lte: new Date() },
                attempts: { lt: 3 },
            },
            select: { id: true, attempts: true },
            take: 25,
        });
        for (const alertLog of dueAlerts) {
            await whatsappQueue.add('send', { logId: alertLog.id }, { jobId: `whatsapp-sweep-${alertLog.id}-${alertLog.attempts}` });
            whatsappRetriesQueued += 1;
        }
        // 3. Stalled refund_pending orders older than 5 minutes
        const refundCutoff = new Date(Date.now() - 5 * 60 * 1000);
        const stalledRefunds = await prisma.order.findMany({
            where: {
                refund_status: 'refund_pending',
                payment_status: 'success',
                razorpay_payment_id: { not: null },
                updated_at: { lt: refundCutoff },
            },
            select: { id: true, cancellation_reason: true },
            take: 10,
        });
        for (const stalled of stalledRefunds) {
            await refundQueue.add('refund-order', { orderId: stalled.id, reason: stalled.cancellation_reason || 'Recovered refund retry' }, { jobId: `refund-sweep-${stalled.id}-${Date.now()}` });
            stalledRefundsQueued += 1;
        }
    }
    catch (err) {
        console.error('[Recovery Sweeper] Sweep iteration failed:', err);
    }
    finally {
        sweepInFlight = false;
    }
    return { expiredOrdersCancelled, whatsappRetriesQueued, stalledRefundsQueued };
}
export function startRecoverySweeper(intervalMs = 60_000) {
    if (sweeperTimer)
        return;
    sweeperTimer = setInterval(() => {
        runRecoverySweepOnce().catch((err) => console.error('[Recovery Sweeper] Tick error:', err));
    }, intervalMs);
    sweeperTimer.unref?.();
    console.log(`[Recovery Sweeper] Started durable DB sweeper (${intervalMs}ms interval).`);
}
export function stopRecoverySweeper() {
    if (sweeperTimer) {
        clearInterval(sweeperTimer);
        sweeperTimer = null;
    }
}
export function isSweeperActive() {
    return sweeperTimer !== null;
}
//# sourceMappingURL=sweeper.js.map