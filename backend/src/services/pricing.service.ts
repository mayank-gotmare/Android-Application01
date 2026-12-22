import crypto from 'node:crypto';
import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { getLaunchDaySettings } from '../utils/launchDay.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
import { validateAndCalculateCoupon, CouponValidationError } from './coupon.service.js';
import { timingSafeStringEqual } from './paymentLifecycle.service.js';

const QUOTE_TTL_SECONDS = 600; // 10 minutes
const COUPON_BUDGET_TTL_SECONDS = 86400; // 24 hours

export class QuoteValidationError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getQuoteSecret(): string {
  return process.env.QUOTE_SIGNING_SECRET || process.env.JWT_SECRET || 'tastifyy_dev_quote_secret';
}

export function signQuotePayload(params: {
  quoteId: string;
  userId: string;
  restaurantId: string;
  grandTotal: number;
  expiresAt: number;
}): string {
  const payload = `${params.quoteId}|${params.userId}|${params.restaurantId}|${params.grandTotal.toFixed(2)}|${params.expiresAt}`;
  return crypto.createHmac('sha256', getQuoteSecret()).update(payload).digest('hex');
}

export interface QuoteItemInput {
  menu_item_id: string;
  quantity: number;
  customizations?: any;
}

export interface PriceBreakdown {
  item_subtotal: number;
  packaging_charges: number;
  delivery_fee: number;
  platform_fee: number;
  tax_amount: number;
  tip_amount: number;
  discount_amount: number;
  platform_discount_share: number;
  restaurant_discount_share: number;
  grand_total: number;
}

export interface SignedCartQuote {
  quote_id: string;
  quote_signature: string;
  user_id: string;
  restaurant_id: string;
  address_id: string | null;
  coupon_id: string | null;
  coupon_code: string | null;
  menu_version: number;
  breakdown: PriceBreakdown;
  items_snapshot: Array<{
    menu_item_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    total_price: number;
    selected_option_ids: string[];
  }>;
  expires_at: number;
}

function normalizeSelectedOptionIds(customizations: any): string[] {
  if (!customizations) return [];
  if (Array.isArray(customizations)) {
    return customizations.map((id) => String(id).trim()).filter(Boolean);
  }
  if (typeof customizations === 'object') {
    return Object.values(customizations)
      .flatMap((v) => (Array.isArray(v) ? v : [v]))
      .map((id) => String(id).trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Computes an authoritative price breakdown for a customer's cart and returns an
 * HMAC-SHA256 signed quote cached in Redis (`quote:{quote_id}`) for 10 minutes.
 */
export async function computeCartQuote(params: {
  userId: string;
  restaurantId: string;
  items: QuoteItemInput[];
  addressId?: string | null;
  couponCode?: string | null;
  tipAmount?: number;
}): Promise<SignedCartQuote> {
  const { userId, restaurantId, items, addressId, couponCode } = params;
  const tipAmount = Math.max(0, Number(params.tipAmount || 0));
  if (!Number.isFinite(tipAmount) || tipAmount > 5000) {
    throw new QuoteValidationError(400, 'VALIDATION_ERROR', 'Invalid tip amount');
  }

  if (!restaurantId || !Array.isArray(items) || items.length === 0) {
    throw new QuoteValidationError(400, 'VALIDATION_ERROR', 'Restaurant and items are required to compute quote');
  }

  const restaurant = await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { zone: true },
  });

  if (!restaurant || restaurant.status !== 'active') {
    throw new QuoteValidationError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found or inactive');
  }

  let address: any = null;
  if (addressId) {
    address = await prisma.address.findFirst({
      where: { id: addressId, user_id: userId, is_deleted: false },
      include: { zone: true },
    });
    if (!address) {
      throw new QuoteValidationError(400, 'INVALID_ADDRESS', 'Selected delivery address was not found');
    }
  }

  let itemSubtotal = 0;
  const itemsSnapshot: SignedCartQuote['items_snapshot'] = [];

  for (const entry of items) {
    const qty = Number(entry.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      throw new QuoteValidationError(400, 'INVALID_QUANTITY', 'Item quantity must be an integer between 1 and 50');
    }

    const dbItem = await prisma.menuItem.findFirst({
      where: { id: entry.menu_item_id, restaurant_id: restaurantId, is_deleted: false },
      include: {
        customizations: { include: { options: true } },
      },
    });

    if (!dbItem || !dbItem.is_available) {
      throw new QuoteValidationError(400, 'ITEM_UNAVAILABLE', `${dbItem?.name || 'Menu item'} is currently unavailable`);
    }

    if (dbItem.stock_quantity !== null && dbItem.stock_quantity < qty) {
      throw new QuoteValidationError(409, 'OUT_OF_STOCK', `Only ${dbItem.stock_quantity} left for ${dbItem.name}`);
    }

    const selectedIds = normalizeSelectedOptionIds(entry.customizations);
    let optionDelta = 0;
    if (selectedIds.length > 0 && Array.isArray(dbItem.customizations)) {
      const allOptions = dbItem.customizations.flatMap((c: any) => c.options || []);
      for (const optId of selectedIds) {
        const opt = allOptions.find((o: any) => o.id === optId);
        if (opt && opt.is_available !== false) {
          optionDelta += Number(opt.additional_price || 0);
        }
      }
    }

    const unitPrice = Number((Number(dbItem.price) + optionDelta).toFixed(2));
    const totalPrice = Number((unitPrice * qty).toFixed(2));
    itemSubtotal = Number((itemSubtotal + totalPrice).toFixed(2));

    itemsSnapshot.push({
      menu_item_id: dbItem.id,
      name: dbItem.name,
      quantity: qty,
      unit_price: unitPrice,
      total_price: totalPrice,
      selected_option_ids: selectedIds,
    });
  }

  const settings = await getLaunchDaySettings();
  let deliveryFee = settings.freeDeliveryEnabled ? 0 : settings.deliveryCharge;

  if (!settings.freeDeliveryEnabled && address?.zone?.base_delivery_fee !== undefined) {
    const zoneBase = Number(address.zone.base_delivery_fee);
    const surge = Number(address.zone.surge_multiplier || 1);
    if (Number.isFinite(zoneBase) && zoneBase >= 0) {
      deliveryFee = Number((zoneBase * surge).toFixed(2));
    }
  } else if (!settings.freeDeliveryEnabled && address && restaurant.latitude && restaurant.longitude) {
    const distKm = calculateDistanceKm(
      Number(address.latitude),
      Number(address.longitude),
      Number(restaurant.latitude),
      Number(restaurant.longitude)
    );
    if (distKm !== null && distKm > 3) {
      deliveryFee = Number((settings.deliveryCharge + Math.ceil(distKm - 3) * 5).toFixed(2));
    }
  }

  const envPlatformFee = Number(process.env.PLATFORM_FEE ?? 5);
  const platformFee = Number.isFinite(envPlatformFee) && envPlatformFee >= 0 ? envPlatformFee : 5;
  const packagingCharges = 0;
  const taxAmount = Number((itemSubtotal * 0.02).toFixed(2));

  let discountAmount = 0;
  let platformDiscountShare = 0;
  let restaurantDiscountShare = 0;
  let validCouponId: string | null = null;
  let validCouponCode: string | null = null;

  if (couponCode && String(couponCode).trim()) {
    const couponRes = await validateAndCalculateCoupon({
      code: couponCode,
      customerId: userId,
      restaurantId,
      itemSubtotal,
    });
    discountAmount = couponRes.discount_amount;
    platformDiscountShare = couponRes.platform_discount_share;
    restaurantDiscountShare = couponRes.restaurant_discount_share;
    validCouponId = couponRes.coupon.id;
    validCouponCode = couponRes.code;
  }

  const grandTotal = Number(
    Math.max(0, itemSubtotal + packagingCharges + deliveryFee + platformFee + taxAmount + tipAmount - discountAmount).toFixed(2)
  );

  const quoteId = crypto.randomUUID();
  const expiresAt = Date.now() + QUOTE_TTL_SECONDS * 1000;
  const quoteSignature = signQuotePayload({
    quoteId,
    userId,
    restaurantId,
    grandTotal,
    expiresAt,
  });

  const quote: SignedCartQuote = {
    quote_id: quoteId,
    quote_signature: quoteSignature,
    user_id: userId,
    restaurant_id: restaurantId,
    address_id: address?.id || null,
    coupon_id: validCouponId,
    coupon_code: validCouponCode,
    menu_version: Number((restaurant as any).menu_version || 1),
    breakdown: {
      item_subtotal: itemSubtotal,
      packaging_charges: packagingCharges,
      delivery_fee: deliveryFee,
      platform_fee: platformFee,
      tax_amount: taxAmount,
      tip_amount: Number(tipAmount.toFixed(2)),
      discount_amount: discountAmount,
      platform_discount_share: platformDiscountShare,
      restaurant_discount_share: restaurantDiscountShare,
      grand_total: grandTotal,
    },
    items_snapshot: itemsSnapshot,
    expires_at: expiresAt,
  };

  await redisClient.setex(`quote:${quoteId}`, QUOTE_TTL_SECONDS, JSON.stringify(quote));
  return quote;
}

/**
 * Verifies a signed quote from Redis, rejecting expired, tampered, or mismatched quotes.
 */
export async function verifySignedQuote(params: {
  quoteId: string;
  quoteSignature?: string;
  userId: string;
  restaurantId?: string;
  expectedTotal?: number;
}): Promise<SignedCartQuote> {
  const { quoteId, quoteSignature, userId, restaurantId, expectedTotal } = params;
  if (!quoteId) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'quote_id is required');
  }

  const raw = await redisClient.get(`quote:${quoteId}`);
  if (!raw) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Price quote has expired or does not exist');
  }

  let quote: SignedCartQuote;
  try {
    quote = JSON.parse(raw) as SignedCartQuote;
  } catch {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Malformed price quote');
  }

  if (Date.now() > quote.expires_at) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Price quote has expired');
  }
  if (quote.user_id !== userId) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Price quote does not belong to this user');
  }
  if (restaurantId && quote.restaurant_id !== restaurantId) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Price quote restaurant mismatch');
  }

  const expectedSig = signQuotePayload({
    quoteId: quote.quote_id,
    userId: quote.user_id,
    restaurantId: quote.restaurant_id,
    grandTotal: quote.breakdown.grand_total,
    expiresAt: quote.expires_at,
  });

  if (!timingSafeStringEqual(expectedSig, quote.quote_signature)) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Price quote signature integrity check failed');
  }
  if (quoteSignature && !timingSafeStringEqual(expectedSig, quoteSignature)) {
    throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Client quote signature mismatch');
  }
  if (expectedTotal !== undefined && Number.isFinite(expectedTotal)) {
    if (Math.abs(Number(expectedTotal) - quote.breakdown.grand_total) > 0.01) {
      throw new QuoteValidationError(400, 'INVALID_QUOTE', 'Submitted total does not match signed quote');
    }
  }

  return quote;
}

/**
 * Atomically reserves 1 unit from `coupon:budget:{couponId}` in Redis (with DB fallback).
 */
export async function reserveCouponBudget(couponId: string, maxUsesTotal?: number | null): Promise<void> {
  if (!maxUsesTotal || maxUsesTotal <= 0) return;

  const key = `coupon:budget:${couponId}`;
  const existing = await redisClient.get(key);
  if (existing === null) {
    const usedCount = await prisma.order.count({
      where: {
        coupon_id: couponId,
        status: { notIn: ['cancelled', 'rejected'] },
      },
    });
    const remaining = Math.max(0, maxUsesTotal - usedCount);
    await redisClient.setex(key, COUPON_BUDGET_TTL_SECONDS, String(remaining));
  }

  if (redisClient.decr) {
    const after = await redisClient.decr(key);
    if (after < 0) {
      await redisClient.incr?.(key);
      throw new CouponValidationError(400, 'COUPON_DEPLETED', 'This coupon is fully redeemed');
    }
  }
}

/**
 * Releases 1 unit back to `coupon:budget:{couponId}` when an order fails or is cancelled.
 */
export async function releaseCouponBudget(couponId?: string | null): Promise<void> {
  if (!couponId || !redisClient.incr) return;
  try {
    const existing = await redisClient.get(`coupon:budget:${couponId}`);
    if (existing !== null) {
      await redisClient.incr(`coupon:budget:${couponId}`);
    }
  } catch {
    // Non-fatal
  }
}
