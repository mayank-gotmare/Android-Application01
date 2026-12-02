import { prisma } from '../utils/prisma.js';

export class CouponValidationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface CouponValidationInput {
  code: unknown;
  customerId: string;
  restaurantId: string;
  itemSubtotal: number;
}

export interface CouponCalculationResult {
  coupon: any;
  code: string;
  discount_amount: number;
  platform_discount_share: number;
  restaurant_discount_share: number;
}

/**
 * Single authoritative coupon validator & discount calculator used by both
 * POST /api/orders/validate-coupon and POST /api/orders.
 */
export async function validateAndCalculateCoupon(
  input: CouponValidationInput,
  dbClient: any = prisma
): Promise<CouponCalculationResult> {
  const normalizedCode = String(input.code || '').trim().toUpperCase();
  if (!normalizedCode) {
    throw new CouponValidationError(400, 'INVALID_COUPON', 'Coupon code is required');
  }

  const itemSubtotal = Number(input.itemSubtotal);
  if (!Number.isFinite(itemSubtotal) || itemSubtotal < 0) {
    throw new CouponValidationError(400, 'VALIDATION_ERROR', 'Valid item subtotal is required');
  }

  const coupon = await dbClient.coupon.findUnique({ where: { code: normalizedCode } });
  if (!coupon || !coupon.is_active) {
    throw new CouponValidationError(400, 'INVALID_COUPON', 'Invalid or expired coupon');
  }

  const now = new Date();
  if (coupon.valid_until && coupon.valid_until < now) {
    throw new CouponValidationError(400, 'EXPIRED_COUPON', 'This coupon has expired');
  }
  if (coupon.valid_from && coupon.valid_from > now) {
    throw new CouponValidationError(400, 'INVALID_COUPON', 'This coupon is not yet active');
  }

  if (coupon.restaurant_id && coupon.restaurant_id !== input.restaurantId) {
    throw new CouponValidationError(400, 'RESTAURANT_MISMATCH', 'This coupon is not valid for this restaurant');
  }

  if (itemSubtotal < Number(coupon.min_order_value || 0)) {
    throw new CouponValidationError(
      400,
      'MIN_VALUE_NOT_MET',
      `Minimum order value of ₹${coupon.min_order_value} required`
    );
  }

  if (coupon.max_uses_per_user) {
    const userUsageCount = await dbClient.order.count({
      where: {
        customer_id: input.customerId,
        coupon_id: coupon.id,
        status: { notIn: ['cancelled', 'rejected'] },
      },
    });
    if (userUsageCount >= coupon.max_uses_per_user) {
      throw new CouponValidationError(
        400,
        'MAX_USES_REACHED',
        'You have reached the maximum usage limit for this coupon'
      );
    }
  }

  if (coupon.max_uses_total) {
    const totalUsage = await dbClient.order.count({
      where: {
        coupon_id: coupon.id,
        status: { notIn: ['cancelled', 'rejected'] },
      },
    });
    if (totalUsage >= coupon.max_uses_total) {
      throw new CouponValidationError(400, 'COUPON_DEPLETED', 'This coupon is fully redeemed');
    }
  }

  let discount_amount = 0;
  if (coupon.discount_type === 'flat') {
    discount_amount = Number(coupon.discount_value);
  } else if (coupon.discount_type === 'percentage') {
    discount_amount = (itemSubtotal * Number(coupon.discount_value)) / 100;
    if (coupon.max_discount_cap) {
      discount_amount = Math.min(discount_amount, Number(coupon.max_discount_cap));
    }
  }

  discount_amount = Number(Math.max(0, Math.min(discount_amount, itemSubtotal)).toFixed(2));

  let platform_discount_share = 0;
  let restaurant_discount_share = 0;
  if (coupon.funded_by === 'platform') {
    platform_discount_share = discount_amount;
  } else if (coupon.funded_by === 'shared') {
    platform_discount_share = Number((discount_amount / 2).toFixed(2));
    restaurant_discount_share = Number((discount_amount - platform_discount_share).toFixed(2));
  } else {
    restaurant_discount_share = discount_amount;
  }

  return {
    coupon,
    code: coupon.code,
    discount_amount,
    platform_discount_share,
    restaurant_discount_share,
  };
}
