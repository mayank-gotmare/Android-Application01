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
export declare function enqueueOutboxEvent(tx: any, input: EnqueueOutboxInput): Promise<{
    id: string;
} | null>;
/**
 * Guarantees idempotent consumer execution using `processed_events(event_id, consumer_group)`.
 * Duplicate deliveries short-circuit without invoking `handler`.
 */
export declare function claimAndProcessEvent(eventId: string, consumerGroup: string, handler: () => Promise<void>): Promise<{
    processed: boolean;
    duplicate: boolean;
}>;
//# sourceMappingURL=outbox.d.ts.map