import crypto from 'node:crypto';
import { prisma } from '../utils/prisma.js';

export class LedgerInvariantError extends Error {
  code = 'UNBALANCED_LEDGER_TXN';
  status = 400;
  constructor(message: string) {
    super(message);
  }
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

async function getOrCreateAccount(
  tx: any,
  input: { accountCode: string; ownerType: string; ownerId?: string | null }
): Promise<{ id: string; account_code: string }> {
  const existing = await tx.ledgerAccount.findUnique({
    where: { account_code: input.accountCode },
  });
  if (existing) return existing;

  return tx.ledgerAccount.create({
    data: {
      account_code: input.accountCode,
      owner_type: input.ownerType,
      owner_id: input.ownerId || null,
      currency: 'INR',
    },
  });
}

/**
 * Atomically posts a balanced set of double-entry ledger rows sharing a single `txn_id`.
 * Rejects any transaction where `SUM(debit) !== SUM(credit)` or entries contain negatives.
 */
export async function postBalancedTransaction(
  tx: any,
  params: {
    orderId?: string | null;
    entries: LedgerEntryInput[];
  }
): Promise<{ txnId: string; totalDebit: number; totalCredit: number; count: number }> {
  const { orderId, entries } = params;
  if (!Array.isArray(entries) || entries.length < 2) {
    throw new LedgerInvariantError('A double-entry transaction requires at least 2 entries');
  }

  let totalDebit = 0;
  let totalCredit = 0;

  for (const e of entries) {
    const d = Number(e.debit || 0);
    const c = Number(e.credit || 0);
    if (!Number.isFinite(d) || !Number.isFinite(c) || d < 0 || c < 0 || (d === 0 && c === 0)) {
      throw new LedgerInvariantError(`Invalid debit/credit values for ${e.accountCode}`);
    }
    totalDebit += d;
    totalCredit += c;
  }

  const roundedDebit = Number(totalDebit.toFixed(2));
  const roundedCredit = Number(totalCredit.toFixed(2));

  if (Math.abs(roundedDebit - roundedCredit) > 0.005) {
    throw new LedgerInvariantError(
      `Ledger invariant violated: SUM(debit)=${roundedDebit} != SUM(credit)=${roundedCredit}`
    );
  }

  const txnId = crypto.randomUUID();
  for (const entry of entries) {
    const account = await getOrCreateAccount(tx, {
      accountCode: entry.accountCode,
      ownerType: entry.ownerType,
      ownerId: entry.ownerId,
    });

    await tx.ledgerEntry.create({
      data: {
        txn_id: txnId,
        account_id: account.id,
        order_id: orderId || null,
        debit: Number(Number(entry.debit).toFixed(2)),
        credit: Number(Number(entry.credit).toFixed(2)),
        entry_type: entry.entryType,
        description: entry.description || null,
      },
    });
  }

  return { txnId, totalDebit: roundedDebit, totalCredit: roundedCredit, count: entries.length };
}

/**
 * Records balanced payment capture entries (`gateway_clearing` Dr -> `customer_escrow` Cr).
 */
export async function recordOrderCaptureLedger(order: { id: string; total_amount: any }): Promise<void> {
  const amount = Number(Number(order.total_amount || 0).toFixed(2));
  if (amount <= 0) return;
  if (typeof (prisma as any).ledgerAccount?.findUnique !== 'function') return;

  await prisma.$transaction(async (tx) => {
    await postBalancedTransaction(tx, {
      orderId: order.id,
      entries: [
        {
          accountCode: 'gateway_clearing',
          ownerType: 'platform',
          debit: amount,
          credit: 0,
          entryType: 'payment_capture',
          description: `Gateway capture for order ${order.id}`,
        },
        {
          accountCode: 'customer_escrow',
          ownerType: 'customer',
          debit: 0,
          credit: amount,
          entryType: 'payment_capture',
          description: `Customer escrow hold for order ${order.id}`,
        },
      ],
    });
  });
}

/**
 * Records balanced delivery settlement entries across restaurant payable, rider payable,
 * GST tax payable, and platform revenue.
 */
export async function recordOrderDeliverySettlementLedger(
  order: {
    id: string;
    restaurant_id: string;
    delivery_partner_id?: string | null;
    total_amount: any;
    restaurant_transfer: any;
    tax_amount: any;
  },
  riderEarning: number = 0
): Promise<void> {
  const totalAmount = Number(Number(order.total_amount || 0).toFixed(2));
  if (totalAmount <= 0) return;
  if (typeof (prisma as any).ledgerAccount?.findUnique !== 'function') return;

  const restPayable = Number(Math.max(0, Number(order.restaurant_transfer || 0)).toFixed(2));
  const riderPayable = order.delivery_partner_id ? Number(Math.max(0, riderEarning).toFixed(2)) : 0;
  const taxPayable = Number(Math.max(0, Number(order.tax_amount || 0)).toFixed(2));
  const allocated = Number((restPayable + riderPayable + taxPayable).toFixed(2));
  const platformNet = Number((totalAmount - allocated).toFixed(2));

  const entries: LedgerEntryInput[] = [
    {
      accountCode: 'customer_escrow',
      ownerType: 'customer',
      debit: totalAmount,
      credit: 0,
      entryType: 'settlement',
      description: `Release escrow on delivery for order ${order.id}`,
    },
  ];

  if (restPayable > 0) {
    entries.push({
      accountCode: `rest_payable:${order.restaurant_id}`,
      ownerType: 'restaurant',
      ownerId: order.restaurant_id,
      debit: 0,
      credit: restPayable,
      entryType: 'restaurant_payable',
      description: `Restaurant payable for order ${order.id}`,
    });
  }

  if (riderPayable > 0 && order.delivery_partner_id) {
    entries.push({
      accountCode: `rider_payable:${order.delivery_partner_id}`,
      ownerType: 'rider',
      ownerId: order.delivery_partner_id,
      debit: 0,
      credit: riderPayable,
      entryType: 'rider_payable',
      description: `Rider earning for order ${order.id}`,
    });
  }

  if (taxPayable > 0) {
    entries.push({
      accountCode: 'tax_payable',
      ownerType: 'tax',
      debit: 0,
      credit: taxPayable,
      entryType: 'gst',
      description: `GST payable for order ${order.id}`,
    });
  }

  if (platformNet >= 0) {
    entries.push({
      accountCode: 'platform_rev',
      ownerType: 'platform',
      debit: 0,
      credit: platformNet,
      entryType: 'commission',
      description: `Platform net fee/commission for order ${order.id}`,
    });
  } else {
    entries.push({
      accountCode: 'platform_subsidy',
      ownerType: 'platform',
      debit: Math.abs(platformNet),
      credit: 0,
      entryType: 'coupon_split',
      description: `Platform delivery/discount subsidy for order ${order.id}`,
    });
  }

  await prisma.$transaction(async (tx) => {
    await postBalancedTransaction(tx, { orderId: order.id, entries });
  });
}

export async function getAccountStatement(accountCode: string) {
  if (typeof (prisma as any).ledgerAccount?.findUnique !== 'function') {
    return { account_code: accountCode, balance: 0, total_credits: 0, total_debits: 0, entries: [] };
  }
  const account = await prisma.ledgerAccount.findUnique({
    where: { account_code: accountCode },
    include: { entries: { orderBy: { created_at: 'desc' }, take: 100 } },
  });
  if (!account) {
    return { account_code: accountCode, balance: 0, total_credits: 0, total_debits: 0, entries: [] };
  }
  const totalCredits = Number(
    account.entries.reduce((acc, e) => acc + Number(e.credit || 0), 0).toFixed(2)
  );
  const totalDebits = Number(
    account.entries.reduce((acc, e) => acc + Number(e.debit || 0), 0).toFixed(2)
  );
  return {
    account_code: accountCode,
    balance: Number((totalCredits - totalDebits).toFixed(2)),
    total_credits: totalCredits,
    total_debits: totalDebits,
    entries: account.entries,
  };
}
