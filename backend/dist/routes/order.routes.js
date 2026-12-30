import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { findRestaurantPartner, findRestaurantUserByRestaurantId } from '../utils/restaurantPartner.js';
import { getIO } from '../socket.js';
import crypto, { randomUUID } from 'crypto';
import Razorpay from 'razorpay';
import { scheduleOrderTimeout, cancelOrderTimeout, payoutQueue, smsQueue, assignmentQueue, notificationQueue, refundQueue } from '../jobs/queues.js';
import { getLaunchDaySettings } from '../utils/launchDay.js';
import { enqueueWhatsAppAlerts } from '../services/whatsapp.service.js';
import { validateAndCalculateCoupon, CouponValidationError } from '../services/coupon.service.js';
import { stripOrderSensitiveFields, verifyDeliveryOtpWithLockout, parseValidatedRating } from '../utils/orderSanitizer.js';
import { verifyRazorpayPaymentSignature, confirmPaidOrder } from '../services/paymentLifecycle.service.js';
import { releaseOrderTransferIfHeld } from '../services/payout.service.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
import { setLogContext } from '../utils/logger.js';
import { idempotencyMiddleware } from '../middlewares/idempotency.js';
import { verifySignedQuote, QuoteValidationError, reserveCouponBudget, releaseCouponBudget, } from '../services/pricing.service.js';
import { paymentRouter } from '../services/paymentRouter.service.js';
import { adjustStockHash } from '../services/menuCache.service.js';
import { transitionOrderStatus, OrderTransitionError } from '../services/orderStateMachine.service.js';
import { scheduleOrderAckAndTimeout, dispatchPosWebhook } from '../jobs/delayQueue.js';
import { getOrderLiveLocation } from '../services/trackingConsumer.js';
import { predictOrderEta } from '../services/eta.service.js';
import { getAccountStatement, recordOrderDeliverySettlementLedger } from '../services/ledger.service.js';
import { scoreCheckoutRisk } from '../services/fraud.service.js';
const ALLOWED_PAYMENT_METHODS = new Set(['cod', 'upi', 'card', 'net_banking', 'wallet']);
const MAX_ITEM_QUANTITY = 50;
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
    key_secret: process.env.RAZORPAY_KEY_SECRET || 'rzp_secret_mock',
});
const router = Router();
// Apply auth to all order routes
router.use(authenticate);
// Checkout clients use this endpoint for display only; order creation re-checks these settings server-side.
router.get('/checkout-config', authorizeRole(['customer']), async (_req, res) => {
    try {
        const settings = await getLaunchDaySettings();
        res.json({
            success: true,
            data: {
                ...settings,
                razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
                razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
            },
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load checkout settings' } });
    }
});
// ─── CUSTOMER ROUTES ─────────────────────────────────────────────────────────
// POST /api/orders/validate-coupon
router.post('/validate-coupon', authorizeRole(['customer']), async (req, res) => {
    const user = req.user;
    const { code, restaurant_id, item_subtotal } = req.body;
    try {
        const result = await validateAndCalculateCoupon({
            code,
            customerId: user.id,
            restaurantId: String(restaurant_id || ''),
            itemSubtotal: Number(item_subtotal),
        });
        res.json({
            success: true,
            data: {
                discount_amount: result.discount_amount,
                code: result.code,
                id: result.coupon.id,
            },
        });
    }
    catch (error) {
        if (error instanceof CouponValidationError) {
            return res.status(error.status).json({
                success: false,
                error: { code: error.code, message: error.message },
            });
        }
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to validate coupon' } });
    }
});
// POST /api/orders
router.post('/', authorizeRole(['customer']), idempotencyMiddleware(), async (req, res) => {
    const user = req.user;
    const { restaurant_id, items, payment_method, special_instructions, idempotency_key, quote_id, quote_signature, expected_total } = req.body;
    try {
        if (!restaurant_id || !Array.isArray(items) || items.length === 0) {
            res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Restaurant and at least one item are required.' } });
            return;
        }
        const resolvedPaymentMethod = payment_method ? String(payment_method).trim() : 'cod';
        if (!ALLOWED_PAYMENT_METHODS.has(resolvedPaymentMethod)) {
            res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'Invalid payment_method. Supported methods: cod, upi, card, net_banking, wallet.' },
            });
            return;
        }
        const rawTip = req.body?.tip_amount;
        const parsedTip = rawTip !== undefined && rawTip !== null && rawTip !== '' ? Number(rawTip) : 0;
        if (!Number.isFinite(parsedTip) || parsedTip < 0 || parsedTip > 5000) {
            res.status(400).json({
                success: false,
                error: { code: 'VALIDATION_ERROR', message: 'Invalid delivery tip amount.' },
            });
            return;
        }
        const normalizedTip = Number(parsedTip.toFixed(2));
        let verifiedQuote = null;
        let quoteLostFromCache = false;
        if (quote_id) {
            try {
                verifiedQuote = await verifySignedQuote({
                    quoteId: String(quote_id),
                    quoteSignature: quote_signature ? String(quote_signature) : undefined,
                    userId: user.id,
                    restaurantId: String(restaurant_id),
                    expectedTotal: expected_total !== undefined ? Number(expected_total) : undefined,
                });
            }
            catch (quoteErr) {
                if (quoteErr instanceof QuoteValidationError &&
                    (quoteErr.message === 'Price quote has expired or does not exist' ||
                        quoteErr.message === 'Price quote has expired')) {
                    console.warn('[Order Quote Fallback] Recomputing authoritative DB pricing after quote cache miss:', quoteErr.message);
                    quoteLostFromCache = true;
                }
                else {
                    throw quoteErr;
                }
            }
        }
        if (idempotency_key) {
            const existingOrder = await prisma.order.findUnique({
                where: { idempotency_key },
                include: { restaurant: true, order_items: true, delivery_address: true }
            });
            if (existingOrder) {
                if (existingOrder.customer_id !== user.id) {
                    res.status(409).json({ success: false, error: { code: 'DUPLICATE_ORDER', message: 'Order already exists' } });
                    return;
                }
                res.status(200).json({ success: true, data: existingOrder, idempotent: true });
                return;
            }
        }
        let address;
        if (req.body.delivery_address_id) {
            address = await prisma.address.findFirst({
                where: { id: req.body.delivery_address_id, user_id: user.id, is_deleted: false }
            });
        }
        else {
            address = await prisma.address.findFirst({
                where: { user_id: user.id, is_deleted: false },
                orderBy: { is_default: 'desc' }
            });
        }
        if (!address) {
            res.status(400).json({ success: false, error: { code: 'NO_ADDRESS', message: 'A valid delivery address is required before checking out.' } });
            return;
        }
        if (!req.body.confirm_address) {
            res.status(400).json({ success: false, error: { code: 'ADDRESS_NOT_CONFIRMED', message: 'You must explicitly confirm your delivery address before placing an order.' } });
            return;
        }
        let item_subtotal = 0;
        const orderItemsData = [];
        const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurant_id } });
        if (!restaurant) {
            res.status(400).json({ success: false, error: { code: 'INVALID_RESTAURANT', message: 'Restaurant not found' } });
            return;
        }
        if (restaurant.status !== 'active' ||
            restaurant.approval_status !== 'approved' ||
            restaurant.account_status !== 'active' ||
            restaurant.visibility_status !== 'visible') {
            res.status(400).json({ success: false, error: { code: 'RESTAURANT_INACTIVE', message: 'This restaurant is not currently available.' } });
            return;
        }
        if (!restaurant.is_open || restaurant.operating_status !== 'open') {
            res.status(400).json({ success: false, error: { code: 'RESTAURANT_CLOSED', message: 'This restaurant is not accepting orders right now.' } });
            return;
        }
        // Require valid non-(0,0) customer coordinates so placeholder registration addresses cannot bypass service radius
        let distanceKm = 0;
        const restaurantLatitude = Number(restaurant.latitude);
        const restaurantLongitude = Number(restaurant.longitude);
        const addressLatitude = Number(address.latitude);
        const addressLongitude = Number(address.longitude);
        const hasValidAddressCoords = Number.isFinite(addressLatitude) &&
            Number.isFinite(addressLongitude) &&
            Math.abs(addressLatitude) <= 90 &&
            Math.abs(addressLongitude) <= 180 &&
            (addressLatitude !== 0 || addressLongitude !== 0);
        if (!hasValidAddressCoords) {
            const addrPin = String(address.pincode || '').trim();
            const restPin = String(restaurant.pincode || '').trim();
            const addrCity = String(address.city || '').trim().toLowerCase();
            const restCity = String(restaurant.city || '').trim().toLowerCase();
            const samePostalArea = /^\d{6}$/.test(addrPin) &&
                /^\d{6}$/.test(restPin) &&
                (addrPin === restPin || (addrPin.slice(0, 3) === restPin.slice(0, 3) && Boolean(addrCity) && addrCity === restCity));
            if (!samePostalArea) {
                res.status(400).json({
                    success: false,
                    error: { code: 'INVALID_COORDINATES', message: 'Please update your delivery address with a valid location or matching pincode before ordering.' },
                });
                return;
            }
        }
        const hasValidRestaurantCoords = Number.isFinite(restaurantLatitude) &&
            Number.isFinite(restaurantLongitude) &&
            Math.abs(restaurantLatitude) <= 90 &&
            Math.abs(restaurantLongitude) <= 180 &&
            (restaurantLatitude !== 0 || restaurantLongitude !== 0);
        if (hasValidAddressCoords && hasValidRestaurantCoords) {
            const R = 6371; // Earth radius in km
            const dLat = (restaurantLatitude - addressLatitude) * Math.PI / 180;
            const dLon = (restaurantLongitude - addressLongitude) * Math.PI / 180;
            const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(addressLatitude * Math.PI / 180) * Math.cos(restaurantLatitude * Math.PI / 180) *
                    Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            distanceKm = R * c;
            if (distanceKm > Number(restaurant.service_radius_km || 5)) {
                res.status(400).json({ success: false, error: { code: 'OUT_OF_RANGE', message: `Delivery address is ${distanceKm.toFixed(1)}km away, which exceeds the restaurant's ${restaurant.service_radius_km}km service radius.` } });
                return;
            }
        }
        for (const item of items) {
            const quantity = Number(item?.quantity);
            if (!item?.menu_item_id || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
                res.status(400).json({
                    success: false,
                    error: { code: 'VALIDATION_ERROR', message: `Item quantity must be a whole number between 1 and ${MAX_ITEM_QUANTITY}.` },
                });
                return;
            }
            const dbItem = await prisma.menuItem.findUnique({
                where: { id: item.menu_item_id },
                include: {
                    customizations: {
                        include: { options: true },
                    },
                },
            });
            if (!dbItem || dbItem.is_deleted || dbItem.restaurant_id !== restaurant_id || !dbItem.is_available) {
                res.status(400).json({ success: false, error: { code: 'ITEM_UNAVAILABLE', message: `Item ${item?.name || 'selected'} is unavailable` } });
                return;
            }
            if (dbItem.stock_quantity !== null && dbItem.stock_quantity < quantity) {
                res.status(400).json({ success: false, error: { code: 'INSUFFICIENT_STOCK', message: `Not enough stock for ${dbItem.name}. Only ${dbItem.stock_quantity} left.` } });
                return;
            }
            const itemGroups = Array.isArray(dbItem.customizations) ? dbItem.customizations : [];
            const optionById = new Map();
            for (const group of itemGroups) {
                for (const opt of group.options || []) {
                    optionById.set(opt.id, { option: opt, group });
                }
            }
            let customizationsCost = 0;
            let customizationsSnapshot = null;
            const selectedCountByGroup = new Map();
            if (item.customizations !== undefined) {
                if (!Array.isArray(item.customizations)) {
                    res.status(400).json({ success: false, error: { code: 'INVALID_CUSTOMIZATION', message: 'Invalid customization format' } });
                    return;
                }
                const rawOptionIds = item.customizations
                    .map((c) => (typeof c === 'string' ? c : c?.option_id))
                    .filter((id) => typeof id === 'string' && id.trim().length > 0);
                const uniqueOptionIds = Array.from(new Set(rawOptionIds));
                const validOptions = [];
                for (const optId of uniqueOptionIds) {
                    const entry = optionById.get(optId);
                    if (!entry || entry.option.is_available === false) {
                        res.status(400).json({
                            success: false,
                            error: { code: 'INVALID_CUSTOMIZATION', message: `One or more selected customizations are invalid or unavailable for ${dbItem.name}.` },
                        });
                        return;
                    }
                    const groupId = entry.group.id;
                    selectedCountByGroup.set(groupId, (selectedCountByGroup.get(groupId) || 0) + 1);
                    validOptions.push(entry.option);
                }
                if (validOptions.length > 0) {
                    customizationsCost = validOptions.reduce((sum, opt) => sum + Number(opt.additional_price || 0), 0);
                    customizationsSnapshot = validOptions.map((opt) => ({
                        name: opt.label,
                        price: Number(opt.additional_price || 0),
                    }));
                }
            }
            for (const group of itemGroups) {
                const availableOptions = (group.options || []).filter((o) => o.is_available !== false);
                const count = selectedCountByGroup.get(group.id) || 0;
                if (group.is_required && availableOptions.length > 0 && count === 0) {
                    res.status(400).json({
                        success: false,
                        error: { code: 'INVALID_CUSTOMIZATION', message: `Please select a required option for "${group.group_name}" on ${dbItem.name}.` },
                    });
                    return;
                }
                if ((group.variant_group || !group.is_multi_select) && count > 1) {
                    res.status(400).json({
                        success: false,
                        error: { code: 'INVALID_CUSTOMIZATION', message: `Only one selection is allowed for "${group.group_name}" on ${dbItem.name}.` },
                    });
                    return;
                }
            }
            const sub = Number(((Number(dbItem.price) + customizationsCost) * quantity).toFixed(2));
            item_subtotal += sub;
            orderItemsData.push({
                menu_item_id: dbItem.id,
                name_snapshot: dbItem.name,
                price_snapshot: dbItem.price,
                customizations_snapshot: customizationsSnapshot,
                quantity,
                subtotal: sub
            });
        }
        item_subtotal = Number(item_subtotal.toFixed(2));
        const configs = await prisma.adminConfig.findMany({
            where: { key: { in: ['PLATFORM_FEE', 'DELIVERY_BASE_FEE', 'DELIVERY_PER_KM_FEE', 'ORDER_ACCEPT_TIMEOUT_MINS'] } }
        });
        const configMap = configs.reduce((acc, c) => ({ ...acc, [c.key]: Number(c.value) }), {});
        let platform_fee = Number.isFinite(configMap['PLATFORM_FEE'])
            ? Math.max(0, Math.min(configMap['PLATFORM_FEE'], 5.0))
            : 5.0;
        const launchSettings = await getLaunchDaySettings();
        const baseDeliveryFee = Number.isFinite(configMap['DELIVERY_BASE_FEE'])
            ? Math.max(0, configMap['DELIVERY_BASE_FEE'])
            : 20;
        let calculated_delivery_fee = baseDeliveryFee;
        if (distanceKm > 2 && distanceKm <= 5) {
            calculated_delivery_fee = Math.max(baseDeliveryFee, 22);
        }
        else if (distanceKm > 5) {
            calculated_delivery_fee = Math.max(baseDeliveryFee, 25);
        }
        let delivery_fee = launchSettings.freeDeliveryEnabled ? 0 : Math.min(calculated_delivery_fee, 25);
        let tax_amount = Number((item_subtotal * 0.02).toFixed(2));
        let total_amount = item_subtotal + delivery_fee + platform_fee + tax_amount + normalizedTip;
        let discount_amount = 0;
        let valid_coupon_id = null;
        let platform_discount_share = 0;
        let restaurant_discount_share = 0;
        if (req.body.coupon_code) {
            try {
                const couponResult = await validateAndCalculateCoupon({
                    code: req.body.coupon_code,
                    customerId: user.id,
                    restaurantId: restaurant_id,
                    itemSubtotal: item_subtotal,
                });
                discount_amount = couponResult.discount_amount;
                platform_discount_share = couponResult.platform_discount_share;
                restaurant_discount_share = couponResult.restaurant_discount_share;
                valid_coupon_id = couponResult.coupon.id;
                total_amount = Number(Math.max(0, total_amount - discount_amount).toFixed(2));
            }
            catch (couponErr) {
                if (couponErr instanceof CouponValidationError) {
                    res.status(couponErr.status).json({
                        success: false,
                        error: { code: couponErr.code, message: couponErr.message },
                    });
                    return;
                }
                throw couponErr;
            }
        }
        else {
            total_amount = Number(Math.max(0, total_amount).toFixed(2));
        }
        if (verifiedQuote) {
            item_subtotal = verifiedQuote.breakdown.item_subtotal;
            delivery_fee = verifiedQuote.breakdown.delivery_fee;
            platform_fee = verifiedQuote.breakdown.platform_fee;
            tax_amount = verifiedQuote.breakdown.tax_amount;
            discount_amount = verifiedQuote.breakdown.discount_amount;
            platform_discount_share = verifiedQuote.breakdown.platform_discount_share;
            restaurant_discount_share = verifiedQuote.breakdown.restaurant_discount_share;
            const quoteTip = Number(verifiedQuote.breakdown.tip_amount || 0);
            if (normalizedTip > 0 && Math.abs(quoteTip - normalizedTip) > 0.01) {
                total_amount = Number(Math.max(0, verifiedQuote.breakdown.grand_total - quoteTip + normalizedTip).toFixed(2));
            }
            else {
                total_amount = verifiedQuote.breakdown.grand_total;
            }
            if (verifiedQuote.coupon_id && !valid_coupon_id) {
                valid_coupon_id = verifiedQuote.coupon_id;
            }
        }
        else if (quoteLostFromCache &&
            expected_total !== undefined &&
            Number.isFinite(Number(expected_total)) &&
            Math.abs(Number(expected_total) - total_amount) > 0.01) {
            res.status(409).json({
                success: false,
                error: {
                    code: 'PRICE_CHANGED',
                    message: 'Menu or delivery pricing changed during checkout. Please review the updated total and try again.',
                },
            });
            return;
        }
        let razorpay_order_id = null;
        let payment_gateway = null;
        const commissionRate = Number(restaurant.commission_rate || 0);
        const restaurant_commission = Number((item_subtotal * (commissionRate / 100)).toFixed(2));
        let restaurant_transfer = item_subtotal - restaurant_commission - restaurant_discount_share;
        restaurant_transfer = Number(Math.max(0, restaurant_transfer).toFixed(2));
        const fraudCheck = await scoreCheckoutRisk({
            userId: user.id,
            deviceId: req.headers['x-device-id'] || null,
            ip: req.ip,
            paymentMethod: resolvedPaymentMethod,
            couponCode: req.body?.coupon_code ? String(req.body.coupon_code) : null,
            orderTotal: total_amount,
        }).catch(() => ({ riskScore: 0, disableCod: false, blockCoupon: false, reasons: [], latencyMs: 0 }));
        if (fraudCheck.blockCoupon) {
            res.status(403).json({
                success: false,
                error: { code: 'COUPON_ABUSE', message: 'Coupon cannot be reused across multiple accounts on this device.' },
            });
            return;
        }
        if (resolvedPaymentMethod === 'cod' && fraudCheck.disableCod) {
            res.status(403).json({
                success: false,
                error: { code: 'COD_BLOCKED_HIGH_RISK', message: 'Cash on Delivery is unavailable for this order. Please pay online.' },
            });
            return;
        }
        if (resolvedPaymentMethod !== 'cod') {
            if (!launchSettings.onlinePaymentEnabled) {
                res.status(400).json({ success: false, error: { code: 'ONLINE_PAYMENT_DISABLED', message: 'Online Payment: OFF - Launch Day. Please select Cash on Delivery.' } });
                return;
            }
            const restaurant = await prisma.restaurant.findUnique({ where: { id: restaurant_id } });
            const transfers = [];
            let isTransferReady = false;
            // Check if restaurant is activated and 24h cooling period has passed
            if (restaurant?.razorpay_account_id) {
                if (restaurant.route_account_status === 'active') {
                    isTransferReady = true;
                }
                else if (restaurant.route_account_status === 'activated' && restaurant.route_activated_at) {
                    const coolingPeriodMs = 24 * 60 * 60 * 1000;
                    if (Date.now() >= restaurant.route_activated_at.getTime() + coolingPeriodMs) {
                        isTransferReady = true;
                        // Promote to active
                        await prisma.restaurant.update({
                            where: { id: restaurant.id },
                            data: { route_account_status: 'active' }
                        });
                    }
                }
            }
            if (isTransferReady) {
                if (restaurant_transfer > 0) {
                    transfers.push({
                        account: restaurant.razorpay_account_id,
                        amount: Math.round(restaurant_transfer * 100),
                        currency: 'INR',
                        notes: { type: 'restaurant_payout' },
                        linked_account_notes: ['type'],
                        on_hold: 1
                    });
                }
            }
            if (!paymentRouter.isAnyGatewayConfigured()) {
                res.status(503).json({
                    success: false,
                    error: {
                        code: 'RAZORPAY_NOT_CONFIGURED',
                        message: 'Online payment is not configured on the server. Please switch to Cash on Delivery.',
                    },
                });
                return;
            }
            const gatewayOrder = await paymentRouter.createOrder({
                amountInPaise: Math.round(total_amount * 100),
                currency: 'INR',
                receipt: `rcpt_${randomUUID().substring(0, 8)}`,
                transfers: transfers.length > 0 ? transfers : undefined,
            });
            razorpay_order_id = gatewayOrder.gatewayOrderId;
            payment_gateway = gatewayOrder.gateway;
        }
        let reservedCouponId = null;
        if (valid_coupon_id) {
            const couponRow = await prisma.coupon.findUnique({ where: { id: valid_coupon_id }, select: { max_uses_total: true } });
            await reserveCouponBudget(valid_coupon_id, couponRow?.max_uses_total);
            reservedCouponId = valid_coupon_id;
        }
        let order;
        try {
            order = await prisma.$transaction(async (tx) => {
                // 1. Auto-decrement stock for ordered items
                for (const orderItem of orderItemsData) {
                    const dbItem = await tx.menuItem.findUnique({ where: { id: orderItem.menu_item_id } });
                    if (dbItem?.stock_quantity !== null) {
                        const updateRes = await tx.menuItem.updateMany({
                            where: {
                                id: orderItem.menu_item_id,
                                stock_quantity: { gte: orderItem.quantity }
                            },
                            data: {
                                stock_quantity: { decrement: orderItem.quantity }
                            }
                        });
                        if (updateRes.count === 0) {
                            throw new Error(`Insufficient stock for ${dbItem?.name || 'an item'} during checkout.`);
                        }
                    }
                }
                if (valid_coupon_id && req.body.coupon_code) {
                    await validateAndCalculateCoupon({
                        code: req.body.coupon_code,
                        customerId: user.id,
                        restaurantId: restaurant_id,
                        itemSubtotal: item_subtotal,
                    }, tx);
                }
                const deliveryOtp = String(crypto.randomInt(1000, 10000));
                const resolvedInstructions = normalizedTip > 0 && (!special_instructions || !String(special_instructions).toLowerCase().includes('tip'))
                    ? [special_instructions, `Delivery partner tip: ₹${normalizedTip.toFixed(2)}`].filter(Boolean).join(' • ')
                    : special_instructions;
                // 2. Create the order
                const createdOrder = await tx.order.create({
                    data: {
                        customer_id: user.id,
                        restaurant_id,
                        delivery_address_id: address.id,
                        status: 'pending',
                        item_subtotal,
                        delivery_fee,
                        platform_fee,
                        tax_amount,
                        discount_amount,
                        total_amount,
                        platform_discount_share,
                        restaurant_discount_share,
                        restaurant_commission,
                        restaurant_transfer,
                        payment_method: resolvedPaymentMethod,
                        payment_status: resolvedPaymentMethod === 'cod' ? 'pending' : 'processing',
                        razorpay_order_id,
                        payment_gateway,
                        quote_id: verifiedQuote?.quote_id || null,
                        idempotency_key: idempotency_key || randomUUID(),
                        special_instructions: resolvedInstructions,
                        coupon_id: valid_coupon_id,
                        delivery_otp: deliveryOtp,
                        order_items: {
                            create: orderItemsData
                        }
                    },
                    include: {
                        restaurant: true,
                        order_items: true,
                        delivery_address: true,
                    }
                });
                if (valid_coupon_id && typeof tx.couponRedemption?.create === 'function') {
                    await tx.couponRedemption.create({
                        data: {
                            coupon_id: valid_coupon_id,
                            user_id: user.id,
                            order_id: createdOrder.id,
                        },
                    });
                }
                await enqueueOutboxEvent(tx, {
                    aggregateType: 'Order',
                    aggregateId: createdOrder.id,
                    topic: 'order.placed',
                    payload: {
                        customerId: user.id,
                        restaurantId: restaurant_id,
                        paymentMethod: resolvedPaymentMethod,
                        totalAmount: total_amount,
                    },
                });
                return createdOrder;
            });
        }
        catch (txErr) {
            if (reservedCouponId) {
                await releaseCouponBudget(reservedCouponId);
            }
            throw txErr;
        }
        await adjustStockHash(restaurant_id, orderItemsData.map((oi) => ({ menu_item_id: oi.menu_item_id, delta: -oi.quantity })));
        const io = getIO();
        const orderCreatedPayload = {
            orderId: order.id,
            customerName: user.name,
            totalAmount: total_amount,
            itemsCount: items.length,
            status: 'pending',
            created_at: order.created_at,
            restaurant: order.restaurant,
            customer: { name: user.name, phone: user.phone },
            order_items: order.order_items
        };
        // Always let admin monitor all orders, but withhold kitchen visibility & WhatsApp alerts
        // for online-payment orders until payment is confirmed (`confirmPaidOrder`).
        io.to('admin').emit('order:created', orderCreatedPayload);
        if (resolvedPaymentMethod === 'cod') {
            io.to(`restaurant_${restaurant_id}`).emit('order:created', orderCreatedPayload);
            const restaurantUser = await findRestaurantUserByRestaurantId(restaurant_id);
            if (restaurantUser) {
                await notificationQueue.add('notify', {
                    type: 'both', userId: restaurantUser.id, userRole: 'restaurant_partner',
                    title: 'New Order Received!',
                    body: `Order #${order.id.slice(0, 8).toUpperCase()} has been placed for ₹${Number(order.total_amount).toFixed(2)}.`,
                    data: { type: 'order_created', orderId: order.id }
                });
            }
            await notificationQueue.add('notify', {
                type: 'both', userId: user.id, userRole: 'customer',
                title: 'Order Placed', body: 'Your order has been sent to the restaurant.',
                data: { type: 'order_placed', orderId: order.id }
            });
            // External WhatsApp calls happen in a worker and can never fail order creation.
            try {
                await enqueueWhatsAppAlerts(order.id);
            }
            catch (whatsappQueueError) {
                console.error(`[WhatsApp] Failed to enqueue alerts for order ${order.id}:`, whatsappQueueError);
            }
        }
        else {
            await notificationQueue.add('notify', {
                type: 'both', userId: user.id, userRole: 'customer',
                title: 'Complete Payment', body: 'Complete your Razorpay payment to confirm your order with the restaurant.',
                data: { type: 'payment_pending', orderId: order.id }
            });
        }
        const timeoutMins = parseInt(configMap['ORDER_ACCEPT_TIMEOUT_MINS'] || '5');
        await scheduleOrderAckAndTimeout(order.id, timeoutMins);
        void dispatchPosWebhook(restaurant_id, 'order.placed', {
            orderId: order.id,
            totalAmount: total_amount,
            paymentMethod: resolvedPaymentMethod,
            items: orderItemsData,
        });
        res.status(201).json({
            success: true,
            data: {
                ...order,
                razorpay_key_id: razorpay_order_id ? (process.env.RAZORPAY_KEY_ID || null) : null,
            },
        });
    }
    catch (error) {
        console.error('Order Creation Error:', error);
        if (error instanceof QuoteValidationError) {
            res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
            return;
        }
        if (error instanceof CouponValidationError) {
            res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
            return;
        }
        if (typeof error?.message === 'string' && error.message.toLowerCase().includes('insufficient stock')) {
            res.status(409).json({ success: false, error: { code: 'OUT_OF_STOCK', message: error.message } });
            return;
        }
        if (error.code === 'P2002') {
            res.status(409).json({ success: false, error: { code: 'DUPLICATE_ORDER', message: 'Order already exists' } });
            return;
        }
        const message = error.error?.description || error.message || 'Failed to create order';
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message } });
    }
});
// POST /api/orders/verify-payment
router.post('/verify-payment', authorizeRole(['customer']), async (req, res) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;
    const user = req.user;
    try {
        if (!process.env.RAZORPAY_KEY_SECRET) {
            res.status(500).json({ success: false, error: { message: 'Payment configuration error on server' } });
            return;
        }
        if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
            res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Missing Razorpay payment verification fields' } });
            return;
        }
        const isValid = verifyRazorpayPaymentSignature(String(razorpay_order_id), String(razorpay_payment_id), String(razorpay_signature), process.env.RAZORPAY_KEY_SECRET);
        if (!isValid) {
            res.status(400).json({ success: false, error: { message: 'Invalid signature' } });
            return;
        }
        const order = await prisma.order.findFirst({
            where: { razorpay_order_id: String(razorpay_order_id), customer_id: user.id },
            include: { restaurant: true, order_items: true, customer: true }
        });
        if (!order) {
            res.status(404).json({ success: false, error: { message: 'Order not found' } });
            return;
        }
        // Double-check live payment capture status with Razorpay REST API when configured outside unit tests.
        if (process.env.NODE_ENV !== 'test' &&
            process.env.RAZORPAY_KEY_ID &&
            !process.env.RAZORPAY_KEY_ID.startsWith('rzp_test_mock')) {
            try {
                const rzpPayment = await razorpay.payments.fetch(String(razorpay_payment_id));
                const rzpStatus = String(rzpPayment?.status || '').toLowerCase();
                if ((rzpPayment?.order_id && String(rzpPayment.order_id) !== String(razorpay_order_id)) ||
                    !['captured', 'authorized'].includes(rzpStatus) ||
                    Boolean(rzpPayment?.error_code)) {
                    res.status(402).json({
                        success: false,
                        error: {
                            code: 'PAYMENT_NOT_CAPTURED',
                            message: 'Payment was declined or not completed in Razorpay.',
                        },
                    });
                    return;
                }
            }
            catch (fetchErr) {
                console.error('[Razorpay verify-payment fetch check]', fetchErr?.message || fetchErr);
                res.status(502).json({
                    success: false,
                    error: {
                        code: 'PAYMENT_VERIFICATION_UNAVAILABLE',
                        message: 'Could not verify payment status with Razorpay. Please try again.',
                    },
                });
                return;
            }
        }
        const confirmation = await confirmPaidOrder({
            order,
            razorpayPaymentId: String(razorpay_payment_id),
        });
        if (confirmation.outcome === 'refund_queued') {
            res.status(409).json({
                success: false,
                error: {
                    code: 'ORDER_ALREADY_CANCELLED',
                    message: 'This order timed out or was cancelled before payment verification. An automatic refund has been initiated.',
                },
            });
            return;
        }
        if (confirmation.outcome !== 'confirmed' && confirmation.outcome !== 'already_confirmed') {
            res.status(409).json({
                success: false,
                error: {
                    code: 'PAYMENT_NOT_CONFIRMED',
                    message: 'Order payment could not be confirmed.',
                },
            });
            return;
        }
        res.json({
            success: true,
            message: 'Payment verified successfully',
            data: stripOrderSensitiveFields({
                ...order,
                status: 'restaurant_confirmed',
                payment_status: 'success',
                razorpay_payment_id: String(razorpay_payment_id),
            }, 'customer'),
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { message: 'Internal server error' } });
    }
});
// POST /api/orders/:id/payment-failed — cancels an unpaid pending online order when customer aborts/fails Razorpay
router.post('/:id/payment-failed', authorizeRole(['customer']), async (req, res) => {
    const user = req.user;
    const orderId = String(req.params.id || '').trim();
    const reason = String(req.body?.reason || 'Payment cancelled or declined by customer').slice(0, 250);
    try {
        const order = await prisma.order.findFirst({
            where: { id: orderId, customer_id: user.id },
            include: { order_items: true },
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        if (order.payment_method === 'cod' || order.payment_status === 'success') {
            res.status(409).json({
                success: false,
                error: { code: 'ALREADY_PAID_OR_COD', message: 'Paid or Cash on Delivery orders cannot be marked payment-failed.' },
            });
            return;
        }
        const cancelled = await prisma.$transaction(async (tx) => {
            const claim = await tx.order.updateMany({
                where: {
                    id: order.id,
                    customer_id: user.id,
                    status: 'pending',
                    payment_method: { not: 'cod' },
                    payment_status: { notIn: ['success', 'refunded'] },
                },
                data: {
                    status: 'cancelled',
                    payment_status: 'failed',
                    cancellation_reason: reason,
                    cancelled_by: 'customer',
                },
            });
            if (claim.count !== 1)
                return false;
            for (const item of order.order_items || []) {
                await tx.menuItem.updateMany({
                    where: {
                        id: item.menu_item_id,
                        stock_quantity: { not: null },
                    },
                    data: {
                        stock_quantity: { increment: item.quantity },
                    },
                });
            }
            return true;
        });
        if (cancelled) {
            await cancelOrderTimeout(order.id);
            await adjustStockHash(order.restaurant_id, (order.order_items || []).map((oi) => ({ menu_item_id: oi.menu_item_id, delta: oi.quantity })));
            await releaseCouponBudget(order.coupon_id);
            const io = getIO();
            const payload = { orderId: order.id, status: 'cancelled', cancellation_reason: reason };
            io.to(`customer_${user.id}`).emit('order:cancelled', payload);
            io.to('admin').emit('order:cancelled', payload);
        }
        res.json({
            success: true,
            data: {
                id: order.id,
                status: 'cancelled',
                payment_status: 'failed',
            },
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to mark payment failure' } });
    }
});
// GET /api/orders/my-orders
router.get('/my-orders', authorizeRole(['customer']), async (req, res) => {
    const user = req.user;
    try {
        const orders = await prisma.order.findMany({
            where: { customer_id: user.id },
            include: {
                restaurant: { select: { name: true, logo_url: true, cover_image_url: true, phone: true } },
                order_items: true,
                delivery_partner: { select: { name: true, phone: true } },
                ratings: true
            },
            orderBy: { created_at: 'desc' }
        });
        res.json({ success: true, data: orders });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch orders' } });
    }
});
// GET /api/orders/customer/:id
router.get('/customer/:id', authorizeRole(['customer']), async (req, res) => {
    const user = req.user;
    try {
        const order = await prisma.order.findFirst({
            where: { id: req.params.id, customer_id: user.id },
            include: { restaurant: true, order_items: true, delivery_address: true, delivery_partner: true, ratings: true }
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        res.json({ success: true, data: order });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch order' } });
    }
});
// POST /api/orders/:id/rate
router.post('/:id/rate', authorizeRole(['customer']), async (req, res) => {
    const user = req.user;
    const { id } = req.params;
    const { food_rating, restaurant_rating, delivery_rating, review_text } = req.body;
    const parsedFood = parseValidatedRating(food_rating, { required: true });
    const parsedRest = parseValidatedRating(restaurant_rating, { required: true });
    const parsedDelivery = parseValidatedRating(delivery_rating, { required: false });
    if (!parsedFood.valid || !parsedRest.valid || !parsedDelivery.valid) {
        res.status(400).json({
            success: false,
            error: {
                code: 'VALIDATION_ERROR',
                message: parsedFood.error || parsedRest.error || parsedDelivery.error,
            },
        });
        return;
    }
    try {
        const order = await prisma.order.findFirst({
            where: { id: id, customer_id: user.id },
            include: { ratings: true }
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        if (order.status !== 'delivered') {
            res.status(400).json({ success: false, error: { code: 'INVALID_STATE', message: 'Can only rate delivered orders' } });
            return;
        }
        if (order.ratings) {
            res.status(400).json({ success: false, error: { code: 'ALREADY_RATED', message: 'Order already rated' } });
            return;
        }
        const rating = await prisma.rating.create({
            data: {
                order_id: order.id,
                customer_id: user.id,
                restaurant_id: order.restaurant_id,
                delivery_partner_id: order.delivery_partner_id,
                food_rating: parsedFood.value,
                restaurant_rating: parsedRest.value,
                delivery_rating: parsedDelivery.value,
                review_text: review_text ? String(review_text).trim() : null
            }
        });
        res.json({ success: true, data: rating });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to submit rating' } });
    }
});
// ─── RESTAURANT ROUTES ───────────────────────────────────────────────────────
// GET /api/orders/restaurant/active
// Fetch active orders for the logged-in restaurant
router.get('/restaurant/active', authorizeRole(['restaurant_partner']), async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a restaurant partner' } });
            return;
        }
        const orders = await prisma.order.findMany({
            where: {
                restaurant_id: partner.restaurant_id,
                status: { in: ['pending', 'restaurant_confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up'] },
                OR: [
                    { payment_method: 'cod' },
                    { payment_status: 'success' },
                ],
            },
            include: { order_items: true, customer: { select: { name: true, phone: true } } },
            orderBy: { created_at: 'asc' }
        });
        res.json({
            success: true,
            data: orders.map((order) => stripOrderSensitiveFields(order, 'restaurant_partner')),
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch orders' } });
    }
});
// GET /api/orders/restaurant/transactions
// Fetch completed orders/transactions for the logged-in restaurant
router.get('/restaurant/transactions', authorizeRole(['restaurant_partner']), async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a restaurant partner' } });
            return;
        }
        const orders = await prisma.order.findMany({
            where: {
                restaurant_id: partner.restaurant_id,
                status: 'delivered'
            },
            include: {
                customer: { select: { name: true } },
                restaurant: { select: { commission_rate: true } }
            },
            orderBy: { created_at: 'desc' }
        });
        let total_earnings = 0;
        let pending_payout = 0;
        const transactions = orders.map(order => {
            const commissionRate = Number(order.restaurant?.commission_rate || 0);
            const subtotal = Number(order.item_subtotal || 0);
            const discountShare = Number(order.restaurant_discount_share || 0);
            const commission = Number(order.restaurant_commission ?? subtotal * (commissionRate / 100));
            const computedTransfer = Number(Math.max(0, subtotal - commission - discountShare).toFixed(2));
            const storedTransfer = order.restaurant_transfer !== null && order.restaurant_transfer !== undefined
                ? Number(order.restaurant_transfer)
                : computedTransfer;
            const earnings = storedTransfer > 0 || discountShare > 0 ? storedTransfer : computedTransfer;
            const is_paid_to_restaurant = order.payment_method !== 'cod' &&
                order.payment_status === 'success' &&
                Boolean(order.razorpay_transfer_id);
            total_earnings += earnings;
            if (!is_paid_to_restaurant) {
                pending_payout += earnings;
            }
            return {
                id: order.id,
                created_at: order.created_at,
                customer_name: order.customer?.name,
                total_amount: Number(order.total_amount),
                earnings: Number(earnings.toFixed(2)),
                restaurant_commission: Number(commission.toFixed(2)),
                restaurant_discount_share: Number(discountShare.toFixed(2)),
                razorpay_transfer_id: order.razorpay_transfer_id || null,
                payment_method: order.payment_method,
                payment_status: order.payment_status,
                settlement_status: is_paid_to_restaurant ? 'settled' : 'pending',
                is_paid_to_restaurant
            };
        });
        const ledger_statement = await getAccountStatement(`rest_payable:${partner.restaurant_id}`).catch(() => null);
        res.json({
            success: true,
            data: {
                total_earnings: Number(total_earnings.toFixed(2)),
                pending_payout: Number(pending_payout.toFixed(2)),
                total_completed_orders: orders.length,
                transactions,
                ledger_statement,
            }
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch transactions' } });
    }
});
// ─── SHARED PARTNER ROUTES ───────────────────────────────────────────────────
// PUT /api/orders/:id/status
router.put('/:id/status', authorizeRole(['restaurant_partner', 'delivery_partner', 'admin', 'customer']), async (req, res) => {
    const { id } = req.params;
    const { status, cancellation_reason } = req.body;
    const user = req.user;
    try {
        // BUG-001 Fix: Database-level ownership authorization
        let whereClause = { id: id };
        if (user.role === 'customer') {
            whereClause.customer_id = user.id;
        }
        else if (user.role === 'restaurant_partner') {
            const partner = await findRestaurantPartner(user);
            if (!partner) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a valid restaurant partner' } });
                return;
            }
            whereClause.restaurant_id = partner.restaurant_id;
        }
        else if (user.role === 'delivery_partner') {
            const partner = await prisma.deliveryPartner.findUnique({ where: { user_id: user.id } });
            if (!partner) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a valid delivery partner' } });
                return;
            }
            whereClause.delivery_partner_id = partner.id;
        }
        const order = await prisma.order.findFirst({
            where: whereClause,
            include: { customer: true, order_items: true }
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found or unauthorized' } });
            return;
        }
        setLogContext({ orderId: order.id });
        // Delivery OTP Enforcement with brute-force lockout before committing transition
        if (status === 'delivered') {
            const otpCheck = await verifyDeliveryOtpWithLockout(order.id, order.delivery_otp, req.body?.otp);
            if (!otpCheck.ok) {
                res.status(otpCheck.status || 400).json({
                    success: false,
                    error: { code: otpCheck.code || 'INVALID_OTP', message: otpCheck.message },
                });
                return;
            }
        }
        const updated = await transitionOrderStatus({
            order,
            toStatus: status,
            actorId: user.id,
            actorRole: user.role,
            reason: cancellation_reason || null,
            expectedVersion: req.body?.version !== undefined ? Number(req.body.version) : undefined,
            extraData: {
                ...(status === 'delivered' && order.payment_method === 'cod' ? { payment_status: 'success' } : {}),
                cancellation_reason: cancellation_reason || null,
                cancelled_by: status === 'cancelled' ? (user.role === 'restaurant_partner' ? 'restaurant' : user.role === 'admin' ? 'admin' : 'customer') : null,
            },
        });
        const statusMessages = {
            restaurant_confirmed: { title: 'Restaurant Accepted', body: 'The restaurant accepted your order.' },
            preparing: { title: 'Food Preparing', body: 'Your food is being prepared.' },
            ready: { title: 'Order Ready', body: 'Your order is ready for pickup.' },
            rider_assigned: { title: 'Rider Assigned', body: 'A delivery partner has been assigned to your order.' },
            picked_up: { title: 'Order Picked Up', body: 'Your delivery partner picked up the order.' },
            out_for_delivery: { title: 'Out for Delivery', body: 'Your order is on the way.' },
            delivered: { title: 'Order Delivered', body: 'Your order has been delivered. Enjoy your meal!' },
            cancelled: { title: 'Order Cancelled', body: 'Your order was cancelled.' },
            rejected: { title: 'Order Rejected', body: 'The restaurant could not accept your order.' },
        };
        const message = statusMessages[status];
        if (message) {
            await notificationQueue.add('notify', {
                type: 'both', userId: order.customer_id, userRole: 'customer',
                title: message.title, body: message.body,
                data: { type: 'order_status', orderId: order.id, status }
            });
            const restaurantUser = await findRestaurantUserByRestaurantId(order.restaurant_id);
            if (restaurantUser) {
                await notificationQueue.add('notify', {
                    type: 'both', userId: restaurantUser.id, userRole: 'restaurant_partner',
                    title: `Order ${status.replaceAll('_', ' ')}`,
                    body: `Order #${order.id.slice(0, 8).toUpperCase()} status changed to ${status.replaceAll('_', ' ')}.`,
                    data: { type: 'order_status', orderId: order.id, status }
                });
            }
        }
        if (['restaurant_confirmed', 'cancelled', 'rejected'].includes(status)) {
            await cancelOrderTimeout(order.id);
        }
        // Send SMS when out for delivery
        if (status === 'out_for_delivery' && order.status !== 'out_for_delivery') {
            if (order.customer?.phone && order.delivery_otp) {
                await smsQueue.add('send-delivery-otp', { type: 'delivery', phone: order.customer.phone, otp: order.delivery_otp });
            }
        }
        // Assign Delivery Partner automatically when accepted by restaurant
        if ((status === 'restaurant_confirmed' || status === 'preparing') && !order.delivery_partner_id) {
            await assignmentQueue.add('assign-partner', { orderId: order.id });
        }
        // Settlement & payout on delivery completion
        if (status === 'delivered' && order.status !== 'delivered') {
            await prisma.deliveryAssignment.updateMany({
                where: { order_id: order.id, status: { not: 'delivered' } },
                data: { status: 'delivered' },
            });
            await releaseOrderTransferIfHeld(order.id);
            const assignment = await prisma.deliveryAssignment.findUnique({ where: { order_id: order.id } });
            if (assignment) {
                await payoutQueue.add('delivery-payout', { assignment_id: assignment.id }, {
                    jobId: `payout-${assignment.id}`,
                    attempts: 3,
                    backoff: { type: 'exponential', delay: 5000 }
                });
            }
        }
        // Cancel any open DeliveryAssignment and restore stock if cancelled or rejected
        if ((status === 'cancelled' || status === 'rejected') && !['cancelled', 'rejected'].includes(order.status)) {
            await prisma.deliveryAssignment.updateMany({
                where: { order_id: order.id, status: { not: 'delivered' } },
                data: { status: 'cancelled' },
            });
            for (const item of order.order_items) {
                await prisma.menuItem.updateMany({
                    where: {
                        id: item.menu_item_id,
                        stock_quantity: { not: null }
                    },
                    data: {
                        stock_quantity: { increment: item.quantity }
                    }
                });
            }
            await adjustStockHash(order.restaurant_id, (order.order_items || []).map((oi) => ({ menu_item_id: oi.menu_item_id, delta: oi.quantity })));
            await releaseCouponBudget(order.coupon_id);
        }
        if (status === 'delivered') {
            await recordOrderDeliverySettlementLedger(order, Number(order.delivery_fee || 0)).catch(() => undefined);
        }
        // Safe refund — queued to worker so it doesn't block API
        if ((status === 'cancelled' || status === 'rejected') && updated.payment_status === 'success' && updated.razorpay_payment_id) {
            // Background the refund. The worker will handle setting payment_status = 'refunded'
            await refundQueue.add('refund-order', { orderId: updated.id, reason: cancellation_reason || `Order ${status}` });
        }
        if ((status === 'cancelled' || status === 'rejected') && user.role === 'admin') {
            try {
                await prisma.adminAuditLog.create({
                    data: {
                        admin_id: user.id,
                        action: updated.payment_status === 'refunded' ? 'REFUND_PROCESSED' : (status === 'rejected' ? 'ORDER_REJECTED' : 'ORDER_CANCELLED'),
                        target_type: 'Order',
                        target_id: updated.id,
                        details: { reason: cancellation_reason, payment_status: updated.payment_status }
                    }
                });
            }
            catch (e) {
                console.error('Failed to write audit log', e);
            }
        }
        // Determine the correct event name for the customer
        // When a restaurant cancels a pending order, it's a rejection from the customer's perspective
        const io = getIO();
        let customerEventName = `order:${updated.status}`;
        if (updated.status === 'cancelled' && updated.cancelled_by === 'restaurant' && !order.status.match(/restaurant_confirmed|preparing|ready/)) {
            customerEventName = 'order:rejected';
        }
        const payload = {
            orderId: updated.id,
            status: updated.status,
            cancellation_reason: updated.cancellation_reason
        };
        io.to(`customer_${order.customer_id}`).emit(customerEventName, payload);
        io.to(`restaurant_${order.restaurant_id}`).emit(`order:${updated.status}`, payload);
        if (updated.delivery_partner_id) {
            const deliveryPartner = await prisma.deliveryPartner.findUnique({ where: { id: updated.delivery_partner_id } });
            if (deliveryPartner)
                io.to(`delivery_partner_${deliveryPartner.user_id}`).emit(`order:${updated.status}`, payload);
        }
        io.to('admin').emit(`order:${updated.status}`, payload);
        void dispatchPosWebhook(order.restaurant_id, 'order.status_changed', {
            orderId: updated.id,
            status: updated.status,
            version: updated.version,
        });
        res.json({ success: true, data: stripOrderSensitiveFields(updated, user.role) });
    }
    catch (error) {
        if (error instanceof OrderTransitionError) {
            res.status(error.status).json({ success: false, error: { code: error.code, message: error.message } });
            return;
        }
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update status' } });
    }
});
// POST /api/orders/:id/items/:itemId/out-of-stock — notify customer for substitution/partial refund
router.post('/:id/items/:itemId/out-of-stock', authorizeRole(['restaurant_partner', 'admin']), async (req, res) => {
    const id = String(req.params.id || '');
    const itemId = String(req.params.itemId || '');
    const user = req.user;
    try {
        let whereClause = { id };
        if (user.role === 'restaurant_partner') {
            const partner = await findRestaurantPartner(user);
            if (!partner) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a valid restaurant partner' } });
                return;
            }
            whereClause.restaurant_id = partner.restaurant_id;
        }
        const order = await prisma.order.findFirst({
            where: whereClause,
            include: { order_items: true },
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        const affectedItem = (order.order_items || []).find((oi) => oi.menu_item_id === itemId || oi.id === itemId);
        if (!affectedItem) {
            res.status(404).json({ success: false, error: { code: 'ITEM_NOT_FOUND', message: 'Order item not found' } });
            return;
        }
        await prisma.menuItem.updateMany({
            where: { id: affectedItem.menu_item_id, restaurant_id: order.restaurant_id },
            data: { is_available: false },
        });
        const io = getIO();
        const oosPayload = {
            orderId: order.id,
            menuItemId: affectedItem.menu_item_id,
            itemName: affectedItem.name_snapshot,
            action: req.body?.action || 'substitution_or_partial_refund',
            note: req.body?.note || `${affectedItem.name_snapshot} is out of stock.`,
        };
        io.to(`customer_${order.customer_id}`).emit('order:item_out_of_stock', oosPayload);
        io.to('admin').emit('order:item_out_of_stock', oosPayload);
        await notificationQueue.add('notify-oos', {
            userId: order.customer_id,
            userRole: 'customer',
            type: 'both',
            title: 'Item Out of Stock',
            body: `${affectedItem.name_snapshot} is currently unavailable. Please confirm a substitution or partial refund.`,
            data: { orderId: order.id, menuItemId: affectedItem.menu_item_id },
            priority: 'transactional',
        });
        res.json({ success: true, data: oosPayload });
    }
    catch (err) {
        console.error('[Order OOS] Error:', err);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to flag item out of stock' } });
    }
});
// GET /api/orders/:id/location — WebSocket-drop polling fallback reading live rider coordinates from Redis
router.get('/:id/location', authorizeRole(['customer', 'restaurant_partner', 'delivery_partner', 'admin']), async (req, res) => {
    const id = String(req.params.id || '');
    const user = req.user;
    try {
        const order = await prisma.order.findUnique({
            where: { id },
            select: { id: true, customer_id: true, restaurant_id: true, delivery_partner_id: true, status: true },
        });
        if (!order) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
            return;
        }
        if (user.role === 'customer' && order.customer_id !== user.id) {
            res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Access denied' } });
            return;
        }
        const liveLoc = await getOrderLiveLocation(id);
        const eta = await predictOrderEta(id).catch(() => null);
        res.json({
            success: true,
            data: {
                order_id: id,
                status: order.status,
                location: liveLoc,
                live_eta_mins: eta?.live_eta_mins ?? liveLoc?.live_eta_mins ?? null,
                eta_components: eta?.components ?? null,
            },
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load order location' } });
    }
});
export default router;
//# sourceMappingURL=order.routes.js.map