import crypto from 'node:crypto';
import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { findRestaurantPartner } from '../utils/restaurantPartner.js';
const router = Router();
router.use(authenticate);
// POST /api/calls/bridge — virtual-number telephony masking (never exposes personal phone numbers)
router.post('/bridge', authorizeRole(['customer', 'delivery_partner', 'restaurant_partner']), async (req, res) => {
    const user = req.user;
    const { order_id, target_role } = req.body || {};
    if (!order_id || !['rider', 'restaurant', 'customer'].includes(String(target_role || ''))) {
        res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'order_id and valid target_role (rider|restaurant|customer) are required' },
        });
        return;
    }
    try {
        const order = await prisma.order.findUnique({
            where: { id: String(order_id) },
            select: {
                id: true,
                customer_id: true,
                restaurant_id: true,
                delivery_partner_id: true,
            },
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        if (user.role === 'customer' && order.customer_id !== user.id) {
            res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this order' } });
            return;
        }
        if (user.role === 'restaurant_partner') {
            const partner = await findRestaurantPartner(user);
            if (!partner || partner.restaurant_id !== order.restaurant_id) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this order' } });
                return;
            }
        }
        if (user.role === 'delivery_partner') {
            const dp = await prisma.deliveryPartner.findUnique({ where: { user_id: user.id }, select: { id: true } });
            if (!dp || dp.id !== order.delivery_partner_id) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this order' } });
                return;
            }
        }
        const bridgeId = crypto.randomUUID();
        const virtualNumber = process.env.VIRTUAL_MASKED_NUMBER || '+918040009999';
        if (process.env.TELEPHONY_BRIDGE_URL) {
            await fetch(process.env.TELEPHONY_BRIDGE_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ bridgeId, orderId: order.id, callerId: user.id, targetRole: target_role }),
                signal: AbortSignal.timeout(4000),
            }).catch(() => undefined);
        }
        res.json({
            success: true,
            data: {
                bridge_id: bridgeId,
                order_id: order.id,
                target_role,
                virtual_number: virtualNumber,
                expires_in_secs: 300,
                masked: true,
            },
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to create masked call bridge' } });
    }
});
export default router;
//# sourceMappingURL=calls.routes.js.map