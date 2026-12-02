import { isTokenRevoked, verifyToken } from './jwt.js';
import { prisma } from './prisma.js';
import { findRestaurantPartner } from './restaurantPartner.js';
export const ACTIVE_TRACKING_STATUSES = [
    'restaurant_confirmed',
    'preparing',
    'ready',
    'rider_assigned',
    'picked_up',
    'out_for_delivery',
];
const LOCATION_AUTH_CACHE_TTL_MS = 10_000;
const locationAuthCache = new Map();
export const clearLocationAuthCache = () => {
    locationAuthCache.clear();
};
/**
 * Verifies a Socket.IO handshake JWT against HS256 secret, revocation list,
 * and live database role/active status (fixing JWT 'authenticated' role mismatch).
 */
export async function authenticateSocketToken(authToken) {
    const token = String(authToken || '').trim();
    if (!token) {
        throw new Error('Unauthorized: authentication token required');
    }
    const claims = verifyToken(token);
    const userId = claims?.sub || claims?.id;
    if (!userId) {
        throw new Error('Unauthorized: invalid token subject');
    }
    if (await isTokenRevoked(claims?.jti, token)) {
        throw new Error('Unauthorized: token revoked');
    }
    const dbUser = await prisma.user.findUnique({
        where: { id: String(userId) },
        select: { id: true, role: true, is_active: true },
    });
    if (!dbUser || !dbUser.is_active) {
        throw new Error('Unauthorized: user inactive or not found');
    }
    return { id: dbUser.id, role: dbUser.role };
}
/**
 * Resolves all Socket.IO rooms a verified user should belong to.
 */
export async function resolveUserSocketRooms(user) {
    const rooms = [`${user.role}_${user.id}`];
    if (user.role === 'admin') {
        rooms.push('admin');
    }
    if (user.role === 'delivery_partner') {
        try {
            const partner = await prisma.deliveryPartner.findUnique({
                where: { user_id: user.id },
                select: { id: true, status: true },
            });
            if (partner && partner.status === 'active') {
                rooms.push(`delivery_${partner.id}`);
            }
        }
        catch (err) {
            console.warn('[Socket] Failed to resolve delivery partner room:', err);
        }
    }
    return rooms;
}
/**
 * Verifies whether an authenticated restaurant_partner owns restaurantId.
 */
export async function authorizeRestaurantRoomJoin(user, restaurantId) {
    if (user.role !== 'restaurant_partner' || !restaurantId)
        return false;
    const partner = await findRestaurantPartner({ id: user.id });
    return Boolean(partner && partner.restaurant_id === restaurantId);
}
/**
 * Authorizes a rider's live location emission against an active assignment/order.
 */
export async function verifyDeliveryLocationAccess(user, orderId, customerId) {
    if (user.role !== 'delivery_partner' || !orderId || !customerId) {
        return false;
    }
    const cacheKey = `${user.id}:${orderId}:${customerId}`;
    const now = Date.now();
    const cached = locationAuthCache.get(cacheKey);
    if (cached && now < cached.expiresAt) {
        return cached.allowed;
    }
    const partner = await prisma.deliveryPartner.findUnique({
        where: { user_id: user.id },
        select: { id: true, status: true },
    });
    let allowed = false;
    if (partner && partner.status === 'active') {
        const order = await prisma.order.findFirst({
            where: {
                id: orderId,
                customer_id: customerId,
                delivery_partner_id: partner.id,
                status: { in: ACTIVE_TRACKING_STATUSES },
            },
            select: { id: true },
        });
        allowed = Boolean(order);
    }
    if (locationAuthCache.size >= 500) {
        for (const [key, entry] of locationAuthCache.entries()) {
            if (now >= entry.expiresAt)
                locationAuthCache.delete(key);
        }
        if (locationAuthCache.size >= 500)
            locationAuthCache.clear();
    }
    locationAuthCache.set(cacheKey, {
        allowed,
        expiresAt: now + (allowed ? LOCATION_AUTH_CACHE_TTL_MS : 3_000),
    });
    return allowed;
}
//# sourceMappingURL=socketAuth.js.map