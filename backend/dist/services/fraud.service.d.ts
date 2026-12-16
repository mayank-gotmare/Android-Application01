export interface FraudCheckInput {
    userId: string;
    deviceId?: string | null;
    ip?: string | null;
    paymentMethod?: string;
    couponCode?: string | null;
    orderTotal?: number;
}
export interface FraudCheckResult {
    riskScore: number;
    disableCod: boolean;
    blockCoupon: boolean;
    reasons: string[];
    latencyMs: number;
}
/**
 * Real-time Redis-backed fraud scorer (< 50 ms budget).
 * Evaluates checkout velocity, multi-account device coupon reuse, and COD abuse risk.
 */
export declare function scoreCheckoutRisk(input: FraudCheckInput): Promise<FraudCheckResult>;
//# sourceMappingURL=fraud.service.d.ts.map