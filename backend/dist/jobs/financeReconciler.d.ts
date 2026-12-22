export interface FinanceReconcileReport {
    capturedOrdersTotal: number;
    ledgerCaptureTotal: number;
    mismatchAmount: number;
    mismatchPct: number;
    withinSlo: boolean;
}
/**
 * 3-Way Finance Reconciliation check comparing Order capture sums against
 * `ledger_entries` (`payment_capture` credits). Flags mismatches >= 0.01%.
 */
export declare function runFinanceReconciliationOnce(): Promise<FinanceReconcileReport>;
//# sourceMappingURL=financeReconciler.d.ts.map