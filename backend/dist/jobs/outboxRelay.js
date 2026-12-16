import { prisma } from '../utils/prisma.js';
import { logger } from '../utils/logger.js';
import { incOutboxMetric } from '../utils/metrics.js';
import { claimAndProcessEvent } from '../utils/outbox.js';
import { indexRestaurantById } from './searchIndexer.js';
let relayTimer = null;
let relayInFlight = false;
let missingTableWarned = false;
const MAX_RELAY_ATTEMPTS = 5;
export async function runOutboxRelayOnce() {
    if (relayInFlight) {
        return { polled: 0, published: 0, retried: 0, failed: 0 };
    }
    if (typeof prisma.outboxEvent?.findMany !== 'function') {
        return { polled: 0, published: 0, retried: 0, failed: 0 };
    }
    relayInFlight = true;
    let published = 0;
    let retried = 0;
    let failed = 0;
    let polled = 0;
    try {
        const now = new Date();
        const pendingEvents = await prisma.outboxEvent.findMany({
            where: {
                status: 'pending',
                OR: [{ next_retry_at: null }, { next_retry_at: { lte: now } }],
            },
            orderBy: { created_at: 'asc' },
            take: 50,
        });
        if (!Array.isArray(pendingEvents)) {
            return { polled: 0, published: 0, retried: 0, failed: 0 };
        }
        polled = pendingEvents.length;
        for (const ev of pendingEvents) {
            try {
                await claimAndProcessEvent(ev.id, 'outbox-relay', async () => {
                    if (ev.topic === 'restaurant.updated' ||
                        ev.topic === 'restaurant.activated' ||
                        ev.topic === 'menu.updated' ||
                        ev.topic === 'review.published') {
                        await indexRestaurantById(ev.aggregate_id);
                    }
                    logger.info('outbox_event_relayed', {
                        eventId: ev.id,
                        topic: ev.topic,
                        aggregateType: ev.aggregate_type,
                        aggregateId: ev.aggregate_id,
                    });
                });
                await prisma.outboxEvent.update({
                    where: { id: ev.id },
                    data: {
                        status: 'published',
                        published_at: new Date(),
                    },
                });
                incOutboxMetric(ev.topic, 'published');
                published += 1;
            }
            catch (err) {
                const nextAttempts = Number(ev.attempts || 0) + 1;
                const isTerminal = nextAttempts >= MAX_RELAY_ATTEMPTS;
                const backoffMs = Math.min(2 ** nextAttempts * 5000, 300_000);
                await prisma.outboxEvent.update({
                    where: { id: ev.id },
                    data: {
                        attempts: nextAttempts,
                        status: isTerminal ? 'failed' : 'pending',
                        next_retry_at: isTerminal ? null : new Date(Date.now() + backoffMs),
                    },
                });
                incOutboxMetric(ev.topic, isTerminal ? 'failed' : 'retried');
                if (isTerminal)
                    failed += 1;
                else
                    retried += 1;
                logger.error('outbox_relay_error', {
                    eventId: ev.id,
                    topic: ev.topic,
                    attempts: nextAttempts,
                    message: err?.message,
                });
            }
        }
    }
    catch (err) {
        if (err?.code === 'P2021') {
            if (!missingTableWarned) {
                missingTableWarned = true;
                logger.warn('outbox_table_missing', {
                    message: 'outbox_events table is not present yet; run prisma migrate deploy.',
                });
            }
            return { polled: 0, published: 0, retried: 0, failed: 0 };
        }
        throw err;
    }
    finally {
        relayInFlight = false;
    }
    return { polled, published, retried, failed };
}
export function startOutboxRelay(intervalMs = 5_000) {
    if (relayTimer)
        return;
    relayTimer = setInterval(() => {
        runOutboxRelayOnce().catch((err) => {
            logger.error('outbox_relay_tick_failed', { message: err?.message });
        });
    }, intervalMs);
    relayTimer.unref?.();
}
export function stopOutboxRelay() {
    if (relayTimer) {
        clearInterval(relayTimer);
        relayTimer = null;
    }
}
export function isOutboxRelayActive() {
    return relayTimer !== null;
}
//# sourceMappingURL=outboxRelay.js.map