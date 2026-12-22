import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { getIO } from '../socket.js';
import { assignmentQueue, payoutQueue, smsQueue, notificationQueue } from '../jobs/queues.js';
import { getPublicUrl, uploadFile, deleteFile, validateFile, generateFilename } from '../services/storage.service.js';
import { stripOrderSensitiveFields, verifyDeliveryOtpWithLockout } from '../utils/orderSanitizer.js';
import { calculateDistanceKm, computeRiderEarning, getBaseDeliveryFee } from '../services/assignment.service.js';
import { releaseOrderTransferIfHeld } from '../services/payout.service.js';
import { getIndiaDayStart, indiaDateKey, shiftIndiaDays } from '../utils/timezone.js';
import { encryptPii, decryptPii } from '../utils/piiCrypto.js';
import { parseOptionalCoordinates } from '../utils/coordinates.js';
import { redisClient } from '../utils/redis.js';
import { ingestRiderLocationBatch, setRiderActiveOrder, clearRiderActiveOrder } from '../services/trackingConsumer.js';
import { resolveZoneForCoordinates } from '../services/geo.service.js';
import { getAccountStatement } from '../services/ledger.service.js';
import multer from 'multer';
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
});
const router = Router();
router.use(authenticate, authorizeRole(['delivery_partner']));
// Helper to get partner
const getPartner = async (userId) => {
    return await prisma.deliveryPartner.findUnique({ where: { user_id: userId } });
};
/**
 * Ensures only approved/active delivery partners can read customer addresses, claim jobs,
 * or transition active deliveries. Pending/suspended/rejected riders are blocked cleanly.
 */
const requireActivePartner = async (userId, res) => {
    const partner = await getPartner(userId);
    if (!partner) {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not a delivery partner' } });
        return null;
    }
    if (partner.status !== 'active') {
        res.status(403).json({
            success: false,
            error: {
                code: 'PARTNER_NOT_ACTIVE',
                message: 'Your delivery partner account must be approved before accessing live deliveries.',
            },
        });
        return null;
    }
    return partner;
};
const getOrCreatePartner = async (user) => {
    const existing = await getPartner(user.id);
    if (existing)
        return existing;
    return await prisma.deliveryPartner.create({
        data: {
            user_id: user.id,
            name: user.name || 'Delivery Partner',
            phone: user.phone,
            email: user.email || null,
        },
    });
};
// ─── PROFILE ROUTES ─────────────────────────────────────────────────────────
router.get('/profile', async (req, res) => {
    try {
        const user = req.user;
        const partner = await getOrCreatePartner(user);
        partner.profile_photo_url = getPublicUrl(partner.profile_photo_url);
        res.json({
            success: true,
            data: {
                ...partner,
                bank_account_number: decryptPii(partner.bank_account_number),
                upi_id: decryptPii(partner.upi_id),
                user_id: user.id,
                identity_verified: partner.user_id === user.id,
            },
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch profile' } });
    }
});
router.put('/profile', async (req, res) => {
    const { name, phone, email, vehicle_type, vehicle_number, vehicle_model, bank_account_number, ifsc_code, bank_beneficiary_name, upi_id, latitude, longitude, current_latitude, current_longitude, } = req.body;
    if (!name || !phone) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Name and phone are required' } });
        return;
    }
    const coordCheck = parseOptionalCoordinates(latitude !== undefined ? latitude : current_latitude, longitude !== undefined ? longitude : current_longitude);
    if (!coordCheck.valid) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: coordCheck.message } });
        return;
    }
    try {
        const user = req.user;
        const partner = await getOrCreatePartner(user);
        const payoutDetailsChanged = (bank_account_number !== undefined && bank_account_number !== decryptPii(partner.bank_account_number)) ||
            (ifsc_code !== undefined && ifsc_code !== partner.ifsc_code) ||
            (bank_beneficiary_name !== undefined && bank_beneficiary_name !== partner.bank_beneficiary_name) ||
            (upi_id !== undefined && upi_id !== decryptPii(partner.upi_id)) ||
            phone !== partner.phone ||
            name !== partner.name;
        const updated = await prisma.$transaction(async (tx) => {
            const currentUser = await tx.user.findUnique({ where: { id: user.id }, select: { id: true, phone: true, email: true } });
            if (!currentUser || partner.user_id !== currentUser.id) {
                throw Object.assign(new Error('Profile identity mismatch'), { code: 'PROFILE_IDENTITY_MISMATCH' });
            }
            // Update only the authenticated user's matching partner row, atomically.
            await tx.user.update({ where: { id: currentUser.id }, data: { name, phone, email } });
            return tx.deliveryPartner.update({
                where: { user_id: currentUser.id },
                data: {
                    name,
                    phone,
                    email,
                    vehicle_type,
                    vehicle_number,
                    vehicle_model,
                    ...(bank_account_number !== undefined ? { bank_account_number: encryptPii(bank_account_number) } : {}),
                    ifsc_code,
                    ...(bank_beneficiary_name !== undefined ? { bank_beneficiary_name } : {}),
                    ...(upi_id !== undefined ? { upi_id: encryptPii(upi_id) } : {}),
                    ...(coordCheck.latitude !== undefined ? { current_latitude: coordCheck.latitude } : {}),
                    ...(coordCheck.longitude !== undefined ? { current_longitude: coordCheck.longitude } : {}),
                    // Invalidate cached RazorpayX Contact/Fund Account whenever payout bank/UPI or identity changes
                    ...(payoutDetailsChanged ? { razorpay_contact_id: null, razorpay_fund_account_id: null } : {}),
                }
            });
        });
        updated.profile_photo_url = getPublicUrl(updated.profile_photo_url);
        res.json({
            success: true,
            data: {
                ...updated,
                bank_account_number: decryptPii(updated.bank_account_number),
                upi_id: decryptPii(updated.upi_id),
            },
        });
    }
    catch (error) {
        if (error.code === 'PROFILE_IDENTITY_MISMATCH') {
            res.status(409).json({ success: false, error: { code: error.code, message: 'Profile identity mismatch. No profile was updated.' } });
            return;
        }
        if (error.code === 'P2002') {
            res.status(400).json({ success: false, error: { code: 'UNIQUE_CONSTRAINT', message: 'Phone or email already exists' } });
            return;
        }
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update profile' } });
    }
});
router.post('/profile/photo', upload.single('image'), async (req, res) => {
    const file = req.file;
    if (!file) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'No image file provided' } });
        return;
    }
    const validation = validateFile(file.buffer, file.mimetype, file.size);
    if (!validation.valid) {
        res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: validation.error } });
        return;
    }
    try {
        const partner = await getPartner(req.user.id);
        if (!partner)
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND' } });
        const filename = generateFilename(file.originalname, 'profile');
        const path = `delivery/${partner.id}/${filename}`;
        const uploadResult = await uploadFile('delivery', partner.id, filename, file.buffer, file.mimetype);
        if (partner.profile_photo_url) {
            await deleteFile(partner.profile_photo_url);
        }
        await prisma.deliveryPartner.update({
            where: { id: partner.id },
            data: { profile_photo_url: uploadResult.path }
        });
        res.json({ success: true, data: { profile_photo_url: getPublicUrl(uploadResult.path) } });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to upload photo' } });
    }
});
router.delete('/profile/photo', async (req, res) => {
    try {
        const partner = await getPartner(req.user.id);
        if (partner?.profile_photo_url) {
            await deleteFile(partner.profile_photo_url);
            await prisma.deliveryPartner.update({
                where: { id: partner.id },
                data: { profile_photo_url: null }
            });
        }
        res.json({ success: true, message: 'Photo deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to delete photo' } });
    }
});
// ─── LOCATION ROUTES ──────────────────────────────────────────────────────────
// POST /delivery/location — update current coordinates without forcing offline partners online
router.post('/location', async (req, res) => {
    const { latitude, longitude } = req.body;
    if (latitude === undefined || longitude === undefined) {
        res.status(400).json({ success: false, error: { code: 'INVALID_INPUT', message: 'Latitude and longitude required' } });
        return;
    }
    const coordCheck = parseOptionalCoordinates(latitude, longitude);
    if (!coordCheck.valid || coordCheck.latitude === undefined || coordCheck.longitude === undefined) {
        res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: coordCheck.message || 'Valid latitude and longitude are required' },
        });
        return;
    }
    try {
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        await prisma.deliveryPartner.update({
            where: { id: partner.id },
            data: {
                current_latitude: coordCheck.latitude,
                current_longitude: coordCheck.longitude,
            }
        });
        if (partner.is_online) {
            const pendingOrders = await prisma.order.findMany({
                where: {
                    status: { in: ['restaurant_confirmed', 'preparing', 'ready'] },
                    delivery_partner_id: null,
                    OR: [
                        { payment_method: 'cod' },
                        { payment_status: 'success' },
                    ],
                },
                select: { id: true },
                take: 20,
            });
            for (const order of pendingOrders) {
                await assignmentQueue.add('assign-partner', { orderId: order.id });
            }
        }
        res.json({ success: true, message: 'Location updated' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update location' } });
    }
});
// POST /delivery/location/batch — high-throughput GPS batch ingestion (zero PostgreSQL writes)
router.post('/location/batch', async (req, res) => {
    const user = req.user;
    const pings = Array.isArray(req.body?.pings) ? req.body.pings : [];
    if (pings.length === 0 || pings.length > 100) {
        res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'pings array (1-100 items) is required' },
        });
        return;
    }
    try {
        let riderId = await redisClient.get(`rider:user_map:${user.id}`);
        if (!riderId) {
            const partner = await prisma.deliveryPartner.findUnique({
                where: { user_id: user.id },
                select: { id: true, status: true },
            });
            if (!partner) {
                res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Delivery partner not found' } });
                return;
            }
            riderId = partner.id;
            await redisClient.setex(`rider:user_map:${user.id}`, 3600, riderId);
        }
        let zoneId = req.body?.zone_id ? String(req.body.zone_id) : undefined;
        if (!zoneId) {
            const firstPing = pings[0];
            const zone = await resolveZoneForCoordinates(Number(firstPing?.lat), Number(firstPing?.lng)).catch(() => null);
            zoneId = zone?.id || 'default';
        }
        const result = await ingestRiderLocationBatch({ riderId, zoneId, pings });
        res.json({ success: true, data: result });
    }
    catch (error) {
        console.error('[Delivery Location Batch] Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to ingest location batch' } });
    }
});
// ─── ORDER ROUTES ───────────────────────────────────────────────────────────
const sanitizeOrderForRider = (order) => stripOrderSensitiveFields(order, 'delivery_partner');
const ALLOWED_DELIVERY_TRANSITIONS = {
    restaurant_confirmed: ['picked_up'],
    preparing: ['picked_up'],
    ready: ['picked_up'],
    ready_for_pickup: ['picked_up'],
    rider_assigned: ['picked_up'],
    picked_up: ['out_for_delivery', 'delivered'],
    out_for_delivery: ['delivered'],
};
// GET /delivery/orders/available — fetch orders needing a rider (no full customer address PII pre-claim)
router.get('/orders/available', async (req, res) => {
    try {
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        if (!partner.is_online) {
            return res.json({ success: true, data: [] });
        }
        const [orders, baseFee] = await Promise.all([
            prisma.order.findMany({
                where: {
                    status: { in: ['restaurant_confirmed', 'preparing', 'ready'] },
                    delivery_partner_id: null,
                    OR: [
                        { payment_method: 'cod' },
                        { payment_status: 'success' },
                    ],
                },
                select: {
                    id: true,
                    status: true,
                    delivery_fee: true,
                    total_amount: true,
                    payment_method: true,
                    created_at: true,
                    restaurant: { select: { name: true, address_line: true, city: true, latitude: true, longitude: true } },
                    delivery_address: { select: { city: true, pincode: true } },
                    customer: { select: { name: true } },
                    order_items: { select: { id: true, quantity: true, name_snapshot: true } },
                },
                orderBy: { created_at: 'asc' }
            }),
            getBaseDeliveryFee(),
        ]);
        res.json({
            success: true,
            data: orders.map((order) => ({
                ...sanitizeOrderForRider(order),
                estimated_earnings: computeRiderEarning(order.delivery_fee, baseFee),
            })),
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch available orders' } });
    }
});
// GET /delivery/orders/active — fetch my currently assigned active order
router.get('/orders/active', async (req, res) => {
    try {
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        const order = await prisma.order.findFirst({
            where: {
                delivery_partner_id: partner.id,
                status: { in: ['restaurant_confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'out_for_delivery'] }
            },
            include: {
                restaurant: { select: { name: true, address_line: true, city: true, phone: true, latitude: true, longitude: true } },
                delivery_address: true,
                customer: { select: { name: true, phone: true } },
                order_items: { include: { menu_item: { select: { name: true } } } },
            }
        });
        res.json({ success: true, data: sanitizeOrderForRider(order) }); // order can be null
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch active order' } });
    }
});
// POST /delivery/orders/:id/accept — accept an available order atomically -> 'rider_assigned'
router.post('/orders/:id/accept', async (req, res) => {
    try {
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        if (!partner.is_online) {
            return res.status(400).json({ success: false, error: { code: 'PARTNER_OFFLINE', message: 'Please go online before accepting orders' } });
        }
        const activeOrder = await prisma.order.findFirst({
            where: {
                delivery_partner_id: partner.id,
                status: { in: ['restaurant_confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'out_for_delivery'] },
            },
            select: { id: true },
        });
        if (activeOrder) {
            return res.status(409).json({ success: false, error: { code: 'ACTIVE_ORDER_EXISTS', message: 'Complete your active delivery before accepting another order' } });
        }
        const partnerId = partner.id;
        const id = req.params.id;
        const order = await prisma.order.findUnique({
            where: { id },
            include: { restaurant: true, delivery_address: true, customer: true }
        });
        if (!order ||
            order.delivery_partner_id ||
            !['restaurant_confirmed', 'preparing', 'ready'].includes(order.status) ||
            (order.payment_method !== 'cod' && order.payment_status !== 'success')) {
            return res.status(400).json({ success: false, error: { code: 'UNAVAILABLE', message: 'Order is no longer available' } });
        }
        const baseFee = await getBaseDeliveryFee();
        const riderEarning = computeRiderEarning(order.delivery_fee, baseFee);
        const pickupDistanceKm = partner.current_latitude !== null && partner.current_longitude !== null && order.restaurant
            ? calculateDistanceKm(Number(partner.current_latitude), Number(partner.current_longitude), Number(order.restaurant.latitude), Number(order.restaurant.longitude))
            : 0;
        const deliveryDistanceKm = order.restaurant && order.delivery_address
            ? calculateDistanceKm(Number(order.restaurant.latitude), Number(order.restaurant.longitude), Number(order.delivery_address.latitude), Number(order.delivery_address.longitude))
            : 0;
        const updatedOrder = await prisma.$transaction(async (tx) => {
            const claimed = await tx.order.updateMany({
                where: {
                    id,
                    delivery_partner_id: null,
                    status: { in: ['restaurant_confirmed', 'preparing', 'ready'] },
                },
                data: { delivery_partner_id: partnerId, status: 'rider_assigned' },
            });
            if (claimed.count !== 1)
                return null;
            await tx.deliveryAssignment.create({
                data: {
                    order_id: id,
                    partner_id: partnerId,
                    status: 'accepted',
                    earning_amount: riderEarning,
                    pickup_distance_km: pickupDistanceKm,
                    delivery_distance_km: deliveryDistanceKm,
                },
            });
            return tx.order.findUnique({
                where: { id },
                include: {
                    restaurant: { select: { name: true, address_line: true, city: true, phone: true, latitude: true, longitude: true } },
                    delivery_address: true,
                    customer: { select: { name: true, phone: true } },
                    order_items: { include: { menu_item: { select: { name: true } } } },
                },
            });
        });
        if (!updatedOrder) {
            return res.status(409).json({ success: false, error: { code: 'UNAVAILABLE', message: 'Order was already claimed by another delivery partner' } });
        }
        await setRiderActiveOrder(partnerId, {
            order_id: updatedOrder.id,
            customer_id: updatedOrder.customer_id,
            drop_lat: Number(updatedOrder.delivery_address?.latitude),
            drop_lng: Number(updatedOrder.delivery_address?.longitude),
        });
        await notificationQueue.add('notify', {
            type: 'both',
            userId: order.customer_id,
            userRole: 'customer',
            title: 'Rider Assigned',
            body: `${partner.name} is heading to the restaurant to pick up your order.`,
            data: { type: 'order_status', orderId: order.id, status: 'rider_assigned' },
        });
        try {
            const io = getIO();
            const eventPayload = {
                orderId: updatedOrder.id,
                status: 'rider_assigned',
                partnerName: partner.name,
                partnerPhone: partner.phone,
                earningAmount: riderEarning,
            };
            io.to(`delivery_${partnerId}`).emit('delivery:assigned', eventPayload);
            io.to(`delivery_partner_${partner.user_id}`).emit('delivery:assigned', eventPayload);
            io.to(`customer_${order.customer_id}`).emit('order:rider_assigned', eventPayload);
            io.to(`restaurant_${order.restaurant_id}`).emit('order:rider_assigned', eventPayload);
            io.to('admin').emit('order:rider_assigned', eventPayload);
        }
        catch { }
        res.json({ success: true, data: sanitizeOrderForRider(updatedOrder) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to accept order' } });
    }
});
// POST /delivery/orders/:id/verify-otp — Step 1: validate customer's 4-digit OTP before payment/completion
router.post('/orders/:id/verify-otp', async (req, res) => {
    try {
        const id = req.params.id;
        const rawOtp = String(req.body?.otp || '').trim();
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        const order = await prisma.order.findFirst({
            where: { id, delivery_partner_id: partner.id },
        });
        if (!order) {
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found or not assigned to you' } });
        }
        if (!['picked_up', 'out_for_delivery'].includes(order.status)) {
            return res.status(400).json({ success: false, error: { code: 'INVALID_STATE', message: 'Order must be out for delivery before verifying OTP' } });
        }
        const otpCheck = await verifyDeliveryOtpWithLockout(order.id, order.delivery_otp, rawOtp);
        if (!otpCheck.ok) {
            return res.status(otpCheck.status || 400).json({
                success: false,
                error: { code: otpCheck.code || 'INVALID_OTP', message: otpCheck.message },
            });
        }
        const codPaymentRequired = order.payment_method === 'cod' && order.payment_status !== 'success';
        res.json({
            success: true,
            data: {
                order_id: order.id,
                otp_verified: true,
                payment_method: order.payment_method,
                payment_status: order.payment_status,
                total_amount: Number(order.total_amount || 0),
                cod_payment_required: codPaymentRequired,
            },
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to verify delivery OTP' } });
    }
});
// PATCH /delivery/orders/:id/status — Step 2: state-machine transition, OTP verify, COD settle, Route release & payout
router.patch('/orders/:id/status', async (req, res) => {
    try {
        const { status, otp } = req.body;
        const id = req.params.id;
        const partner = await requireActivePartner(req.user.id, res);
        if (!partner)
            return;
        // Ensure the order is assigned to this partner
        const order = await prisma.order.findFirst({
            where: { id, delivery_partner_id: partner.id },
            include: { customer: true }
        });
        if (!order) {
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found or not assigned to you' } });
        }
        if (!ALLOWED_DELIVERY_TRANSITIONS[order.status]?.includes(status)) {
            return res.status(400).json({
                success: false,
                error: {
                    code: 'INVALID_TRANSITION',
                    message: `Cannot transition order from ${order.status} to ${status}`,
                },
            });
        }
        if (order.payment_method !== 'cod' && order.payment_status !== 'success') {
            return res.status(400).json({
                success: false,
                error: { code: 'PAYMENT_PENDING', message: 'Cannot process an unpaid online order' },
            });
        }
        if (status === 'delivered') {
            const otpCheck = await verifyDeliveryOtpWithLockout(order.id, order.delivery_otp, otp);
            if (!otpCheck.ok) {
                return res.status(otpCheck.status || 400).json({
                    success: false,
                    error: { code: otpCheck.code || 'INVALID_OTP', message: otpCheck.message },
                });
            }
        }
        const updatedOrder = await prisma.order.update({
            where: { id },
            data: {
                status,
                ...(status === 'delivered' && order.payment_method === 'cod'
                    ? { payment_status: 'success' }
                    : {}),
            }
        });
        if (status === 'picked_up') {
            await prisma.deliveryAssignment.updateMany({
                where: { order_id: id, status: { not: 'delivered' } },
                data: { status: 'picked_up' },
            });
            await notificationQueue.add('notify', {
                type: 'both',
                userId: order.customer_id,
                userRole: 'customer',
                title: 'Order Picked Up',
                body: 'Your delivery partner picked up your order from the restaurant.',
                data: { type: 'order_status', orderId: order.id, status: 'picked_up' },
            });
        }
        if (status === 'out_for_delivery' && order.status !== 'out_for_delivery') {
            if (order.customer?.phone && order.delivery_otp) {
                await smsQueue.add('send-delivery-otp', {
                    type: 'delivery',
                    phone: order.customer.phone,
                    otp: order.delivery_otp,
                });
            }
            await notificationQueue.add('notify', {
                type: 'both',
                userId: order.customer_id,
                userRole: 'customer',
                title: 'Out for Delivery',
                body: `Your order is out for delivery. Delivery OTP: ${order.delivery_otp}`,
                data: { type: 'order_status', orderId: order.id, status: 'out_for_delivery', delivery_otp: order.delivery_otp },
            });
        }
        // If delivered, update assignment status, release held Route transfer & trigger payout + notifications
        if (status === 'delivered') {
            await clearRiderActiveOrder(partner.id, order.id);
            await prisma.deliveryAssignment.updateMany({
                where: { order_id: id, status: { not: 'delivered' } },
                data: { status: 'delivered' },
            });
            await releaseOrderTransferIfHeld(order.id);
            const assignment = await prisma.deliveryAssignment.findUnique({ where: { order_id: id } });
            if (assignment) {
                await payoutQueue.add('delivery-payout', { assignment_id: assignment.id }, {
                    jobId: `payout-${assignment.id}`,
                    attempts: 3,
                    backoff: { type: 'exponential', delay: 5000 }
                });
            }
            await notificationQueue.add('notify', {
                type: 'both',
                userId: order.customer_id,
                userRole: 'customer',
                title: 'Order Delivered',
                body: 'Your order has been delivered. Enjoy your meal!',
                data: { type: 'order_status', orderId: order.id, status: 'delivered' },
            });
        }
        try {
            const io = getIO();
            const eventPayload = {
                orderId: updatedOrder.id,
                status: updatedOrder.status,
                payment_status: updatedOrder.payment_status,
            };
            io.to(`customer_${order.customer_id}`).emit(`order:${updatedOrder.status}`, eventPayload);
            io.to(`restaurant_${order.restaurant_id}`).emit(`order:${updatedOrder.status}`, eventPayload);
            io.to('admin').emit(`order:${updatedOrder.status}`, eventPayload);
        }
        catch { }
        res.json({ success: true, data: sanitizeOrderForRider(updatedOrder) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update order status' } });
    }
});
// PATCH /delivery/status — toggle online/offline
router.patch('/status', async (req, res) => {
    const user = req.user;
    const { is_online } = req.body;
    try {
        const existing = await requireActivePartner(user.id, res);
        if (!existing)
            return;
        const partner = await prisma.deliveryPartner.update({
            where: { user_id: user.id },
            data: { is_online: Boolean(is_online) }
        });
        res.json({ success: true, data: partner });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update availability status' } });
    }
});
// GET /delivery/dashboard — partner home stats (IST calendar day)
router.get('/dashboard', async (req, res) => {
    const user = req.user;
    try {
        const partner = await requireActivePartner(user.id, res);
        if (!partner)
            return;
        const todayStart = getIndiaDayStart();
        const [todayDeliveries, todayEarnings] = await Promise.all([
            prisma.deliveryAssignment.count({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: todayStart } }
            }),
            prisma.deliveryAssignment.aggregate({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: todayStart } },
                _sum: { earning_amount: true }
            }),
        ]);
        res.json({
            success: true,
            data: {
                is_online: partner.is_online,
                status: partner.status,
                today_deliveries: todayDeliveries,
                today_earnings: Number(todayEarnings._sum.earning_amount || 0),
                current_latitude: partner.current_latitude != null ? Number(partner.current_latitude) : null,
                current_longitude: partner.current_longitude != null ? Number(partner.current_longitude) : null,
            }
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch dashboard' } });
    }
});
// GET /delivery/earnings — aggregated earnings summary in Asia/Kolkata (includes today T-0)
router.get('/earnings', async (req, res) => {
    const user = req.user;
    try {
        const partner = await requireActivePartner(user.id, res);
        if (!partner)
            return;
        const todayStart = getIndiaDayStart();
        const sevenDaysStart = shiftIndiaDays(todayStart, -6);
        const thirtyDaysStart = shiftIndiaDays(todayStart, -29);
        const [todayAgg, weekAgg, monthAgg, totalAgg, recentAssignments] = await Promise.all([
            prisma.deliveryAssignment.aggregate({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: todayStart } },
                _sum: { earning_amount: true }, _count: true
            }),
            prisma.deliveryAssignment.aggregate({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: sevenDaysStart } },
                _sum: { earning_amount: true }, _count: true
            }),
            prisma.deliveryAssignment.aggregate({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: thirtyDaysStart } },
                _sum: { earning_amount: true }, _count: true
            }),
            prisma.deliveryAssignment.aggregate({
                where: { partner_id: partner.id, status: 'delivered' },
                _sum: { earning_amount: true }, _count: true
            }),
            prisma.deliveryAssignment.findMany({
                where: { partner_id: partner.id, status: 'delivered', updated_at: { gte: sevenDaysStart } },
                select: { earning_amount: true, updated_at: true },
                orderBy: { updated_at: 'asc' }
            })
        ]);
        const dailyData = {};
        for (let i = 0; i <= 6; i++) {
            const dateStr = indiaDateKey(shiftIndiaDays(sevenDaysStart, i));
            dailyData[dateStr] = { earnings: 0, deliveries: 0 };
        }
        recentAssignments.forEach(a => {
            const dateStr = indiaDateKey(new Date(a.updated_at));
            if (dailyData[dateStr]) {
                dailyData[dateStr].earnings += Number(a.earning_amount || 0);
                dailyData[dateStr].deliveries += 1;
            }
        });
        const ledger_statement = await getAccountStatement(`rider_payable:${partner.id}`).catch(() => null);
        res.json({
            success: true,
            data: {
                today: { earnings: Number(todayAgg._sum.earning_amount || 0), deliveries: todayAgg._count },
                week: { earnings: Number(weekAgg._sum.earning_amount || 0), deliveries: weekAgg._count },
                month: { earnings: Number(monthAgg._sum.earning_amount || 0), deliveries: monthAgg._count },
                allTime: { earnings: Number(totalAgg._sum.earning_amount || 0), deliveries: totalAgg._count },
                chartData: Object.keys(dailyData).sort().map(date => ({ date, ...dailyData[date] })),
                ledger_statement,
            }
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch earnings' } });
    }
});
// GET /delivery/orders/history — completed deliveries
router.get('/orders/history', async (req, res) => {
    const user = req.user;
    const page = parseInt(req.query.page || '1');
    const limit = parseInt(req.query.limit || '20');
    try {
        const partner = await requireActivePartner(user.id, res);
        if (!partner)
            return;
        const [assignments, total] = await Promise.all([
            prisma.deliveryAssignment.findMany({
                where: { partner_id: partner.id, status: 'delivered' },
                include: {
                    order: {
                        include: {
                            restaurant: { select: { name: true, city: true } },
                            delivery_address: { select: { address_line: true, city: true } }
                        }
                    }
                },
                orderBy: { updated_at: 'desc' },
                skip: (page - 1) * limit,
                take: limit
            }),
            prisma.deliveryAssignment.count({ where: { partner_id: partner.id, status: 'delivered' } })
        ]);
        res.json({
            success: true,
            data: assignments.map((assignment) => ({
                ...assignment,
                order: assignment.order ? sanitizeOrderForRider(assignment.order) : assignment.order,
            })),
            total,
            page,
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch history' } });
    }
});
export default router;
//# sourceMappingURL=delivery.routes.js.map