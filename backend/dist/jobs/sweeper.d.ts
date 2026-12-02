export interface SweepSummary {
    expiredOrdersCancelled: number;
    whatsappRetriesQueued: number;
    stalledRefundsQueued: number;
}
/**
 * Executes one durable recovery sweep over PostgreSQL state so Render restarts or
 * ephemeral timers never strand pending orders, WhatsApp alert retries, or refunds.
 */
export declare function runRecoverySweepOnce(): Promise<SweepSummary>;
export declare function startRecoverySweeper(intervalMs?: number): void;
export declare function stopRecoverySweeper(): void;
export declare function isSweeperActive(): boolean;
//# sourceMappingURL=sweeper.d.ts.map