import { prisma } from '../utils/prisma.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';

export function isValidPan(pan?: string | null): boolean {
  return Boolean(pan && /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan.trim().toUpperCase()));
}

export function isValidFssai(fssai?: string | null): boolean {
  return Boolean(fssai && /^\d{14}$/.test(fssai.trim()));
}

export function isValidIfsc(ifsc?: string | null): boolean {
  return Boolean(ifsc && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase()));
}

export function isValidBankAccount(account?: string | null): boolean {
  return Boolean(account && /^\d{9,18}$/.test(account.trim()));
}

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
export async function verifyPartnerKyc(input: VerifyKycInput): Promise<VerifyKycResult> {
  const exceptions: string[] = [];

  if (!isValidPan(input.pan)) {
    exceptions.push('Invalid PAN format (expected AAAAA9999A)');
  }
  if (!isValidIfsc(input.ifsc)) {
    exceptions.push('Invalid IFSC code format');
  }
  if (!isValidBankAccount(input.bankAccount)) {
    exceptions.push('Invalid bank account number (expected 9-18 digits)');
  }
  if (input.entityType === 'restaurant' && !isValidFssai(input.fssai)) {
    exceptions.push('Invalid 14-digit FSSAI licence number');
  }
  if (input.entityType === 'delivery_partner' && (!input.drivingLicence || input.drivingLicence.trim().length < 8)) {
    exceptions.push('Invalid driving licence number');
  }

  if (exceptions.length > 0) {
    return { autoApproved: false, exceptions };
  }

  if (input.entityType === 'restaurant') {
    await prisma.restaurant.update({
      where: { id: input.entityId },
      data: {
        approval_status: 'approved',
        status: 'active',
        account_status: 'active',
        visibility_status: 'visible',
        approved_at: new Date(),
      },
    });
    await enqueueOutboxEvent(prisma, {
      aggregateType: 'Restaurant',
      aggregateId: input.entityId,
      topic: 'restaurant.activated',
      payload: { restaurantId: input.entityId, source: 'auto_kyc' },
    }).catch(() => undefined);

    return { autoApproved: true, exceptions: [], topicEmitted: 'restaurant.activated' };
  }

  await prisma.deliveryPartner.update({
    where: { id: input.entityId },
    data: { status: 'active' },
  });
  await enqueueOutboxEvent(prisma, {
    aggregateType: 'DeliveryPartner',
    aggregateId: input.entityId,
    topic: 'rider.activated',
    payload: { partnerId: input.entityId, source: 'auto_kyc' },
  }).catch(() => undefined);

  return { autoApproved: true, exceptions: [], topicEmitted: 'rider.activated' };
}
