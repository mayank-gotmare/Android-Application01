import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { findRestaurantPartner } from '../utils/restaurantPartner.js';
const router = Router();
router.use(authenticate, authorizeRole(['restaurant_partner']));
// GET /api/coupons/restaurant
router.get('/restaurant', async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner)
            return res.status(403).json({ success: false, message: 'Not a restaurant partner' });
        const coupons = await prisma.coupon.findMany({
            where: { restaurant_id: partner.restaurant_id },
            orderBy: { created_at: 'desc' },
        });
        res.json({ success: true, data: coupons });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch coupons' } });
    }
});
// POST /api/coupons
router.post('/', async (req, res) => {
    const user = req.user;
    const { code, discount_type, discount_value, min_order_value, max_discount_cap, max_uses_per_user, max_uses_total, valid_from, valid_until, } = req.body;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner)
            return res.status(403).json({ success: false, message: 'Not a restaurant partner' });
        const normalizedCode = String(code || '').trim().toUpperCase();
        if (!/^[A-Z0-9_-]{3,50}$/.test(normalizedCode)) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'Coupon code must be 3-50 alphanumeric characters' },
            });
        }
        if (discount_type !== 'flat' && discount_type !== 'percentage') {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'discount_type must be flat or percentage' },
            });
        }
        const numericValue = Number(discount_value);
        if (!Number.isFinite(numericValue) || numericValue <= 0) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'discount_value must be greater than 0' },
            });
        }
        if (discount_type === 'percentage' && numericValue > 100) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'Percentage discount cannot exceed 100%' },
            });
        }
        const minOrder = min_order_value !== undefined ? Number(min_order_value) : 0;
        if (!Number.isFinite(minOrder) || minOrder < 0) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'min_order_value must be 0 or greater' },
            });
        }
        const cap = max_discount_cap !== undefined && max_discount_cap !== null ? Number(max_discount_cap) : null;
        if (cap !== null && (!Number.isFinite(cap) || cap <= 0)) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'max_discount_cap must be greater than 0' },
            });
        }
        const perUser = max_uses_per_user !== undefined ? Number(max_uses_per_user) : 1;
        const totalLimit = max_uses_total !== undefined && max_uses_total !== null ? Number(max_uses_total) : null;
        if (!Number.isInteger(perUser) || perUser < 1) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'max_uses_per_user must be an integer >= 1' },
            });
        }
        if (totalLimit !== null && (!Number.isInteger(totalLimit) || totalLimit < 1)) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'max_uses_total must be an integer >= 1' },
            });
        }
        const validFromDate = valid_from ? new Date(valid_from) : new Date();
        const validUntilDate = valid_until ? new Date(valid_until) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        if (Number.isNaN(validFromDate.getTime()) || Number.isNaN(validUntilDate.getTime()) || validUntilDate <= validFromDate) {
            return res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'valid_until must be later than valid_from' },
            });
        }
        const existing = await prisma.coupon.findUnique({ where: { code: normalizedCode } });
        if (existing) {
            return res.status(400).json({ success: false, error: { code: 'DUPLICATE_CODE', message: 'Coupon code already exists' } });
        }
        // Partners may only create restaurant-funded coupons (never platform/shared funded)
        const coupon = await prisma.coupon.create({
            data: {
                code: normalizedCode,
                discount_type,
                discount_value: numericValue,
                min_order_value: minOrder,
                max_discount_cap: cap,
                max_uses_per_user: perUser,
                max_uses_total: totalLimit,
                valid_from: validFromDate,
                valid_until: validUntilDate,
                funded_by: 'restaurant',
                restaurant_id: partner.restaurant_id,
                is_active: true,
            },
        });
        res.status(201).json({ success: true, data: coupon });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to create coupon' } });
    }
});
// PATCH /api/coupons/:id/toggle
router.patch('/:id/toggle', async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner)
            return res.status(403).json({ success: false, message: 'Not a restaurant partner' });
        const coupon = await prisma.coupon.findUnique({ where: { id: req.params.id } });
        if (!coupon || coupon.restaurant_id !== partner.restaurant_id) {
            return res.status(404).json({ success: false, message: 'Coupon not found' });
        }
        const updated = await prisma.coupon.update({
            where: { id: coupon.id },
            data: { is_active: !coupon.is_active },
        });
        res.json({ success: true, data: updated });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to toggle coupon' } });
    }
});
export default router;
//# sourceMappingURL=coupon.routes.js.map