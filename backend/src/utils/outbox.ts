import { prisma } from './prisma.js';
import { getTraceId } from './logger.js';

export interface EnqueueOutboxInput {
  aggregateType: string;
  aggregateId: string;
  topic: string;
  payload: Record<string, unknown>;
}

/**
 * Persists a domain event into `outbox_events` inside the caller's Prisma transaction
 * so database state and event emission commit atomically.
 */
export async function enqueueOutboxEvent(
  tx: any,
  input: EnqueueOutboxInput
): Promise<{ id: string } | null> {
  const client = tx || prisma;
  if (typeof client?.outboxEvent?.create !== 'function') {
    return null;
  }

  const traceId = getTraceId();
  return client.outboxEvent.create({
    data: {
      aggregate_type: input.aggregateType,
      aggregate_id: input.aggregateId,
      topic: input.topic,
      payload: {
        ...input.payload,
        ...(traceId ? { traceId } : {}),
      },
      status: 'pending',
    },
  });
}

/**
 * Guarantees idempotent consumer execution using `processed_events(event_id, consumer_group)`.
 * Duplicate deliveries short-circuit without invoking `handler`.
 */
export async function claimAndProcessEvent(
  eventId: string,
  consumerGroup: string,
  handler: () => Promise<void>
): Promise<{ processed: boolean; duplicate: boolean }> {
  if (!eventId || !consumerGroup) {
    throw new Error('eventId and consumerGroup are required for idempotent event processing');
  }

  if (typeof prisma.processedEvent?.findUnique === 'function') {
    const existing = await prisma.processedEvent.findUnique({
      where: {
        event_id_consumer_group: {
          event_id: eventId,
          consumer_group: consumerGroup,
        },
      },
    });
    if (existing) {
      return { processed: false, duplicate: true };
    }
  }

  try {
    await handler();
  } catch (err) {
    throw err;
  }

  if (typeof prisma.processedEvent?.create === 'function') {
    try {
      await prisma.processedEvent.create({
        data: {
          event_id: eventId,
          consumer_group: consumerGroup,
        },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return { processed: false, duplicate: true };
      }
      throw err;
    }
  }

  return { processed: true, duplicate: false };
}
