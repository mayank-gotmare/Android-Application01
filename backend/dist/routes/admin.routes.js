import { Router } from 'express';
import { authenticate, authorizeRole, authorizePermission } from '../middlewares/auth.js';
import { invalidateConfigCache } from '../utils/configCache.js';
import { runFinanceReconciliationOnce } from '../jobs/financeReconciler.js';
import { prisma } from '../utils/prisma.js';
import { getPublicUrl, uploadFile, deleteFile, validateFile, generateFilename } from '../services/storage.service.js';
import multer from 'multer';
import Razorpay from 'razorpay';
import { refundQueue, cancelOrderTimeout } from '../jobs/queues.js';
import { getQueueHealth } from '../utils/memoryQueue.js';
import { getRedisMode, isRedisConnected } from '../utils/redis.js';
import { isSweeperActive } from '../jobs/sweeper.js';
import { getLaunchDaySettings } from '../utils/launchDay.js';
import { getIO, isSocketActive } from '../socket.js';
import { stripOrderSensitiveFields } from '../utils/orderSanitizer.js';
import { getIndiaDayStart } from '../utils/timezone.js';
import { maskAccountNumber, maskPan, maskUpi } from '../utils/piiCrypto.js';
import { extractStorageObjectPath, getSignedDocumentUrl } from '../utils/storage.js';
import { computeGeohash, invalidateZoneCache } from '../services/geo.service.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
    key_secret: process.env.RAZORPAY_KEY_SECRET || 'rzp_secret_mock',
});
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
});
const router = Router();
// All admin routes require authentication + admin role
router.use(authenticate, authorizeRole(['admin']));
const ALLOWED_CONFIG_KEYS = new Set([
    'PLATFORM_FEE',
    'DELIVERY_BASE_FEE',
    'DELIVERY_PER_KM_FEE',
    'ORDER_ACCEPT_TIMEOUT_MINS',
    'ONLINE_PAYMENT_ENABLED',
    'FREE_DELIVERY_ENABLED',
    'LAUNCH_DAY_END_DATE',
    'WHATSAPP_ALERT_RECIPIENTS',
    'SHED_RECOMMENDATIONS',
    'DISABLE_COD',
    'DISABLE_ONLINE_PAYMENTS',
    'SURGE_OVERRIDE',
]);
function validateAdminConfigValue(key, value) {
    if (!ALLOWED_CONFIG_KEYS.has(key)) {
        return { valid: false, error: `Config key "${key}" is not allowed.` };
    }
    const raw = String(value ?? '').trim();
    if (['PLATFORM_FEE', 'DELIVERY_BASE_FEE', 'DELIVERY_PER_KM_FEE', 'ORDER_ACCEPT_TIMEOUT_MINS'].includes(key)) {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0 || n > 1000) {
            return { valid: false, error: `${key} must be a non-negative number up to 1000.` };
        }
        return { valid: true, normalized: String(n) };
    }
    if (['ONLINE_PAYMENT_ENABLED', 'FREE_DELIVERY_ENABLED', 'SHED_RECOMMENDATIONS', 'DISABLE_COD', 'DISABLE_ONLINE_PAYMENTS'].includes(key)) {
        const lower = raw.toLowerCase();
        if (!['true', 'false', '1', '0', 'on', 'off'].includes(lower)) {
            return { valid: false, error: `${key} must be a boolean string ("true" or "false").` };
        }
        return { valid: true, normalized: ['true', '1', 'on'].includes(lower) ? 'true' : 'false' };
    }
    if (key === 'LAUNCH_DAY_END_DATE') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
            return { valid: false, error: 'LAUNCH_DAY_END_DATE must use YYYY-MM-DD format.' };
        }
        return { valid: true, normalized: raw };
    }
    if (key === 'WHATSAPP_ALERT_RECIPIENTS') {
        const list = raw.split(',').map((p) => p.trim()).filter(Boolean);
        if (list.length === 0 || list.some((p) => !/^\+?\d{10,15}$/.test(p))) {
            return { valid: false, error: 'WHATSAPP_ALERT_RECIPIENTS must be comma-separated mobile numbers.' };
        }
        return { valid: true, normalized: list.join(',') };
    }
    return { valid: true, normalized: raw };
}
async function formatAdminRestaurant(restaurant) {
    const docs = Array.isArray(restaurant.documents)
        ? await Promise.all(restaurant.documents.map(async (doc) => ({
            ...doc,
            document_url: (await getSignedDocumentUrl(doc.document_url)) || doc.document_url,
        })))
        : undefined;
    return {
        ...restaurant,
        bank_account_number: maskAccountNumber(restaurant.bank_account_number),
        pan_number: maskPan(restaurant.pan_number),
        ...(docs ? { documents: docs } : {}),
    };
}
// ─── RESTAURANT MANAGEMENT ──────────────────────────────────────────────────
router.get('/restaurants', async (req, res) => {
    const { status } = req.query;
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '50', 10)));
    const skip = (page - 1) * limit;
    try {
        const whereClause = {};
        if (status && status !== 'all') {
            whereClause.OR = [
                { approval_status: status },
                { status: status },
            ];
        }
        const [restaurants, total] = await Promise.all([
            prisma.restaurant.findMany({
                where: whereClause,
                skip,
                take: limit,
                include: { documents: true },
                orderBy: { created_at: 'desc' },
            }),
            prisma.restaurant.count({ where: whereClause }),
        ]);
        const formatted = await Promise.all(restaurants.map(formatAdminRestaurant));
        res.json({ success: true, data: formatted, total, page });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch restaurants' } });
    }
});
router.patch('/restaurants/:id/approve', async (req, res) => {
    try {
        const updated = await prisma.restaurant.update({
            where: { id: req.params.id },
            data: {
                status: 'active',
                approval_status: 'approved',
                account_status: 'active',
                visibility_status: 'visible',
                operating_status: 'open',
                is_open: true,
                approved_by: req.user.id,
                approved_at: new Date(),
            }
        });
        res.json({ success: true, data: await formatAdminRestaurant(updated) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to approve restaurant' } });
    }
});
router.patch('/restaurants/:id/reject', async (req, res) => {
    const reason = req.body?.reason ?? req.body?.rejection_reason ?? null;
    try {
        const updated = await prisma.restaurant.update({
            where: { id: req.params.id },
            data: {
                status: 'rejected',
                approval_status: 'rejected',
                account_status: 'inactive',
                visibility_status: 'hidden',
                operating_status: 'closed',
                is_open: false,
                rejection_reason: reason,
            }
        });
        res.json({ success: true, data: await formatAdminRestaurant(updated), reason });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to reject restaurant' } });
    }
});
router.patch('/restaurants/:id/suspend', async (req, res) => {
    try {
        const updated = await prisma.restaurant.update({
            where: { id: req.params.id },
            data: {
                status: 'suspended',
                approval_status: 'suspended',
                account_status: 'inactive',
                visibility_status: 'hidden',
                operating_status: 'closed',
                is_open: false
            }
        });
        res.json({ success: true, data: await formatAdminRestaurant(updated) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to suspend restaurant' } });
    }
});
// GET /admin/documents/signed-url?path=restaurants/...
router.get('/documents/signed-url', async (req, res) => {
    const rawPath = String(req.query.path || '').trim();
    const cleanPath = extractStorageObjectPath(rawPath, 'documents');
    if (!cleanPath || cleanPath.includes('..') || !/^(restaurants|delivery)\//.test(cleanPath)) {
        res.status(400).json({ success: false, error: { code: 'INVALID_PATH', message: 'Valid KYC document path required' } });
        return;
    }
    try {
        const signedUrl = await getSignedDocumentUrl(cleanPath, 'documents', 3600);
        res.json({ success: true, data: { signedUrl } });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to sign document URL' } });
    }
});
router.patch('/restaurants/:id/status', async (req, res) => {
    const { status } = req.body;
    if (!['pending', 'active', 'suspended', 'rejected'].includes(status)) {
        return res.status(400).json({ success: false, message: 'Invalid status' });
    }
    try {
        const updated = await prisma.restaurant.update({
            where: { id: req.params.id },
            data: {
                status,
                approval_status: status === 'active' ? 'approved' : status,
                account_status: status === 'active' ? 'active' : 'inactive',
                visibility_status: status === 'active' ? 'visible' : 'hidden',
                operating_status: status === 'active' ? 'open' : 'closed',
                is_open: status === 'active'
            }
        });
        res.json({ success: true, data: updated });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update status' } });
    }
});
// ─── PROFILE ROUTES ─────────────────────────────────────────────────────────
router.get('/profile', async (req, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            select: { id: true, name: true, phone: true, email: true, profile_photo_url: true }
        });
        if (!user) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User not found' } });
            return;
        }
        user.profile_photo_url = getPublicUrl(user.profile_photo_url);
        res.json({ success: true, data: user });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch profile' } });
    }
});
router.put('/profile', async (req, res) => {
    const { name, phone, email } = req.body;
    if (!name || !phone) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Name and phone are required' } });
        return;
    }
    try {
        const user = await prisma.user.update({
            where: { id: req.user.id },
            data: { name, phone, email },
            select: { id: true, name: true, phone: true, email: true, profile_photo_url: true }
        });
        user.profile_photo_url = getPublicUrl(user.profile_photo_url);
        res.json({ success: true, data: user });
    }
    catch (error) {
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
        const filename = generateFilename(file.originalname, 'profile');
        const path = `users/${req.user.id}/${filename}`;
        const uploadResult = await uploadFile('users', req.user.id, filename, file.buffer, file.mimetype);
        const oldUser = await prisma.user.findUnique({ where: { id: req.user.id }, select: { profile_photo_url: true } });
        if (oldUser?.profile_photo_url) {
            await deleteFile(oldUser.profile_photo_url);
        }
        await prisma.user.update({
            where: { id: req.user.id },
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
        const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { profile_photo_url: true } });
        if (user?.profile_photo_url) {
            await deleteFile(user.profile_photo_url);
            await prisma.user.update({
                where: { id: req.user.id },
                data: { profile_photo_url: null }
            });
        }
        res.json({ success: true, message: 'Photo deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to delete photo' } });
    }
});
// ─── PLATFORM CONFIG ────────────────────────────────────────────────────────
// GET /admin/config
router.get('/config', async (_req, res) => {
    try {
        const configs = await prisma.adminConfig.findMany();
        res.json({ success: true, data: configs });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch config' } });
    }
});
router.get('/launch-status', async (_req, res) => {
    try {
        const todayStart = getIndiaDayStart();
        const settings = await getLaunchDaySettings();
        const statuses = ['pending', 'restaurant_confirmed', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];
        const counts = await Promise.all(statuses.map(status => prisma.order.count({ where: { status, created_at: { gte: todayStart } } })));
        res.json({
            success: true,
            data: {
                ...settings,
                realTimeSystemActive: isSocketActive(),
                redisMode: getRedisMode(),
                redisConnected: isRedisConnected(),
                queueHealth: getQueueHealth(),
                recoverySweeperActive: isSweeperActive(),
                todayOrders: counts.reduce((sum, value) => sum + value, 0),
                statusCounts: Object.fromEntries(statuses.map((status, index) => [status, counts[index]]))
            }
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load launch status' } });
    }
});
// PUT /admin/config (whitelisted keys & typed values only)
router.put('/config', authorizePermission('super_admin'), async (req, res) => {
    const adminId = req.user.id;
    const { configs } = req.body;
    if (!Array.isArray(configs) || configs.length === 0) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'configs must be a non-empty array' } });
        return;
    }
    const normalizedConfigs = [];
    for (const c of configs) {
        const check = validateAdminConfigValue(String(c?.key || '').trim(), c?.value);
        if (!check.valid) {
            res.status(400).json({ success: false, error: { code: 'INVALID_CONFIG_KEY', message: check.error } });
            return;
        }
        normalizedConfigs.push({
            key: String(c.key).trim(),
            value: check.normalized,
            description: c.description,
        });
    }
    try {
        const updated = await Promise.all(normalizedConfigs.map(c => prisma.adminConfig.upsert({
            where: { key: c.key },
            update: { value: c.value, updated_by: adminId },
            create: { key: c.key, value: c.value, description: c.description || '', updated_by: adminId }
        })));
        await prisma.adminAuditLog.create({
            data: {
                admin_id: adminId,
                action: 'UPDATE_CONFIG',
                target_type: 'Platform',
                details: { keys_updated: normalizedConfigs.map(c => c.key) }
            }
        });
        await invalidateConfigCache(Object.fromEntries(normalizedConfigs.map(c => [c.key, c.value])));
        res.json({ success: true, data: updated });
    }
    catch (error) {
        console.error('Update config error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update config' } });
    }
});
// GET /admin/whatsapp-alerts - delivery audit trail for backup order alerts
router.get('/whatsapp-alerts', async (req, res) => {
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10));
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '50'), 10)));
    try {
        const [logs, total] = await Promise.all([
            prisma.whatsAppNotificationLog.findMany({
                skip: (page - 1) * limit,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: { order: { select: { id: true, created_at: true, restaurant: { select: { name: true } } } } }
            }),
            prisma.whatsAppNotificationLog.count()
        ]);
        res.json({ success: true, data: logs, total, page, limit });
    }
    catch (error) {
        console.error('WhatsApp alert logs error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch WhatsApp alert logs' } });
    }
});
// PUT /admin/whatsapp-alerts/recipients - comma-separated E.164 or Indian mobile numbers
router.put('/whatsapp-alerts/recipients', async (req, res) => {
    const recipients = req.body?.recipients;
    if (!Array.isArray(recipients) || recipients.length === 0 || recipients.some((phone) => !/^\+?\d{10,15}$/.test(String(phone)))) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'recipients must be non-empty mobile numbers' } });
        return;
    }
    try {
        const config = await prisma.adminConfig.upsert({
            where: { key: 'WHATSAPP_ALERT_RECIPIENTS' },
            update: { value: recipients.join(','), updated_by: req.user.id },
            create: { key: 'WHATSAPP_ALERT_RECIPIENTS', value: recipients.join(','), description: 'Backup WhatsApp alert recipients', updated_by: req.user.id }
        });
        res.json({ success: true, data: config });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update WhatsApp recipients' } });
    }
});
// ─── PLATFORM METRICS ───────────────────────────────────────────────────────
// GET /admin/dashboard — platform metrics
router.get('/dashboard', async (_req, res) => {
    try {
        const [totalUsers, totalRestaurants, activeRestaurants, pendingRestaurants, totalDeliveryPartners, pendingDeliveryPartners, totalOrders, openComplaints, launchSettings, totalCustomers, activeCustomers, activeDeliveryPartners,] = await Promise.all([
            prisma.user.count(),
            prisma.restaurant.count(),
            prisma.restaurant.count({ where: { status: 'active' } }),
            prisma.restaurant.count({ where: { status: 'pending' } }),
            prisma.deliveryPartner.count(),
            prisma.deliveryPartner.count({ where: { status: 'pending' } }),
            prisma.order.count(),
            prisma.supportTicket.count({ where: { status: 'open' } }),
            getLaunchDaySettings(),
            prisma.user.count({ where: { role: 'customer' } }),
            prisma.user.count({ where: { role: 'customer', is_active: true } }),
            prisma.deliveryPartner.count({ where: { status: 'active' } }),
        ]);
        res.json({
            success: true,
            data: {
                totalUsers,
                totalRestaurants,
                activeRestaurants,
                pendingRestaurants,
                totalDeliveryPartners,
                pendingDeliveryPartners,
                totalOrders,
                openComplaints,
                launchSettings,
                totalCustomers,
                activeCustomers,
                activeDeliveryPartners,
            }
        });
    }
    catch (error) {
        console.error('Admin dashboard error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch dashboard data' } });
    }
});
// GET /admin/users
router.get('/users', async (req, res) => {
    const search = req.query.search;
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    try {
        const where = search ? {
            OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { email: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
            ]
        } : {};
        const [users, total] = await Promise.all([
            prisma.user.findMany({ where, skip, take: parseInt(limit), orderBy: { created_at: 'desc' } }),
            prisma.user.count({ where }),
        ]);
        res.json({ success: true, data: users, total, page: parseInt(page) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch users' } });
    }
});
// PATCH /admin/users/:id/block
router.patch('/users/:id/block', async (req, res) => {
    const id = req.params.id;
    const { block } = req.body;
    try {
        const user = await prisma.user.update({ where: { id }, data: { is_active: !block } });
        res.json({ success: true, data: user });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update user status' } });
    }
});
// GET /admin/delivery-partners (PII masked & KYC documents signed)
router.get('/delivery-partners', async (req, res) => {
    const status = req.query.status;
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    try {
        const where = status ? { status: status } : {};
        const [partners, total] = await Promise.all([
            prisma.deliveryPartner.findMany({ where, skip, take: parseInt(limit), orderBy: { created_at: 'desc' } }),
            prisma.deliveryPartner.count({ where }),
        ]);
        const maskedPartners = partners.map((p) => ({
            ...p,
            bank_account_number: maskAccountNumber(p.bank_account_number),
            upi_id: maskUpi(p.upi_id),
        }));
        res.json({ success: true, data: maskedPartners, total });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch delivery partners' } });
    }
});
// PATCH /admin/delivery-partners/:id/approve
router.patch('/delivery-partners/:id/approve', async (req, res) => {
    const id = req.params.id;
    try {
        const partner = await prisma.deliveryPartner.update({ where: { id }, data: { status: 'active' } });
        res.json({ success: true, data: partner });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to approve partner' } });
    }
});
// PATCH /admin/delivery-partners/:id/reject
router.patch('/delivery-partners/:id/reject', async (req, res) => {
    const id = req.params.id;
    const { reason } = req.body;
    try {
        const partner = await prisma.deliveryPartner.update({ where: { id }, data: { status: 'rejected' } });
        res.json({ success: true, data: partner, reason });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to reject partner' } });
    }
});
// GET /admin/orders
router.get('/orders', async (req, res) => {
    const status = req.query.status;
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    try {
        const where = status ? { status: status } : {};
        const [orders, total] = await Promise.all([
            prisma.order.findMany({
                where,
                skip,
                take: parseInt(limit),
                include: { customer: true, restaurant: true, order_items: { include: { menu_item: true } } },
                orderBy: { created_at: 'desc' }
            }),
            prisma.order.count({ where }),
        ]);
        res.json({
            success: true,
            data: orders.map((order) => stripOrderSensitiveFields(order, 'admin')),
            total,
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch orders' } });
    }
});
// GET /admin/support
router.get('/support', async (req, res) => {
    const status = req.query.status;
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    try {
        const where = status ? { status: status } : {};
        const [tickets, total] = await Promise.all([
            prisma.supportTicket.findMany({
                where,
                skip,
                take: parseInt(limit),
                include: { customer: true, order: true },
                orderBy: { created_at: 'desc' }
            }),
            prisma.supportTicket.count({ where }),
        ]);
        res.json({ success: true, data: tickets, total });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch support tickets' } });
    }
});
// PATCH /admin/support/:id/resolve — resolves ticket, guards delivered orders, restores stock & notifies
router.patch('/support/:id/resolve', async (req, res) => {
    const id = req.params.id;
    const { resolution_notes, issue_refund, cancel_order } = req.body;
    try {
        const existingTicket = await prisma.supportTicket.findUnique({
            where: { id },
            include: { order: { include: { order_items: true } } },
        });
        if (!existingTicket) {
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Support ticket not found' } });
        }
        if (cancel_order && existingTicket.order?.status === 'delivered') {
            return res.status(400).json({
                success: false,
                error: { code: 'CANNOT_CANCEL_DELIVERED', message: 'Delivered orders cannot be cancelled via support resolution.' },
            });
        }
        const ticket = await prisma.supportTicket.update({
            where: { id },
            data: {
                status: 'resolved',
                resolution_notes,
            },
            include: { order: true },
        });
        if (issue_refund && existingTicket.order_id && existingTicket.order) {
            const order = existingTicket.order;
            if (!['delivered', 'cancelled', 'rejected'].includes(order.status)) {
                const claimed = await prisma.order.updateMany({
                    where: {
                        id: order.id,
                        status: { notIn: ['delivered', 'cancelled', 'rejected'] },
                    },
                    data: {
                        status: 'cancelled',
                        cancelled_by: 'admin',
                        cancellation_reason: resolution_notes || 'Admin support refund',
                    },
                });
                if (claimed.count === 1) {
                    await cancelOrderTimeout(order.id);
                    await prisma.deliveryAssignment.updateMany({
                        where: { order_id: order.id, status: { not: 'delivered' } },
                        data: { status: 'cancelled' },
                    });
                    for (const item of order.order_items || []) {
                        await prisma.menuItem.updateMany({
                            where: { id: item.menu_item_id, stock_quantity: { not: null } },
                            data: { stock_quantity: { increment: item.quantity } },
                        });
                    }
                    try {
                        const io = getIO();
                        const cancelPayload = {
                            orderId: order.id,
                            status: 'cancelled',
                            cancellation_reason: resolution_notes || 'Admin support refund',
                        };
                        io.to(`customer_${order.customer_id}`).emit('order:cancelled', cancelPayload);
                        io.to(`restaurant_${order.restaurant_id}`).emit('order:cancelled', cancelPayload);
                        if (order.delivery_partner_id) {
                            const dp = await prisma.deliveryPartner.findUnique({ where: { id: order.delivery_partner_id } });
                            if (dp)
                                io.to(`delivery_partner_${dp.user_id}`).emit('order:cancelled', cancelPayload);
                        }
                        io.to('admin').emit('order:cancelled', cancelPayload);
                    }
                    catch { }
                }
            }
            if (order.payment_status === 'success' && order.razorpay_payment_id) {
                await refundQueue.add('refund-order', {
                    orderId: order.id,
                    reason: resolution_notes || 'Admin support refund',
                });
                await prisma.adminAuditLog.create({
                    data: {
                        admin_id: req.user.id,
                        action: 'REFUND_QUEUED',
                        target_type: 'Order',
                        target_id: order.id,
                        details: { amount: Number(order.total_amount), reason: resolution_notes },
                    },
                });
            }
            else if (!['delivered', 'cancelled', 'rejected'].includes(order.status)) {
                await prisma.adminAuditLog.create({
                    data: {
                        admin_id: req.user.id,
                        action: 'ORDER_CANCELLED',
                        target_type: 'Order',
                        target_id: order.id,
                        details: { reason: resolution_notes },
                    },
                });
            }
        }
        res.json({ success: true, data: ticket });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to resolve ticket' } });
    }
});
// GET /admin/audit-logs
router.get('/audit-logs', async (req, res) => {
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const action = req.query.action;
    try {
        const where = action ? { action } : {};
        const [logs, total] = await Promise.all([
            prisma.adminAuditLog.findMany({
                where,
                skip,
                take: parseInt(limit),
                include: { admin: { select: { name: true, email: true } } },
                orderBy: { created_at: 'desc' }
            }),
            prisma.adminAuditLog.count({ where })
        ]);
        res.json({ success: true, data: logs, total, page: parseInt(page) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch audit logs' } });
    }
});
// ─── PAYOUTS ─────────────────────────────────────────────────────────────────
// GET /admin/payouts (partner payout PII masked)
router.get('/payouts', async (req, res) => {
    const status = req.query.status;
    const page = req.query.page || '1';
    const limit = req.query.limit || '20';
    const skip = (parseInt(page) - 1) * parseInt(limit);
    try {
        const where = status ? { payout_status: status } : {};
        const [assignments, total] = await Promise.all([
            prisma.deliveryAssignment.findMany({
                where,
                skip,
                take: parseInt(limit),
                include: { partner: true, order: true },
                orderBy: { assigned_at: 'desc' }
            }),
            prisma.deliveryAssignment.count({ where }),
        ]);
        const sanitized = assignments.map((a) => ({
            ...a,
            partner: a.partner ? {
                ...a.partner,
                bank_account_number: maskAccountNumber(a.partner.bank_account_number),
                upi_id: maskUpi(a.partner.upi_id),
            } : a.partner,
        }));
        res.json({ success: true, data: sanitized, total, page: parseInt(page) });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch payouts' } });
    }
});
// POST /admin/payouts/:id/retry — retry a failed payout
router.post('/payouts/:id/retry', async (req, res) => {
    const { id } = req.params;
    try {
        const assignment = await prisma.deliveryAssignment.findUnique({
            where: { id: id },
            include: { partner: true }
        });
        if (!assignment)
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Assignment not found' } });
        if (assignment.payout_status === 'success')
            return res.status(400).json({ success: false, error: { code: 'ALREADY_PAID', message: 'Payout already processed' } });
        if (assignment.payout_status === 'processing')
            return res.status(409).json({ success: false, error: { code: 'PAYOUT_IN_PROGRESS', message: 'Payout is currently processing' } });
        // Reset status and re-enqueue
        await prisma.deliveryAssignment.update({
            where: { id: id },
            data: { payout_status: 'pending', payout_reference_id: null, payout_failure_reason: null }
        });
        const { payoutQueue } = await import('../jobs/queues.js');
        await payoutQueue.add('delivery-payout', { assignment_id: id }, {
            jobId: `payout-retry-${id}-${Date.now()}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 }
        });
        await prisma.adminAuditLog.create({
            data: {
                admin_id: req.user.id,
                action: 'PAYOUT_RETRY',
                target_type: 'DeliveryAssignment',
                target_id: String(id),
                details: { partner_id: assignment.partner_id }
            }
        });
        res.json({ success: true, message: 'Payout retry queued successfully' });
    }
    catch (error) {
        console.error('Payout retry error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to retry payout' } });
    }
});
// ─── FAILED REFUNDS MANAGEMENT ────────────────────────────────────────────────
// GET /admin/refunds/failed — surface orders whose Razorpay refund failed
router.get('/refunds/failed', authorizePermission('finance_ops'), async (_req, res) => {
    try {
        const orders = await prisma.order.findMany({
            where: { refund_status: 'refund_failed' },
            include: {
                customer: { select: { name: true, phone: true } },
                restaurant: { select: { name: true } },
            },
            orderBy: { updated_at: 'desc' },
            take: 50,
        });
        res.json({
            success: true,
            data: orders.map((order) => stripOrderSensitiveFields(order, 'admin')),
        });
    }
    catch (error) {
        console.error('Failed refunds fetch error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch failed refunds' } });
    }
});
// GET /admin/ledger/reconcile — 3-way finance reconciliation report
router.get('/ledger/reconcile', authorizePermission('finance_ops'), async (_req, res) => {
    try {
        const report = await runFinanceReconciliationOnce();
        res.json({ success: true, data: report });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to run finance reconciliation' } });
    }
});
// POST /admin/refunds/:id/retry — re-queue a failed refund
router.post('/refunds/:id/retry', authorizePermission('finance_ops'), async (req, res) => {
    const orderId = req.params.id;
    try {
        const order = await prisma.order.findUnique({ where: { id: orderId } });
        if (!order) {
            return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Order not found' } });
        }
        if (order.payment_status === 'refunded' || order.refund_status === 'refunded') {
            return res.status(409).json({ success: false, error: { code: 'ALREADY_REFUNDED', message: 'Order is already refunded' } });
        }
        if (!order.razorpay_payment_id || order.payment_status !== 'success') {
            return res.status(400).json({ success: false, error: { code: 'INVALID_STATE', message: 'Order has no captured online payment to refund' } });
        }
        await prisma.order.update({
            where: { id: orderId },
            data: { refund_status: 'refund_pending', refund_failure_reason: null },
        });
        await refundQueue.add('refund-order', {
            orderId,
            reason: order.cancellation_reason || 'Admin manual refund retry',
        });
        await prisma.adminAuditLog.create({
            data: {
                admin_id: req.user.id,
                action: 'REFUND_RETRY',
                target_type: 'Order',
                target_id: orderId,
                details: { previous_failure: order.refund_failure_reason },
            },
        });
        res.json({ success: true, message: 'Refund retry queued successfully' });
    }
    catch (error) {
        console.error('Refund retry error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to retry refund' } });
    }
});
// ─── DELIVERY ZONES (Phase 2) ────────────────────────────────────────────────
router.get('/zones', async (_req, res) => {
    try {
        const zones = await prisma.deliveryZone.findMany({
            orderBy: [{ city: 'asc' }, { name: 'asc' }],
        });
        res.json({ success: true, data: zones });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch delivery zones' } });
    }
});
router.post('/zones', async (req, res) => {
    const { city, state, name, polygon_geojson, center_lat, center_lng, is_active, base_delivery_fee, max_radius_km, surge_multiplier } = req.body;
    const lat = Number(center_lat);
    const lng = Number(center_lng);
    if (!city || !state || !name || !polygon_geojson || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'city, state, name, polygon_geojson, center_lat, and center_lng are required' } });
        return;
    }
    try {
        const zone = await prisma.deliveryZone.create({
            data: {
                city: String(city).trim(),
                state: String(state).trim(),
                name: String(name).trim(),
                polygon_geojson,
                center_lat: lat,
                center_lng: lng,
                geohash: computeGeohash(lat, lng, 6),
                is_active: is_active !== undefined ? Boolean(is_active) : true,
                base_delivery_fee: Number.isFinite(Number(base_delivery_fee)) ? Number(base_delivery_fee) : 20,
                max_radius_km: Number.isFinite(Number(max_radius_km)) ? Number(max_radius_km) : 8,
                surge_multiplier: Number.isFinite(Number(surge_multiplier)) ? Number(surge_multiplier) : 1,
            },
        });
        await invalidateZoneCache();
        res.status(201).json({ success: true, data: zone });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to create delivery zone' } });
    }
});
router.put('/zones/:id', async (req, res) => {
    const { city, state, name, polygon_geojson, center_lat, center_lng, is_active, base_delivery_fee, max_radius_km, surge_multiplier } = req.body;
    try {
        const data = {};
        if (city !== undefined)
            data.city = String(city).trim();
        if (state !== undefined)
            data.state = String(state).trim();
        if (name !== undefined)
            data.name = String(name).trim();
        if (polygon_geojson !== undefined)
            data.polygon_geojson = polygon_geojson;
        if (center_lat !== undefined && center_lng !== undefined) {
            const lat = Number(center_lat);
            const lng = Number(center_lng);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                data.center_lat = lat;
                data.center_lng = lng;
                data.geohash = computeGeohash(lat, lng, 6);
            }
        }
        if (is_active !== undefined)
            data.is_active = Boolean(is_active);
        if (base_delivery_fee !== undefined && Number.isFinite(Number(base_delivery_fee)))
            data.base_delivery_fee = Number(base_delivery_fee);
        if (max_radius_km !== undefined && Number.isFinite(Number(max_radius_km)))
            data.max_radius_km = Number(max_radius_km);
        if (surge_multiplier !== undefined && Number.isFinite(Number(surge_multiplier)))
            data.surge_multiplier = Number(surge_multiplier);
        const updated = await prisma.deliveryZone.update({
            where: { id: req.params.id },
            data,
        });
        await invalidateZoneCache();
        res.json({ success: true, data: updated });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update delivery zone' } });
    }
});
export default router;
//# sourceMappingURL=admin.routes.js.map