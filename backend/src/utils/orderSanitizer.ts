import crypto from 'node:crypto';
import { redisClient } from './redis.js';

const MAX_DELIVERY_OTP_ATTEMPTS = 5;
const DELIVERY_OTP_LOCK_TTL_SECONDS = 30 * 60;

/**
 * Strips delivery_otp from non-customer order payloads and removes internal gateway/commission
 * metadata from delivery-partner responses.
 */
export function stripOrderSensitiveFields<T extends Record<string, any>>(order: T, role: string): any {
  if (!order) return order;

  if (role === 'customer') {
    return order;
  }

  const { delivery_otp: _hiddenOtp, ...withoutOtp } = order;

  if (role !== 'delivery_partner') {
    return withoutOtp;
  }

  const {
    razorpay_order_id: _rzpOrder,
    razorpay_payment_id: _rzpPay,
    razorpay_transfer_id: _rzpTrf,
    razorpay_refund_id: _rzpRef,
    razorpay_reversal_id: _rzpRev,
    restaurant_commission: _comm,
    restaurant_transfer: _trf,
    platform_discount_share: _pShare,
    restaurant_discount_share: _rShare,
    idempotency_key: _idem,
    ...safeForRider
  } = withoutOtp;

  const items = Array.isArray(safeForRider.order_items)
    ? safeForRider.order_items.map((item: any) => ({
        ...item,
        name: item.name_snapshot || item.menu_item?.name || item.name || 'Item',
      }))
    : safeForRider.items || [];

  return {
    ...safeForRider,
    total_amount: Number(safeForRider.total_amount || 0),
    items,
  };
}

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
export async function verifyDeliveryOtpWithLockout(
  orderId: string,
  expectedOtp: string | null | undefined,
  submittedOtp: unknown
): Promise<DeliveryOtpCheckResult> {
  const attemptKey = `delivery_otp_attempts:${orderId}`;
  const rawAttempts = await redisClient.get(attemptKey);
  const attempts = Number(rawAttempts || 0);

  if (attempts >= MAX_DELIVERY_OTP_ATTEMPTS) {
    return {
      ok: false,
      status: 429,
      code: 'TOO_MANY_OTP_ATTEMPTS',
      message: 'Too many invalid delivery OTP attempts. Please verify directly with the customer or contact support.',
    };
  }

  const rawSubmitted = String(submittedOtp || '').trim();
  const rawExpected = String(expectedOtp || '').trim();

  if (!/^\d{4}$/.test(rawSubmitted) || !/^\d{4}$/.test(rawExpected)) {
    await redisClient.setex(attemptKey, DELIVERY_OTP_LOCK_TTL_SECONDS, String(attempts + 1));
    return {
      ok: false,
      status: 400,
      code: 'INVALID_OTP',
      message: 'Invalid delivery OTP. Please ask customer for the 4-digit OTP.',
    };
  }

  const isMatch = crypto.timingSafeEqual(
    Buffer.from(rawExpected, 'utf8'),
    Buffer.from(rawSubmitted, 'utf8')
  );

  if (!isMatch) {
    await redisClient.setex(attemptKey, DELIVERY_OTP_LOCK_TTL_SECONDS, String(attempts + 1));
    return {
      ok: false,
      status: 400,
      code: 'INVALID_OTP',
      message: 'Invalid delivery OTP. Please ask customer for the 4-digit OTP.',
    };
  }

  await redisClient.del(attemptKey);
  return { ok: true };
}

/**
 * Parses and validates an integer rating in the inclusive range 1..5.
 */
export function parseValidatedRating(
  value: unknown,
  options: { required: boolean }
): { valid: boolean; value: number | null; error?: string } {
  if (value === undefined || value === null || value === '') {
    if (options.required) {
      return { valid: false, value: null, error: 'Rating value between 1 and 5 is required' };
    }
    return { valid: true, value: null };
  }

  const numeric = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 5) {
    return { valid: false, value: null, error: 'Ratings must be whole numbers between 1 and 5' };
  }

  return { valid: true, value: numeric };
}
