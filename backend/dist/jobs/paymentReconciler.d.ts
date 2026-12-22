export interface ReconcileSummary {
    checked: number;
    confirmed: number;
    lateRefunded: number;
    abandonedCancelled: number;
}
/**
 * Polls gateways for online-payment orders stuck in pending/processing > 2 minutes
 * so missed webhooks still confirm, late captures auto-refund, and abandoned orders clean up.
 */
export declare function reconcilePendingPaymentsOnce(): Promise<ReconcileSummary>;
export declare function startPaymentReconciler(intervalMs?: number): void;
export declare function stopPaymentReconciler(): void;
export declare function isPaymentReconcilerActive(): boolean;
//# sourceMappingURL=paymentReconciler.d.ts.map