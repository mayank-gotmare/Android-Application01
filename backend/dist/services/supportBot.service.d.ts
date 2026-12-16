export interface SupportBotInput {
    customerId: string;
    orderId?: string | null;
    category: string;
    orderTotal?: number;
    fraudRiskScore?: number;
}
export interface SupportBotDecision {
    autoResolved: boolean;
    resolutionNotes?: string;
    compensationType?: 'instant_coupon' | 'wallet_credit';
    compensationAmount?: number;
    escalateToAgent: boolean;
}
/**
 * Policy-driven self-serve support bot:
 * Auto-resolves low-risk missing/wrong/late item tickets within policy cap,
 * escalating high-risk or high-value claims to Agent CRM.
 */
export declare function evaluateSupportTicketAutoResolution(input: SupportBotInput): SupportBotDecision;
//# sourceMappingURL=supportBot.service.d.ts.map