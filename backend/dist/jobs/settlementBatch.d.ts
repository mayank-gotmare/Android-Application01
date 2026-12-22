export interface SettlementStatement {
    owner_type: 'restaurant' | 'rider';
    owner_id: string;
    account_code: string;
    gross_credit: number;
    gross_debit: number;
    net_payable: number;
    gst_invoice_number: string;
}
/**
 * Aggregates unsettled `rest_payable:*` and `rider_payable:*` ledger balances
 * and generates GST invoice summaries for batch payout execution.
 */
export declare function runSettlementBatchOnce(): Promise<{
    restaurantSettlements: SettlementStatement[];
    riderSettlements: SettlementStatement[];
}>;
//# sourceMappingURL=settlementBatch.d.ts.map