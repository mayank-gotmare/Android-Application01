import { prisma } from '../utils/prisma.js';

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
export async function runSettlementBatchOnce(): Promise<{
  restaurantSettlements: SettlementStatement[];
  riderSettlements: SettlementStatement[];
}> {
  const accounts = await prisma.ledgerAccount.findMany({
    where: { owner_type: { in: ['restaurant', 'rider'] } },
    include: { entries: true },
  });

  const dateTag = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const restaurantSettlements: SettlementStatement[] = [];
  const riderSettlements: SettlementStatement[] = [];

  for (const acc of accounts) {
    if (!acc.owner_id) continue;
    const credits = acc.entries.reduce((s, e) => s + Number(e.credit || 0), 0);
    const debits = acc.entries.reduce((s, e) => s + Number(e.debit || 0), 0);
    const net = Number((credits - debits).toFixed(2));
    if (net <= 0) continue;

    const item: SettlementStatement = {
      owner_type: acc.owner_type as 'restaurant' | 'rider',
      owner_id: acc.owner_id,
      account_code: acc.account_code,
      gross_credit: Number(credits.toFixed(2)),
      gross_debit: Number(debits.toFixed(2)),
      net_payable: net,
      gst_invoice_number: `INV-${dateTag}-${acc.owner_id.slice(0, 6).toUpperCase()}`,
    };

    if (acc.owner_type === 'restaurant') {
      restaurantSettlements.push(item);
    } else {
      riderSettlements.push(item);
    }
  }

  return { restaurantSettlements, riderSettlements };
}
