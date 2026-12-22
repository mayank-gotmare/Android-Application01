export declare function isValidPan(pan?: string | null): boolean;
export declare function isValidFssai(fssai?: string | null): boolean;
export declare function isValidIfsc(ifsc?: string | null): boolean;
export declare function isValidBankAccount(account?: string | null): boolean;
export interface VerifyKycInput {
    entityType: 'restaurant' | 'delivery_partner';
    entityId: string;
    pan?: string | null;
    fssai?: string | null;
    ifsc?: string | null;
    bankAccount?: string | null;
    drivingLicence?: string | null;
}
export interface VerifyKycResult {
    autoApproved: boolean;
    exceptions: string[];
    topicEmitted?: string;
}
/**
 * Automated KYC verification pipeline:
 * Validates PAN, FSSAI (for restaurants), DL (for riders), IFSC, and bank account format.
 * Clean applications are auto-activated and emit `restaurant.activated` / `rider.activated`
 * to `outbox_events`; exceptions are flagged for Admin review.
 */
export declare function verifyPartnerKyc(input: VerifyKycInput): Promise<VerifyKycResult>;
//# sourceMappingURL=kyc.service.d.ts.map