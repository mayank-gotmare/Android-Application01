/**
 * Computes great-circle distance in km using the Haversine formula.
 */
export declare function calculateDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number;
export declare function getBaseDeliveryFee(): Promise<number>;
/**
 * Ensures delivery riders earn at least the configured base payout even when
 * customer-facing `FREE_DELIVERY_ENABLED` sets `order.delivery_fee` to 0.
 */
export declare function computeRiderEarning(orderDeliveryFee: unknown, baseFee?: number): number;
export declare function assignDeliveryPartner(orderId: string): Promise<boolean>;
//# sourceMappingURL=assignment.service.d.ts.map