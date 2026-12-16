export declare class QuoteValidationError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string);
}
export declare function signQuotePayload(params: {
    quoteId: string;
    userId: string;
    restaurantId: string;
    grandTotal: number;
    expiresAt: number;
}): string;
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
/**
 * Computes an authoritative price breakdown for a customer's cart and returns an
 * HMAC-SHA256 signed quote cached in Redis (`quote:{quote_id}`) for 10 minutes.
 */
export declare function computeCartQuote(params: {
    userId: string;
    restaurantId: string;
    items: QuoteItemInput[];
    addressId?: string | null;
    couponCode?: string | null;
    tipAmount?: number;
}): Promise<SignedCartQuote>;
/**
 * Verifies a signed quote from Redis, rejecting expired, tampered, or mismatched quotes.
 */
export declare function verifySignedQuote(params: {
    quoteId: string;
    quoteSignature?: string;
    userId: string;
    restaurantId?: string;
    expectedTotal?: number;
}): Promise<SignedCartQuote>;
/**
 * Atomically reserves 1 unit from `coupon:budget:{couponId}` in Redis (with DB fallback).
 */
export declare function reserveCouponBudget(couponId: string, maxUsesTotal?: number | null): Promise<void>;
/**
 * Releases 1 unit back to `coupon:budget:{couponId}` when an order fails or is cancelled.
 */
export declare function releaseCouponBudget(couponId?: string | null): Promise<void>;
//# sourceMappingURL=pricing.service.d.ts.map