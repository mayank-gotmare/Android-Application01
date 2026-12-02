export interface AuthenticatedSocketUser {
    id: string;
    role: string;
}
export declare const ACTIVE_TRACKING_STATUSES: string[];
export declare const clearLocationAuthCache: () => void;
/**
 * Verifies a Socket.IO handshake JWT against HS256 secret, revocation list,
 * and live database role/active status (fixing JWT 'authenticated' role mismatch).
 */
export declare function authenticateSocketToken(authToken: string): Promise<AuthenticatedSocketUser>;
/**
 * Resolves all Socket.IO rooms a verified user should belong to.
 */
export declare function resolveUserSocketRooms(user: AuthenticatedSocketUser): Promise<string[]>;
/**
 * Verifies whether an authenticated restaurant_partner owns restaurantId.
 */
export declare function authorizeRestaurantRoomJoin(user: AuthenticatedSocketUser, restaurantId: string): Promise<boolean>;
/**
 * Authorizes a rider's live location emission against an active assignment/order.
 */
export declare function verifyDeliveryLocationAccess(user: AuthenticatedSocketUser, orderId: string, customerId: string): Promise<boolean>;
//# sourceMappingURL=socketAuth.d.ts.map