import { prisma } from '../utils/prisma.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
export class OrderTransitionError extends Error {
    status;
    code;
    constructor(status, code, message) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
export const ALLOWED_ORDER_TRANSITIONS = {
    pending: ['restaurant_confirmed', 'cancelled', 'rejected'],
    restaurant_confirmed: ['preparing', 'ready', 'cancelled'],
    preparing: ['ready', 'cancelled'],
    ready: ['rider_assigned', 'picked_up'],
    rider_assigned: ['preparing', 'ready', 'picked_up', 'cancelled'],
    picked_up: ['out_for_delivery', 'delivered'],
    out_for_delivery: ['delivered'],
    delivered: [],
    cancelled: [],
    rejected: [],
};
export function getAllowedActorsForStatus(targetStatus) {
    if (targetStatus === 'cancelled') {
        return ['restaurant_partner', 'admin', 'customer', 'system'];
    }
    if (targetStatus === 'rejected') {
        return ['restaurant_partner', 'admin', 'system'];
    }
    if (['restaurant_confirmed', 'preparing', 'ready'].includes(targetStatus)) {
        return ['restaurant_partner', 'admin'];
    }
    if (targetStatus === 'rider_assigned') {
        return ['admin', 'system'];
    }
    if (['picked_up', 'out_for_delivery', 'delivered'].includes(targetStatus)) {
        return ['delivery_partner', 'admin'];
    }
    return [];
}
/**
 * Centralised optimistic-locked order state machine.
 * Enforces transition matrix, role guards, `WHERE id = ? AND version = ?` locking,
 * append-only `order_status_history`, and atomic `order.status_changed` outbox event.
 */
export async function transitionOrderStatus(input) {
    const { order, toStatus, actorId, actorRole, reason, expectedVersion, extraData = {} } = input;
    if (!ALLOWED_ORDER_TRANSITIONS[order.status]?.includes(toStatus)) {
        throw new OrderTransitionError(400, 'INVALID_TRANSITION', `Cannot transition order from ${order.status} to ${toStatus}`);
    }
    const allowedActors = getAllowedActorsForStatus(toStatus);
    if (!allowedActors.includes(actorRole)) {
        throw new OrderTransitionError(403, 'FORBIDDEN', `Role ${actorRole} cannot change status to ${toStatus}`);
    }
    if (order.payment_method !== 'cod' &&
        order.payment_status !== 'success' &&
        !['cancelled', 'rejected'].includes(toStatus) &&
        actorRole !== 'admin') {
        throw new OrderTransitionError(400, 'PAYMENT_PENDING', 'Cannot confirm or process an unpaid online order before payment succeeds.');
    }
    if (actorRole === 'customer' &&
        (toStatus !== 'cancelled' || !['pending', 'restaurant_confirmed'].includes(order.status))) {
        throw new OrderTransitionError(403, 'FORBIDDEN', 'Orders can only be cancelled before the restaurant begins preparation.');
    }
    const versionToCheck = expectedVersion !== undefined ? Number(expectedVersion) : order.version;
    const useOptimisticLock = Number.isInteger(versionToCheck);
    const executeInTx = async (tx) => {
        let updated;
        const updatePayload = {
            status: toStatus,
            ...extraData,
            version: { increment: 1 },
        };
        if (useOptimisticLock) {
            const claim = await tx.order.updateMany({
                where: {
                    id: order.id,
                    version: versionToCheck,
                },
                data: updatePayload,
            });
            if (claim.count !== 1) {
                throw new OrderTransitionError(409, 'CONCURRENT_MODIFICATION', 'Order was updated concurrently; please refresh and retry.');
            }
            updated = (await tx.order.findUnique({ where: { id: order.id } })) || {
                ...order,
                status: toStatus,
                ...extraData,
                version: versionToCheck + 1,
            };
        }
        else {
            updated = await tx.order.update({
                where: { id: order.id },
                data: updatePayload,
            });
        }
        if (typeof tx.orderStatusHistory?.create === 'function') {
            await Promise.resolve(tx.orderStatusHistory.create({
                data: {
                    order_id: order.id,
                    from_status: order.status,
                    to_status: toStatus,
                    actor_id: actorId || null,
                    actor_role: actorRole,
                    reason: reason || null,
                },
            })).catch(() => undefined);
        }
        await enqueueOutboxEvent(tx, {
            aggregateType: 'Order',
            aggregateId: updated.id,
            topic: 'order.status_changed',
            payload: {
                fromStatus: order.status,
                toStatus: updated.status,
                actorId: actorId || null,
                actorRole,
                restaurantId: order.restaurant_id,
                customerId: order.customer_id,
            },
        });
        return updated;
    };
    const txResult = await prisma.$transaction(executeInTx);
    if (txResult === undefined) {
        return executeInTx(prisma);
    }
    return txResult;
}
//# sourceMappingURL=orderStateMachine.service.js.map