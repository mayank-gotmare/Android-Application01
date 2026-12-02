import { prisma } from '../utils/prisma.js';
import { getIO } from '../socket.js';
import { notificationQueue } from '../jobs/queues.js';
const DEFAULT_MIN_RIDER_EARNING = 20;
/**
 * Computes great-circle distance in km using the Haversine formula.
 */
export function calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Number((R * c).toFixed(2));
}
export async function getBaseDeliveryFee() {
    try {
        const cfg = await prisma.adminConfig.findUnique({ where: { key: 'DELIVERY_BASE_FEE' } });
        const parsed = Number(cfg?.value);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MIN_RIDER_EARNING;
    }
    catch {
        return DEFAULT_MIN_RIDER_EARNING;
    }
}
/**
 * Ensures delivery riders earn at least the configured base payout even when
 * customer-facing `FREE_DELIVERY_ENABLED` sets `order.delivery_fee` to 0.
 */
export function computeRiderEarning(orderDeliveryFee, baseFee = DEFAULT_MIN_RIDER_EARNING) {
    const safeOrderFee = Number(orderDeliveryFee);
    const safeBase = Number.isFinite(baseFee) && baseFee > 0 ? baseFee : DEFAULT_MIN_RIDER_EARNING;
    return Number(Math.max(Number.isFinite(safeOrderFee) ? safeOrderFee : 0, safeBase).toFixed(2));
}
export async function assignDeliveryPartner(orderId) {
    try {
        const order = await prisma.order.findUnique({
            where: { id: orderId },
            include: { restaurant: true, customer: true, delivery_address: true }
        });
        if (!order ||
            order.delivery_partner_id ||
            !['restaurant_confirmed', 'preparing', 'ready'].includes(order.status) ||
            (order.payment_method !== 'cod' && order.payment_status !== 'success')) {
            return false;
        }
        const restLat = Number(order.restaurant.latitude);
        const restLon = Number(order.restaurant.longitude);
        // 1. Find all active and online delivery partners who don't have an active assignment
        const partners = await prisma.deliveryPartner.findMany({
            where: {
                status: 'active',
                is_online: true,
                current_latitude: { not: null },
                current_longitude: { not: null },
                assignments: {
                    none: {
                        status: { in: ['accepted', 'picked_up'] }
                    }
                }
            }
        });
        if (partners.length === 0) {
            console.warn(`[Assignment] No available delivery partners for order ${orderId}`);
            return false;
        }
        // 2. Sort by distance (Proximity Assignment)
        const sortedPartners = partners.map(p => ({
            ...p,
            distance: calculateDistanceKm(restLat, restLon, Number(p.current_latitude), Number(p.current_longitude))
        })).sort((a, b) => a.distance - b.distance);
        const closestPartner = sortedPartners[0];
        if (!closestPartner) {
            console.warn(`[Assignment] No closest partner could be determined for order ${orderId}`);
            return false;
        }
        const baseFee = await getBaseDeliveryFee();
        const riderEarning = computeRiderEarning(order.delivery_fee, baseFee);
        const deliveryDistanceKm = order.delivery_address
            ? calculateDistanceKm(restLat, restLon, Number(order.delivery_address.latitude), Number(order.delivery_address.longitude))
            : null;
        console.log(`[Assignment] Found closest partner ${closestPartner.id} at distance ${closestPartner.distance.toFixed(2)}km`);
        // 3. Assign the order in DB conditionally
        const assigned = await prisma.$transaction(async (tx) => {
            const claimed = await tx.order.updateMany({
                where: {
                    id: order.id,
                    delivery_partner_id: null,
                    status: { in: ['restaurant_confirmed', 'preparing', 'ready'] },
                },
                data: {
                    delivery_partner_id: closestPartner.id,
                    ...(order.status === 'ready' ? { status: 'rider_assigned' } : {}),
                }
            });
            if (claimed.count !== 1)
                return false;
            await tx.deliveryAssignment.create({
                data: {
                    order_id: order.id,
                    partner_id: closestPartner.id,
                    status: 'accepted',
                    earning_amount: riderEarning,
                    pickup_distance_km: closestPartner.distance,
                    ...(deliveryDistanceKm !== null ? { delivery_distance_km: deliveryDistanceKm } : {}),
                }
            });
            return true;
        });
        if (!assigned)
            return false;
        // 4. Emit Socket Events
        try {
            const io = getIO();
            io.to(`delivery_${closestPartner.id}`).emit('delivery:assigned', {
                orderId: order.id,
                restaurantName: order.restaurant.name,
                pickupDistance: closestPartner.distance,
                earningAmount: riderEarning
            });
            io.to(`delivery_partner_${closestPartner.user_id}`).emit('delivery:assigned', {
                orderId: order.id,
                restaurantName: order.restaurant.name,
                pickupDistance: closestPartner.distance,
                earningAmount: riderEarning
            });
            const assignedPayload = {
                orderId: order.id,
                status: order.status === 'ready' ? 'rider_assigned' : order.status,
                partnerName: closestPartner.name,
                partnerPhone: closestPartner.phone,
            };
            io.to(`restaurant_${order.restaurant_id}`).emit('order:rider_assigned', assignedPayload);
            io.to(`customer_${order.customer_id}`).emit('order:rider_assigned', assignedPayload);
            io.to('admin').emit('order:rider_assigned', assignedPayload);
        }
        catch {
            // Socket may not be initialized in unit tests
        }
        // Persist and deliver the assignment notification through the common worker.
        await notificationQueue.add('notify', {
            type: 'both',
            userId: closestPartner.user_id,
            userRole: 'delivery_partner',
            title: 'New Order Assigned!',
            body: `You have been assigned an order from ${order.restaurant.name}. Pickup is ${closestPartner.distance.toFixed(1)}km away.`,
            data: { type: 'order_assigned', orderId: order.id }
        });
        return true;
    }
    catch (error) {
        console.error(`[Assignment] Error assigning partner for order ${orderId}:`, error);
        return false;
    }
}
//# sourceMappingURL=assignment.service.js.map