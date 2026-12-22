import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import multer from 'multer';
import { uploadFile as uploadPrivateDocument, getSignedDocumentUrl } from '../utils/storage.js';
import { uploadFile as uploadPublicAsset, validateFile, generateFilename } from '../services/storage.service.js';
import { findRestaurantPartner } from '../utils/restaurantPartner.js';
import { encryptPii, decryptPii } from '../utils/piiCrypto.js';
import { parseOptionalCoordinates } from '../utils/coordinates.js';
import { supabase } from '../utils/supabase.js';
import { verifyPartnerKyc } from '../services/kyc.service.js';
const router = Router();
// Configure Multer for in-memory storage (5MB limit)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }
});
// All onboarding routes require authentication
router.use(authenticate);
// ─── CUSTOMER ONBOARDING ─────────────────────────────────────────────────────
// PATCH /onboarding/customer — update customer profile (location, preferences)
router.patch('/customer', async (req, res) => {
    const user = req.user;
    const { dob, address, preferences } = req.body;
    try {
        // We will save the address and mark some onboarding flags if needed.
        // Address format: { label, address_line, city, state, pincode, latitude, longitude }
        if (address) {
            await prisma.address.create({
                data: {
                    user_id: user.id,
                    label: address.label || 'home',
                    address_line: address.address_line || '',
                    city: address.city || '',
                    state: address.state || '',
                    pincode: address.pincode || '',
                    latitude: address.latitude || 0,
                    longitude: address.longitude || 0,
                    is_default: true,
                }
            });
        }
        if (dob) {
            await prisma.user.update({
                where: { id: user.id },
                data: { dob: new Date(dob) }
            });
        }
        // Since preferences are not yet explicitly modelled in DB for user, 
        // we can either add them to the User model as JSON or skip for now. 
        // The PRD mentions dietary preferences, favourite cuisines, etc.
        const updatedUser = await prisma.user.findUnique({ where: { id: user.id } });
        res.json({ success: true, data: updatedUser, message: 'Customer profile updated' });
    }
    catch (error) {
        console.error('Customer onboarding error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update customer profile', details: error.message } });
    }
});
// ─── RESTAURANT ONBOARDING ───────────────────────────────────────────────────
// POST /onboarding/restaurant — start or update restaurant onboarding
router.post('/restaurant', async (req, res) => {
    const user = req.user;
    if (user.role === 'admin') {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin accounts cannot onboard as a restaurant partner' } });
        return;
    }
    const { name, type, owner_name, phone, email, address_line, city, state, pincode, latitude, longitude, service_radius_km, avg_preparation_time_mins, is_pure_veg, cuisine_tags, onboarding_step } = req.body;
    try {
        // Check if restaurant already exists for this user (via RestaurantPartner link)
        const existingPartner = await findRestaurantPartner(user);
        const normalizedPincode = pincode ? String(pincode).trim() : '';
        if (existingPartner) {
            // Update existing restaurant details without bypassing admin approval state
            const restaurant = await prisma.restaurant.update({
                where: { id: existingPartner.restaurant_id },
                data: {
                    ...(name !== undefined && { name }),
                    ...(type !== undefined && { type }),
                    ...(owner_name !== undefined && { owner_name }),
                    ...(phone !== undefined && { phone }),
                    ...(email !== undefined && { email }),
                    ...(address_line !== undefined && { address_line }),
                    ...(city !== undefined && { city }),
                    ...(state !== undefined && { state }),
                    ...(pincode !== undefined && { pincode: normalizedPincode }),
                    ...(latitude !== undefined && { latitude }),
                    ...(longitude !== undefined && { longitude }),
                    ...(service_radius_km !== undefined && { service_radius_km }),
                    ...(avg_preparation_time_mins !== undefined && { avg_preparation_time_mins }),
                    ...(is_pure_veg !== undefined && { is_pure_veg }),
                    ...(cuisine_tags !== undefined && { cuisine_tags }),
                }
            });
            res.json({ success: true, data: restaurant, onboarding_step });
        }
        else {
            // New restaurants wait in pending state until admin approval (matching production workflow)
            const restaurant = await prisma.restaurant.create({
                data: {
                    name: name || 'My Restaurant',
                    type: type || 'restaurant',
                    owner_name: owner_name || user.name,
                    phone: phone || user.phone,
                    email: email || user.email,
                    address_line: address_line || '',
                    city: city || '',
                    state: state || '',
                    pincode: normalizedPincode,
                    latitude: latitude || 0,
                    longitude: longitude || 0,
                    service_radius_km: service_radius_km || 5,
                    avg_preparation_time_mins,
                    is_pure_veg: is_pure_veg || false,
                    cuisine_tags: cuisine_tags || [],
                    commission_rate: 15.0,
                    status: 'pending',
                    approval_status: 'pending',
                    account_status: 'inactive',
                    visibility_status: 'hidden',
                    operating_status: 'closed',
                    is_open: false,
                    partners: {
                        create: {
                            name: owner_name || user.name,
                            phone: user.phone,
                            email: user.email,
                            role: 'owner',
                        }
                    }
                }
            });
            // Update user role to restaurant_partner
            await prisma.user.update({ where: { id: user.id }, data: { role: 'restaurant_partner' } });
            res.status(201).json({ success: true, data: restaurant, onboarding_step });
        }
    }
    catch (error) {
        console.error('Restaurant onboarding error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Onboarding failed', details: error.message } });
    }
});
// POST /onboarding/restaurant/submit — submit application for admin approval
router.post('/restaurant/submit', async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Restaurant onboarding not started' } });
            return;
        }
        const current = partner.restaurant;
        if (current?.status === 'suspended' ||
            current?.status === 'rejected' ||
            current?.approval_status === 'suspended' ||
            current?.approval_status === 'rejected') {
            res.status(403).json({
                success: false,
                error: { code: 'FORBIDDEN', message: 'Suspended or rejected applications cannot be resubmitted directly. Contact support.' },
            });
            return;
        }
        if (current?.status === 'active' && current?.approval_status === 'approved') {
            res.json({ success: true, data: current, message: 'Restaurant application is already approved' });
            return;
        }
        const restaurant = await prisma.restaurant.update({
            where: { id: partner.restaurant_id },
            data: {
                status: 'pending',
                approval_status: 'pending',
                account_status: 'inactive',
                visibility_status: 'hidden',
                operating_status: 'closed',
                is_open: false,
            }
        });
        res.json({
            success: true,
            data: restaurant,
            message: 'Application submitted for admin review'
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Submit failed' } });
    }
});
// GET /onboarding/restaurant/status — get application status
router.get('/restaurant/status', async (req, res) => {
    const user = req.user;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.json({ success: true, data: null, message: 'No restaurant onboarding found' });
            return;
        }
        res.json({ success: true, data: partner.restaurant });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch status' } });
    }
});
// ─── DELIVERY ONBOARDING ─────────────────────────────────────────────────────
// POST /onboarding/delivery — start or update delivery partner onboarding
router.post('/delivery', async (req, res) => {
    const user = req.user;
    if (user.role === 'admin') {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin accounts cannot onboard as a delivery partner' } });
        return;
    }
    const { vehicle_type, vehicle_number, vehicle_model, license_number, bank_account_number, ifsc_code, upi_id, availability_type, onboarding_step, latitude, longitude, current_latitude, current_longitude, } = req.body;
    const coordCheck = parseOptionalCoordinates(latitude !== undefined ? latitude : current_latitude, longitude !== undefined ? longitude : current_longitude);
    if (!coordCheck.valid) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: coordCheck.message } });
        return;
    }
    try {
        const existing = await prisma.deliveryPartner.findFirst({ where: { user_id: user.id } });
        if (existing) {
            const incomingAccount = bank_account_number !== undefined ? encryptPii(bank_account_number) : undefined;
            const incomingUpi = upi_id !== undefined ? encryptPii(upi_id) : undefined;
            const bankChanged = (bank_account_number !== undefined && bank_account_number !== decryptPii(existing.bank_account_number)) ||
                (ifsc_code !== undefined && ifsc_code !== existing.ifsc_code) ||
                (upi_id !== undefined && upi_id !== decryptPii(existing.upi_id));
            const updated = await prisma.deliveryPartner.update({
                where: { id: existing.id },
                data: {
                    vehicle_type,
                    vehicle_number,
                    vehicle_model,
                    license_number,
                    bank_account_number: incomingAccount ?? existing.bank_account_number,
                    ifsc_code,
                    upi_id: incomingUpi ?? existing.upi_id,
                    availability_type,
                    ...(coordCheck.latitude !== undefined ? { current_latitude: coordCheck.latitude } : {}),
                    ...(coordCheck.longitude !== undefined ? { current_longitude: coordCheck.longitude } : {}),
                    ...(bankChanged ? { razorpay_contact_id: null, razorpay_fund_account_id: null } : {}),
                }
            });
            res.json({
                success: true,
                data: {
                    ...updated,
                    bank_account_number: decryptPii(updated.bank_account_number),
                    upi_id: decryptPii(updated.upi_id),
                },
                onboarding_step,
            });
        }
        else {
            const partner = await prisma.deliveryPartner.create({
                data: {
                    user_id: user.id,
                    name: user.name,
                    phone: user.phone,
                    vehicle_type: vehicle_type || '',
                    vehicle_number: vehicle_number || '',
                    vehicle_model: vehicle_model || '',
                    license_number: license_number || '',
                    bank_account_number: encryptPii(bank_account_number) || '',
                    ifsc_code: ifsc_code || '',
                    upi_id: encryptPii(upi_id),
                    availability_type: availability_type || 'full_time',
                    ...(coordCheck.latitude !== undefined ? { current_latitude: coordCheck.latitude } : {}),
                    ...(coordCheck.longitude !== undefined ? { current_longitude: coordCheck.longitude } : {}),
                }
            });
            await prisma.user.update({ where: { id: user.id }, data: { role: 'delivery_partner' } });
            res.status(201).json({
                success: true,
                data: {
                    ...partner,
                    bank_account_number: decryptPii(partner.bank_account_number),
                    upi_id: decryptPii(partner.upi_id),
                },
                onboarding_step,
            });
        }
    }
    catch (error) {
        console.error('Delivery onboarding error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Onboarding failed' } });
    }
});
// POST /onboarding/delivery/submit
router.post('/delivery/submit', async (req, res) => {
    const user = req.user;
    try {
        const partner = await prisma.deliveryPartner.findFirst({ where: { user_id: user.id } });
        if (!partner) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Delivery onboarding not started' } });
            return;
        }
        if (partner.status === 'suspended' || partner.status === 'rejected') {
            res.status(403).json({
                success: false,
                error: { code: 'FORBIDDEN', message: 'Suspended or rejected applications cannot be resubmitted directly.' },
            });
            return;
        }
        if (partner.status === 'active') {
            res.json({ success: true, data: partner, message: 'Delivery application is already active' });
            return;
        }
        const updated = await prisma.deliveryPartner.update({
            where: { id: partner.id },
            data: { status: 'pending' }
        });
        res.json({ success: true, data: updated, message: 'Application submitted for review' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Submit failed' } });
    }
});
// GET /onboarding/delivery/status — get application status
router.get('/delivery/status', async (req, res) => {
    const user = req.user;
    try {
        const partner = await prisma.deliveryPartner.findFirst({
            where: { user_id: user.id }
        });
        if (!partner) {
            res.json({ success: true, data: null, message: 'No delivery onboarding found' });
            return;
        }
        res.json({
            success: true,
            data: {
                ...partner,
                bank_account_number: decryptPii(partner.bank_account_number),
                upi_id: decryptPii(partner.upi_id),
            },
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch status' } });
    }
});
const ALLOWED_KYC_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
    'application/pdf',
]);
function isAllowedKycDocument(file) {
    const mime = String(file.mimetype || '').split(';')[0].trim().toLowerCase();
    return ALLOWED_KYC_MIME_TYPES.has(mime) && file.size <= 5 * 1024 * 1024;
}
// POST /onboarding/restaurant/documents — upload documents
router.post('/restaurant/documents', upload.fields([
    { name: 'fssai_certificate', maxCount: 1 },
    { name: 'pan_card', maxCount: 1 },
    { name: 'cover_image', maxCount: 1 },
    { name: 'logo', maxCount: 1 }
]), async (req, res) => {
    const user = req.user;
    const files = req.files;
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Restaurant onboarding not started' } });
            return;
        }
        const updates = {};
        const uploadedDocs = {};
        const timestamp = Date.now();
        for (const field of ['fssai_certificate', 'pan_card', 'cover_image', 'logo']) {
            if (files && files[field] && files[field].length > 0) {
                const file = files[field][0];
                if (file) {
                    const isImageOnly = field === 'cover_image' || field === 'logo';
                    if (isImageOnly) {
                        const check = validateFile(file.buffer, file.mimetype, file.size);
                        if (!check.valid) {
                            res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: check.error } });
                            return;
                        }
                    }
                    else if (!isAllowedKycDocument(file)) {
                        res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: 'Invalid KYC file. Upload JPG, PNG, WEBP, or PDF up to 5MB.' } });
                        return;
                    }
                    if (field === 'cover_image' || field === 'logo') {
                        const filename = generateFilename(file.originalname, field);
                        const { path: assetPath, publicUrl } = await uploadPublicAsset(partner.restaurant_id, 'profile', filename, file.buffer, file.mimetype);
                        uploadedDocs[field] = publicUrl;
                        if (field === 'cover_image') {
                            updates.cover_image_url = assetPath;
                        }
                        else {
                            updates.logo_url = assetPath;
                        }
                    }
                    else {
                        const ext = file.originalname.split('.').pop() || 'jpg';
                        const filename = `restaurants/${partner.restaurant_id}/${field}_${timestamp}.${ext}`;
                        const privatePath = await uploadPrivateDocument(file.buffer, 'documents', filename, file.mimetype);
                        uploadedDocs[field] = (await getSignedDocumentUrl(privatePath)) || privatePath;
                        await prisma.restaurantDocument.create({
                            data: {
                                restaurant_id: partner.restaurant_id,
                                document_type: field,
                                document_url: privatePath,
                            },
                        });
                    }
                }
            }
        }
        if (Object.keys(updates).length > 0) {
            await prisma.restaurant.update({
                where: { id: partner.restaurant_id },
                data: updates
            });
        }
        res.json({ success: true, message: 'Documents uploaded successfully', urls: uploadedDocs });
    }
    catch (error) {
        console.error('Restaurant document upload error:', error);
        res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message: 'Failed to upload documents', details: error.message } });
    }
});
// POST /onboarding/delivery/documents
router.post('/delivery/documents', upload.fields([
    { name: 'id_proof', maxCount: 1 },
    { name: 'driving_license', maxCount: 1 },
    { name: 'vehicle_rc', maxCount: 1 }
]), async (req, res) => {
    const user = req.user;
    const files = req.files;
    try {
        const partner = await prisma.deliveryPartner.findFirst({ where: { user_id: user.id } });
        if (!partner) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Delivery onboarding not started' } });
            return;
        }
        const uploadedDocs = {};
        const timestamp = Date.now();
        for (const field of ['id_proof', 'driving_license', 'vehicle_rc']) {
            if (files && files[field] && files[field].length > 0) {
                const file = files[field][0];
                if (file) {
                    if (!isAllowedKycDocument(file)) {
                        res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: 'Invalid KYC file. Upload JPG, PNG, WEBP, or PDF up to 5MB.' } });
                        return;
                    }
                    const ext = file.originalname.split('.').pop() || 'jpg';
                    const filename = `delivery/${partner.id}/${field}_${timestamp}.${ext}`;
                    const privatePath = await uploadPrivateDocument(file.buffer, 'documents', filename, file.mimetype);
                    uploadedDocs[field] = (await getSignedDocumentUrl(privatePath)) || privatePath;
                    await prisma.deliveryPartnerDocument.create({
                        data: {
                            partner_id: partner.id,
                            document_type: field,
                            document_url: privatePath,
                        },
                    });
                }
            }
        }
        res.json({ success: true, message: 'Documents uploaded successfully', urls: uploadedDocs });
    }
    catch (error) {
        console.error('Delivery document upload error:', error);
        res.status(500).json({ success: false, error: { code: 'UPLOAD_FAILED', message: 'Failed to upload documents', details: error.message } });
    }
});
// POST /onboarding/upload-url — generate direct-to-storage pre-signed upload URL
router.post('/upload-url', async (req, res) => {
    const user = req.user;
    const { bucket = 'documents', folder = 'kyc', filename = 'document.pdf' } = req.body || {};
    const safeBucket = bucket === 'restaurant-assets' ? 'restaurant-assets' : 'documents';
    const safeName = String(filename).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
    const path = `${String(folder).replace(/[^a-zA-Z0-9_-]/g, '')}/${user.id}/${Date.now()}_${safeName}`;
    try {
        const storageApi = supabase?.storage?.from(safeBucket);
        if (typeof storageApi?.createSignedUploadUrl === 'function') {
            const { data, error } = await storageApi.createSignedUploadUrl(path);
            if (error) {
                res.status(500).json({ success: false, error: { code: 'UPLOAD_URL_FAILED', message: error.message } });
                return;
            }
            res.json({
                success: true,
                data: {
                    bucket: safeBucket,
                    path,
                    signed_url: data?.signedUrl,
                    token: data?.token,
                },
            });
            return;
        }
        res.json({
            success: true,
            data: {
                bucket: safeBucket,
                path,
                signed_url: null,
                token: null,
            },
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error?.message || 'Failed to generate upload URL' } });
    }
});
// POST /onboarding/verify-kyc — run automated KYC verification for restaurant or delivery partner
router.post('/verify-kyc', async (req, res) => {
    const user = req.user;
    const { entity_type, entity_id, pan, fssai, ifsc, bank_account, driving_licence } = req.body || {};
    if (!['restaurant', 'delivery_partner'].includes(entity_type) || !entity_id) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'entity_type and entity_id are required' } });
        return;
    }
    try {
        if (entity_type === 'restaurant') {
            const partner = await findRestaurantPartner(user);
            if (!partner || partner.restaurant_id !== entity_id) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this restaurant' } });
                return;
            }
        }
        else {
            const dp = await prisma.deliveryPartner.findUnique({ where: { user_id: user.id }, select: { id: true } });
            if (!dp || dp.id !== entity_id) {
                res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Not authorized for this delivery partner' } });
                return;
            }
        }
        const result = await verifyPartnerKyc({
            entityType: entity_type,
            entityId: String(entity_id),
            pan,
            fssai,
            ifsc,
            bankAccount: bank_account,
            drivingLicence: driving_licence,
        });
        res.json({ success: true, data: result });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: error?.message || 'KYC verification failed' } });
    }
});
export default router;
//# sourceMappingURL=onboarding.routes.js.map