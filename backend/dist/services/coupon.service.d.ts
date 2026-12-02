export declare class CouponValidationError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string);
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
export declare function validateAndCalculateCoupon(input: CouponValidationInput, dbClient?: any): Promise<CouponCalculationResult>;
//# sourceMappingURL=coupon.service.d.ts.map