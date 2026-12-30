import { Router } from 'express';
import { authenticate, authorizeRole } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { uploadFile, deleteFile, validateFile, generateFilename, getPublicUrl } from '../services/storage.service.js';
import { findRestaurantPartner } from '../utils/restaurantPartner.js';
import { encryptPii, decryptPii } from '../utils/piiCrypto.js';
import { parseOptionalCoordinates } from '../utils/coordinates.js';
import { computeGeohash } from '../services/geo.service.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
import { updateLiveRestaurantFlags } from '../jobs/searchIndexer.js';
import multer from 'multer';
const router = Router();
// All profile routes require restaurant_partner auth
router.use(authenticate, authorizeRole(['restaurant_partner']));
// Multer — store in memory so we can pipe to Supabase
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB hard limit at express level
});
// ─── Middleware: Attach restaurant_id ────────────────────────────────────────
const attachRestaurant = async (req, res, next) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner?.restaurant) {
            res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'No active restaurant found for this user' } });
            return;
        }
        req.restaurant_id = partner.restaurant.id;
        req.partner = partner;
        next();
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to verify restaurant access' } });
    }
};
router.use(attachRestaurant);
// ─── GET /api/profile ─────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    try {
        const restaurant = await prisma.restaurant.findUnique({
            where: { id: restaurant_id },
            include: { operating_hours: { orderBy: { day_of_week: 'asc' } } },
        });
        if (!restaurant) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Restaurant not found' } });
            return;
        }
        // Build public URLs from storage paths and decrypt owner's bank/PAN fields cleanly
        const result = {
            ...restaurant,
            pan_number: decryptPii(restaurant.pan_number),
            bank_account_number: decryptPii(restaurant.bank_account_number),
            logo_url: getPublicUrl(restaurant.logo_url),
            cover_image_url: getPublicUrl(restaurant.cover_image_url),
            profile_identity: {
                user_id: req.user.id,
                partner_id: req.partner.id,
                restaurant_id: restaurant.id,
                verified: true,
            },
        };
        await enqueueOutboxEvent(prisma, {
            aggregateType: 'Restaurant',
            aggregateId: restaurant_id,
            topic: 'restaurant.updated',
            payload: { source: 'profile.update' },
        });
        res.json({ success: true, data: result });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch profile' } });
    }
});
// ─── PUT /api/profile ─────────────────────────────────────────────────────────
router.put('/', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const { name, owner_name, phone, email, address_line, city, state, pincode, latitude, longitude, cuisine_tags, type, is_pure_veg, avg_preparation_time_mins, service_radius_km, is_open, pan_number, bank_account_number, ifsc_code, bank_beneficiary_name, } = req.body;
    const coordCheck = parseOptionalCoordinates(latitude, longitude);
    if (!coordCheck.valid) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: coordCheck.message } });
        return;
    }
    try {
        const normalizedPincode = pincode !== undefined ? String(pincode).trim() : undefined;
        const updated = await prisma.restaurant.update({
            where: { id: restaurant_id },
            data: {
                ...(name !== undefined && { name }),
                ...(owner_name !== undefined && { owner_name }),
                ...(phone !== undefined && { phone }),
                ...(email !== undefined && { email }),
                ...(address_line !== undefined && { address_line: String(address_line).trim() }),
                ...(city !== undefined && { city: String(city).trim() }),
                ...(state !== undefined && { state: String(state).trim() }),
                ...(normalizedPincode !== undefined && { pincode: normalizedPincode }),
                ...(coordCheck.latitude !== undefined && { latitude: coordCheck.latitude }),
                ...(coordCheck.longitude !== undefined && { longitude: coordCheck.longitude }),
                ...(coordCheck.latitude !== undefined && coordCheck.longitude !== undefined && {
                    geohash: computeGeohash(coordCheck.latitude, coordCheck.longitude, 6),
                }),
                ...(cuisine_tags !== undefined && { cuisine_tags }),
                ...(type !== undefined && { type }),
                ...(is_pure_veg !== undefined && { is_pure_veg }),
                ...(avg_preparation_time_mins !== undefined && { avg_preparation_time_mins: parseInt(avg_preparation_time_mins) }),
                ...(service_radius_km !== undefined && { service_radius_km: parseFloat(service_radius_km) }),
                ...(is_open !== undefined && {
                    is_open: Boolean(is_open),
                    operating_status: is_open ? 'open' : 'closed',
                }),
                ...(pan_number !== undefined && { pan_number: encryptPii(pan_number.toUpperCase()) }),
                ...(bank_account_number !== undefined && { bank_account_number: encryptPii(bank_account_number) }),
                ...(ifsc_code !== undefined && { ifsc_code: ifsc_code.toUpperCase() }),
                ...(bank_beneficiary_name !== undefined && { bank_beneficiary_name }),
            },
            include: { operating_hours: true },
        });
        const result = {
            ...updated,
            pan_number: decryptPii(updated.pan_number),
            bank_account_number: decryptPii(updated.bank_account_number),
            logo_url: getPublicUrl(updated.logo_url),
            cover_image_url: getPublicUrl(updated.cover_image_url),
        };
        await enqueueOutboxEvent(prisma, {
            aggregateType: 'Restaurant',
            aggregateId: restaurant_id,
            topic: 'restaurant.updated',
            payload: { source: 'profile.update' },
        });
        res.json({ success: true, data: result });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update profile' } });
    }
});
// ─── PATCH /api/profile/accepting-orders ─────────────────────────────────────
router.patch('/accepting-orders', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const { is_open } = req.body;
    if (typeof is_open !== 'boolean') {
        res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'is_open boolean is required' } });
        return;
    }
    try {
        const updated = await prisma.restaurant.update({
            where: { id: restaurant_id },
            data: {
                is_open,
                operating_status: is_open ? 'open' : 'closed',
            },
        });
        await updateLiveRestaurantFlags(restaurant_id, { is_open: updated.is_open });
        await enqueueOutboxEvent(prisma, {
            aggregateType: 'Restaurant',
            aggregateId: restaurant_id,
            topic: 'restaurant.updated',
            payload: { is_open: updated.is_open },
        });
        res.json({ success: true, data: { is_open: updated.is_open, operating_status: updated.operating_status } });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update status' } });
    }
});
// ─── POST /api/profile/logo ───────────────────────────────────────────────────
router.post('/logo', upload.single('image'), async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const file = req.file;
    if (!file) {
        res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'No file provided' } });
        return;
    }
    const validation = validateFile(file.buffer, file.mimetype, file.size);
    if (!validation.valid) {
        res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: validation.error } });
        return;
    }
    try {
        // Get existing logo to delete old one only after the new upload succeeds
        const existing = await prisma.restaurant.findUnique({ where: { id: restaurant_id }, select: { logo_url: true } });
        const filename = generateFilename(file.originalname, 'profile');
        const { path, publicUrl } = await uploadFile(restaurant_id, 'profile', filename, file.buffer, file.mimetype);
        await prisma.restaurant.update({
            where: { id: restaurant_id },
            data: { logo_url: path },
        });
        if (existing?.logo_url && existing.logo_url !== path) {
            await deleteFile(existing.logo_url);
        }
        res.json({ success: true, data: { logo_url: publicUrl, path } });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message: error.message || 'Failed to upload logo' } });
    }
});
// ─── DELETE /api/profile/logo ─────────────────────────────────────────────────
router.delete('/logo', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    try {
        const existing = await prisma.restaurant.findUnique({ where: { id: restaurant_id }, select: { logo_url: true } });
        if (existing?.logo_url) {
            await deleteFile(existing.logo_url);
        }
        await prisma.restaurant.update({ where: { id: restaurant_id }, data: { logo_url: null } });
        res.json({ success: true, message: 'Logo deleted' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to delete logo' } });
    }
});
// ─── POST /api/profile/cover ──────────────────────────────────────────────────
router.post('/cover', upload.single('image'), async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const file = req.file;
    if (!file) {
        res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'No file provided' } });
        return;
    }
    const validation = validateFile(file.buffer, file.mimetype, file.size);
    if (!validation.valid) {
        res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: validation.error } });
        return;
    }
    try {
        const existing = await prisma.restaurant.findUnique({ where: { id: restaurant_id }, select: { cover_image_url: true } });
        const filename = generateFilename(file.originalname, 'cover');
        const { path, publicUrl } = await uploadFile(restaurant_id, 'cover', filename, file.buffer, file.mimetype);
        await prisma.restaurant.update({
            where: { id: restaurant_id },
            data: { cover_image_url: path },
        });
        if (existing?.cover_image_url && existing.cover_image_url !== path) {
            await deleteFile(existing.cover_image_url);
        }
        res.json({ success: true, data: { cover_image_url: publicUrl, path } });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message: error.message || 'Failed to upload cover' } });
    }
});
// ─── DELETE /api/profile/cover ────────────────────────────────────────────────
router.delete('/cover', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    try {
        const existing = await prisma.restaurant.findUnique({ where: { id: restaurant_id }, select: { cover_image_url: true } });
        if (existing?.cover_image_url) {
            await deleteFile(existing.cover_image_url);
        }
        await prisma.restaurant.update({ where: { id: restaurant_id }, data: { cover_image_url: null } });
        res.json({ success: true, message: 'Cover deleted' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to delete cover' } });
    }
});
// ─── PUT /api/profile/hours ───────────────────────────────────────────────────
router.put('/hours', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const { hours } = req.body;
    // hours: Array<{ day_of_week: string, open_time: string, close_time: string, is_closed: boolean }>
    if (!Array.isArray(hours)) {
        res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'hours must be an array' } });
        return;
    }
    try {
        // Delete all existing hours for this restaurant and recreate
        await prisma.restaurantOperatingHour.deleteMany({ where: { restaurant_id } });
        const created = await prisma.restaurantOperatingHour.createMany({
            data: hours.map((h) => ({
                restaurant_id,
                day_of_week: h.day_of_week,
                open_time: new Date(`1970-01-01T${h.open_time}:00Z`),
                close_time: new Date(`1970-01-01T${h.close_time}:00Z`),
                is_closed: h.is_closed ?? false,
            })),
        });
        res.json({ success: true, data: created });
    }
    catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to save operating hours' } });
    }
});
// ─── PATCH /api/profile/busy-mode ─────────────────────────────────────────────
router.patch('/busy-mode', async (req, res) => {
    const restaurant_id = req.restaurant_id;
    const busyMode = Boolean(req.body?.busy_mode);
    const prepOverride = req.body?.prep_time_override_mins !== undefined
        ? Math.max(5, Math.min(180, Number(req.body.prep_time_override_mins)))
        : undefined;
    try {
        const updated = await prisma.restaurant.update({
            where: { id: restaurant_id },
            data: {
                busy_mode: busyMode,
                ...(prepOverride !== undefined && Number.isFinite(prepOverride)
                    ? { avg_preparation_time_mins: prepOverride }
                    : {}),
            },
            select: { id: true, is_open: true, busy_mode: true, avg_preparation_time_mins: true },
        });
        await updateLiveRestaurantFlags(restaurant_id, {
            is_open: updated.is_open,
            busy_mode: updated.busy_mode,
            prep_time_override: updated.avg_preparation_time_mins ?? undefined,
        });
        await enqueueOutboxEvent(prisma, {
            aggregateType: 'Restaurant',
            aggregateId: restaurant_id,
            topic: 'restaurant.updated',
            payload: {
                busy_mode: updated.busy_mode,
                prep_time_override_mins: updated.avg_preparation_time_mins,
            },
        }).catch(() => undefined);
        res.json({ success: true, data: updated });
    }
    catch (error) {
        console.error('[Profile Busy Mode] Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update busy mode' } });
    }
});
export default router;
//# sourceMappingURL=profile.routes.js.map