/**
 * Strips delivery_otp from non-customer order payloads and removes internal gateway/commission
 * metadata from delivery-partner responses.
 */
export declare function stripOrderSensitiveFields<T extends Record<string, any>>(order: T, role: string): any;
export interface DeliveryOtpCheckResult {
    ok: boolean;
    status?: number;
    code?: string;
    message?: string;
}
/**
 * Validates a 4-digit delivery OTP using constant-time comparison and enforces a per-order
 * failed-attempt cap to block brute-force guessing.
 */
export declare function verifyDeliveryOtpWithLockout(orderId: string, expectedOtp: string | null | undefined, submittedOtp: unknown): Promise<DeliveryOtpCheckResult>;
/**
 * Parses and validates an integer rating in the inclusive range 1..5.
 */
export declare function parseValidatedRating(value: unknown, options: {
    required: boolean;
}): {
    valid: boolean;
    value: number | null;
    error?: string;
};
//# sourceMappingURL=orderSanitizer.d.ts.map