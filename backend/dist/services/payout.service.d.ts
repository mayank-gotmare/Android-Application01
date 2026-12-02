export interface PayoutExecutionResult {
    ok: boolean;
    status: number;
    message: string;
    code?: string;
    payout_id?: string;
    details?: unknown;
}
/**
 * Executes a RazorpayX payout for a completed DeliveryAssignment with atomic locking
 * (including NULL payout_status rows) and deterministic idempotency keys.
 */
export declare function triggerPayoutForAssignment(assignmentId: string, options?: {
    retryTag?: string | number;
}): Promise<PayoutExecutionResult>;
/**
 * Releases a Razorpay Route `on_hold` transfer once an order is delivered cleanly.
 */
export declare function releaseOrderTransferIfHeld(orderId: string): Promise<{
    released: boolean;
    skipped?: boolean;
    error?: string;
}>;
//# sourceMappingURL=payout.service.d.ts.map