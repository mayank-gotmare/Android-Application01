export declare function isRazorpayConfigured(): boolean;
export declare function getRazorpayAuthHeader(): string;
/**
 * Constant-time string comparison guarding against length mismatches so
 * `crypto.timingSafeEqual` never throws on malformed signatures.
 */
export declare function timingSafeStringEqual(expected: string, actual: string): boolean;
export declare function verifyRazorpayPaymentSignature(razorpayOrderId: string, razorpayPaymentId: string, razorpaySignature: string, secret: string): boolean;
export declare function verifyRazorpayWebhookSignature(rawBody: Buffer | string, signature: string, secret: string): boolean;
export interface ConfirmPaidOrderResult {
    outcome: 'confirmed' | 'already_confirmed' | 'refund_queued' | 'not_eligible';
    orderId: string;
}
/**
 * Atomically transitions an online-paid `pending` order to `restaurant_confirmed`,
 * cancels its checkout timeout, notifies the kitchen/customer/admin, and prevents
 * cancelled or timed-out orders from being resurrected (queuing a refund instead).
 */
export declare function confirmPaidOrder(params: {
    order: any;
    razorpayPaymentId: string;
}): Promise<ConfirmPaidOrderResult>;
//# sourceMappingURL=paymentLifecycle.service.d.ts.map