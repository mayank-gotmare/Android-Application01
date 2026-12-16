export declare class LedgerInvariantError extends Error {
    code: string;
    status: number;
    constructor(message: string);
}
export interface LedgerEntryInput {
    accountCode: string;
    ownerType: 'platform' | 'restaurant' | 'rider' | 'customer' | 'tax';
    ownerId?: string | null;
    debit: number;
    credit: number;
    entryType: string;
    description?: string;
}
/**
 * Atomically posts a balanced set of double-entry ledger rows sharing a single `txn_id`.
 * Rejects any transaction where `SUM(debit) !== SUM(credit)` or entries contain negatives.
 */
export declare function postBalancedTransaction(tx: any, params: {
    orderId?: string | null;
    entries: LedgerEntryInput[];
}): Promise<{
    txnId: string;
    totalDebit: number;
    totalCredit: number;
    count: number;
}>;
/**
 * Records balanced payment capture entries (`gateway_clearing` Dr -> `customer_escrow` Cr).
 */
export declare function recordOrderCaptureLedger(order: {
    id: string;
    total_amount: any;
}): Promise<void>;
/**
 * Records balanced delivery settlement entries across restaurant payable, rider payable,
 * GST tax payable, and platform revenue.
 */
export declare function recordOrderDeliverySettlementLedger(order: {
    id: string;
    restaurant_id: string;
    delivery_partner_id?: string | null;
    total_amount: any;
    restaurant_transfer: any;
    tax_amount: any;
}, riderEarning?: number): Promise<void>;
export declare function getAccountStatement(accountCode: string): Promise<{
    account_code: string;
    balance: number;
    total_credits: number;
    total_debits: number;
    entries: {
        id: string;
        created_at: Date;
        description: string | null;
        order_id: string | null;
        txn_id: string;
        account_id: string;
        debit: import("@prisma/client-runtime-utils").Decimal;
        credit: import("@prisma/client-runtime-utils").Decimal;
        entry_type: string;
    }[];
}>;
//# sourceMappingURL=ledger.service.d.ts.map