import { prisma } from '../utils/prisma.js';

export interface FinanceReconcileReport {
  capturedOrdersTotal: number;
  ledgerCaptureTotal: number;
  mismatchAmount: number;
  mismatchPct: number;
  withinSlo: boolean;
}

/**
 * 3-Way Finance Reconciliation check comparing Order capture sums against
 * `ledger_entries` (`payment_capture` credits). Flags mismatches >= 0.01%.
 */
export async function runFinanceReconciliationOnce(): Promise<FinanceReconcileReport> {
  const [ordersAgg, ledgerAgg] = await Promise.all([
    prisma.order.aggregate({
      where: { payment_method: { not: 'cod' }, payment_status: 'success' },
      _sum: { total_amount: true },
    }),
    prisma.ledgerEntry.aggregate({
      where: { entry_type: 'payment_capture' },
      _sum: { credit: true },
    }),
  ]);

  const capturedOrdersTotal = Number(Number(ordersAgg?._sum?.total_amount || 0).toFixed(2));
  const ledgerCaptureTotal = Number(Number(ledgerAgg?._sum?.credit || 0).toFixed(2));
  const mismatchAmount = Number(Math.abs(capturedOrdersTotal - ledgerCaptureTotal).toFixed(2));
  const mismatchPct =
    capturedOrdersTotal > 0
      ? Number(((mismatchAmount / capturedOrdersTotal) * 100).toFixed(4))
      : 0;

  return {
    capturedOrdersTotal,
    ledgerCaptureTotal,
    mismatchAmount,
    mismatchPct,
    withinSlo: mismatchPct < 0.01,
  };
}
