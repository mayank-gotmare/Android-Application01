export interface OutboxRelaySummary {
    polled: number;
    published: number;
    retried: number;
    failed: number;
}
export declare function runOutboxRelayOnce(): Promise<OutboxRelaySummary>;
export declare function startOutboxRelay(intervalMs?: number): void;
export declare function stopOutboxRelay(): void;
export declare function isOutboxRelayActive(): boolean;
//# sourceMappingURL=outboxRelay.d.ts.map