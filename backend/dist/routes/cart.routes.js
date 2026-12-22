import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { computeCartQuote, QuoteValidationError } from '../services/pricing.service.js';
import { CouponValidationError } from '../services/coupon.service.js';
const router = Router();
const CART_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
function cartKey(userId) {
    return `cart:${userId}`;
}
router.use(authenticate, authorizeRole(['customer']));
// GET /api/cart — returns server-synced cart and flags any items whose price/availability changed
router.get('/', async (req, res) => {
    const user = req.user;
    try {
        const raw = await redisClient.get(cartKey(user.id));
        if (!raw) {
            res.json({
                success: true,
                data: { restaurant_id: null, menu_version: 1, items: [], stale_items: [] },
            });
            return;
        }
        const cart = JSON.parse(raw);
        if (!cart.restaurant_id || !Array.isArray(cart.items) || cart.items.length === 0) {
            res.json({
                success: true,
                data: { restaurant_id: null, menu_version: 1, items: [], stale_items: [] },
            });
            return;
        }
        const restaurant = await prisma.restaurant.findUnique({
            where: { id: cart.restaurant_id },
            select: { id: true, name: true, menu_version: true, is_open: true },
        });
        const itemIds = cart.items.map((i) => i.menu_item_id);
        const dbItems = await prisma.menuItem.findMany({
            where: { id: { in: itemIds }, restaurant_id: cart.restaurant_id, is_deleted: false },
        });
        const dbMap = new Map(dbItems.map((d) => [d.id, d]));
        const staleItems = [];
        const hydratedItems = cart.items.map((item) => {
            const dbItem = dbMap.get(item.menu_item_id);
            if (!dbItem || !dbItem.is_available || (dbItem.stock_quantity !== null && dbItem.stock_quantity < item.quantity)) {
                staleItems.push({ menu_item_id: item.menu_item_id, reason: 'unavailable' });
                return { ...item, is_available: false };
            }
            const currentPrice = Number(dbItem.price);
            if (item.price !== undefined && Math.abs(Number(item.price) - currentPrice) > 0.01) {
                staleItems.push({
                    menu_item_id: item.menu_item_id,
                    reason: 'price_changed',
                    old_price: Number(item.price),
                    new_price: currentPrice,
                });
            }
            return {
                ...item,
                name: dbItem.name,
                price: currentPrice,
                is_available: true,
            };
        });
        res.json({
            success: true,
            data: {
                restaurant_id: cart.restaurant_id,
                restaurant_name: restaurant?.name || null,
                menu_version: Number(restaurant?.menu_version || cart.menu_version || 1),
                version_changed: restaurant ? Number(restaurant.menu_version || 1) !== Number(cart.menu_version || 1) : false,
                items: hydratedItems,
                stale_items: staleItems,
                updated_at: cart.updated_at,
            },
        });
    }
    catch (err) {
        console.error('[Cart GET] Error:', err);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load cart' } });
    }
});
// PUT /api/cart — validates single-restaurant rule & item existence, saves to Redis (7-day TTL)
router.put('/', async (req, res) => {
    const user = req.user;
    const { restaurant_id, items } = req.body || {};
    try {
        if (!restaurant_id || !Array.isArray(items) || items.length === 0) {
            await redisClient.del(cartKey(user.id));
            res.json({
                success: true,
                data: { restaurant_id: null, menu_version: 1, items: [], updated_at: new Date().toISOString() },
            });
            return;
        }
        const restaurant = await prisma.restaurant.findUnique({
            where: { id: String(restaurant_id) },
            select: { id: true, status: true, menu_version: true },
        });
        if (!restaurant || restaurant.status !== 'active') {
            res.status(404).json({ success: false, error: { code: 'RESTAURANT_NOT_FOUND', message: 'Restaurant not found or inactive' } });
            return;
        }
        const validatedItems = [];
        for (const item of items) {
            const qty = Number(item.quantity);
            if (!item.menu_item_id || !Number.isInteger(qty) || qty < 1 || qty > 50) {
                res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Each item requires valid menu_item_id and integer quantity (1-50)' } });
                return;
            }
            const dbItem = await prisma.menuItem.findFirst({
                where: { id: String(item.menu_item_id), restaurant_id: restaurant.id, is_deleted: false },
            });
            if (!dbItem) {
                res.status(400).json({ success: false, error: { code: 'INVALID_ITEM', message: 'One or more items do not belong to this restaurant' } });
                return;
            }
            validatedItems.push({
                menu_item_id: dbItem.id,
                name: dbItem.name,
                price: Number(dbItem.price),
                quantity: qty,
                image_url: item.image_url,
                customizations: item.customizations,
            });
        }
        const payload = {
            restaurant_id: restaurant.id,
            menu_version: Number(restaurant.menu_version || 1),
            items: validatedItems,
            updated_at: new Date().toISOString(),
        };
        await redisClient.setex(cartKey(user.id), CART_TTL_SECONDS, JSON.stringify(payload));
        res.json({ success: true, data: payload });
    }
    catch (err) {
        console.error('[Cart PUT] Error:', err);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to sync cart' } });
    }
});
// DELETE /api/cart — clears server-synced cart
router.delete('/', async (req, res) => {
    const user = req.user;
    await redisClient.del(cartKey(user.id));
    res.json({ success: true, data: { cleared: true } });
});
// POST /api/cart/price — computes full breakdown + HMAC-signed quote_id (10-min TTL)
router.post('/price', async (req, res) => {
    const user = req.user;
    try {
        let restaurantId = req.body?.restaurant_id ? String(req.body.restaurant_id) : '';
        let items = Array.isArray(req.body?.items) ? req.body.items : null;
        if (!restaurantId || !items) {
            const rawCart = await redisClient.get(cartKey(user.id));
            if (rawCart) {
                const parsed = JSON.parse(rawCart);
                if (!restaurantId && parsed.restaurant_id)
                    restaurantId = parsed.restaurant_id;
                if (!items && Array.isArray(parsed.items))
                    items = parsed.items;
            }
        }
        const quote = await computeCartQuote({
            userId: user.id,
            restaurantId,
            items: items || [],
            addressId: req.body?.address_id ? String(req.body.address_id) : undefined,
            couponCode: req.body?.coupon_code ? String(req.body.coupon_code) : undefined,
            tipAmount: req.body?.tip_amount !== undefined ? Number(req.body.tip_amount) : 0,
        });
        res.json({
            success: true,
            data: {
                quote_id: quote.quote_id,
                quote_signature: quote.quote_signature,
                expires_at: quote.expires_at,
                menu_version: quote.menu_version,
                breakdown: quote.breakdown,
                coupon_code: quote.coupon_code,
            },
        });
    }
    catch (error) {
        if (error instanceof QuoteValidationError || error instanceof CouponValidationError) {
            res.status(error.status).json({
                success: false,
                error: { code: error.code, message: error.message },
            });
            return;
        }
        console.error('[Cart Price] Error:', errMsg(error));
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to price cart' } });
    }
});
function errMsg(err) {
    return err?.message || String(err);
}
export default router;
//# sourceMappingURL=cart.routes.js.map