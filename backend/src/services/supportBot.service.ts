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

const AUTO_RESOLVE_CATEGORIES = new Set(['missing_item', 'wrong_item', 'late_delivery', 'packaging_issue']);

/**
 * Policy-driven self-serve support bot:
 * Auto-resolves low-risk missing/wrong/late item tickets within policy cap,
 * escalating high-risk or high-value claims to Agent CRM.
 */
export function evaluateSupportTicketAutoResolution(input: SupportBotInput): SupportBotDecision {
  const category = String(input.category || '').trim().toLowerCase();
  const orderTotal = Math.max(0, Number(input.orderTotal || 0));
  const riskScore = Math.max(0, Number(input.fraudRiskScore || 0));

  if (!AUTO_RESOLVE_CATEGORIES.has(category)) {
    return { autoResolved: false, escalateToAgent: true };
  }

  if (riskScore >= 50) {
    return { autoResolved: false, escalateToAgent: true };
  }

  if (orderTotal > 1500) {
    return { autoResolved: false, escalateToAgent: true };
  }

  const compensationAmount =
    category === 'late_delivery'
      ? Math.min(75, Math.max(30, Math.round(orderTotal * 0.15)))
      : Math.min(150, Math.max(40, Math.round(orderTotal * 0.25)));

  return {
    autoResolved: true,
    compensationType: 'instant_coupon',
    compensationAmount,
    resolutionNotes: `Auto-resolved by Tastifyy Support Bot (${category}): ₹${compensationAmount} instant compensation issued.`,
    escalateToAgent: false,
  };
}
