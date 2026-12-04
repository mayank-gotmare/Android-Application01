import { Router } from 'express';
import { authenticate, authorizeRole, optionalAuthenticate } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { getPublicUrl, uploadFile, deleteFile, validateFile, generateFilename } from '../services/storage.service.js';
import { calculateDistanceKm, parseOptionalCoordinates } from '../utils/coordinates.js';
import multer from 'multer';
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 },
});
const router = Router();
const customerAuth = [authenticate, authorizeRole(['customer'])];
router.use('/notifications', customerAuth);
router.use('/favorites', customerAuth);
router.use('/profile', customerAuth);
router.use('/addresses', customerAuth);
// ─── NOTIFICATIONS ─────────────────────────────────────────────────────────
router.get('/notifications', async (req, res) => {
    try {
        const notifications = await prisma.notification.findMany({
            where: { recipient_id: req.user.id, recipient_type: 'customer' },
            orderBy: { created_at: 'desc' },
            take: 50
        });
        res.json({ success: true, data: notifications });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch notifications' } });
    }
});
router.patch('/notifications/read-all', async (req, res) => {
    try {
        await prisma.notification.updateMany({
            where: { recipient_id: req.user.id, recipient_type: 'customer', is_read: false },
            data: { is_read: true }
        });
        res.json({ success: true, message: 'All notifications marked as read' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update notifications' } });
    }
});
router.patch('/notifications/:id/read', async (req, res) => {
    try {
        const notification = await prisma.notification.update({
            where: { id: req.params.id, recipient_id: req.user.id },
            data: { is_read: true }
        });
        res.json({ success: true, data: notification });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update notification' } });
    }
});
// ─── FAVORITES ───────────────────────────────────────────────────────────────
router.get('/favorites', async (req, res) => {
    try {
        const favorites = await prisma.userFavorite.findMany({
            where: { user_id: req.user.id },
            include: {
                restaurant: {
                    select: {
                        id: true,
                        name: true,
                        logo_url: true,
                        cover_image_url: true,
                        cuisine_tags: true,
                        avg_preparation_time_mins: true,
                        address_line: true,
                        city: true
                    }
                }
            },
            orderBy: { created_at: 'desc' }
        });
        res.json({
            success: true,
            data: favorites.map(f => ({
                ...f.restaurant,
                logo_url: getPublicUrl(f.restaurant.logo_url),
                cover_image_url: getPublicUrl(f.restaurant.cover_image_url),
            })),
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch favorites' } });
    }
});
router.post('/favorites/:restaurantId', async (req, res) => {
    try {
        const fav = await prisma.userFavorite.create({
            data: {
                user_id: req.user.id,
                restaurant_id: req.params.restaurantId
            }
        });
        res.json({ success: true, data: fav });
    }
    catch (error) {
        if (error.code === 'P2002')
            return res.json({ success: true, message: 'Already favorited' });
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to add favorite' } });
    }
});
router.delete('/favorites/:restaurantId', async (req, res) => {
    try {
        await prisma.userFavorite.deleteMany({
            where: {
                user_id: req.user.id,
                restaurant_id: req.params.restaurantId
            }
        });
        res.json({ success: true, message: 'Removed from favorites' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to remove favorite' } });
    }
});
// ─── PROFILE ─────────────────────────────────────────────────────────────────
router.get('/profile', async (req, res) => {
    try {
        const user = await prisma.user.findUnique({
            where: { id: req.user.id },
            select: { id: true, name: true, phone: true, email: true, profile_photo_url: true, dob: true }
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
    const { name, phone, email, dob } = req.body;
    if (!name || !phone) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Name and phone are required' } });
        return;
    }
    try {
        const user = await prisma.user.update({
            where: { id: req.user.id },
            data: { name, phone, email, dob: dob ? new Date(dob) : null },
            select: { id: true, name: true, phone: true, email: true, profile_photo_url: true, dob: true }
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
        // Check old photo and delete if exists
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
// ─── ADDRESS ROUTES ───────────────────────────────────────────────────────────
router.get('/addresses', async (req, res) => {
    try {
        const user_id = req.user.id;
        const addresses = await prisma.address.findMany({
            where: { user_id, is_deleted: false },
            orderBy: [
                { is_default: 'desc' },
                { created_at: 'desc' }
            ]
        });
        res.json({ success: true, data: addresses });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch addresses' } });
    }
});
router.post('/addresses', async (req, res) => {
    const { label, address_line, city, state, pincode, is_default, latitude, longitude } = req.body;
    if (!address_line || !city || !state || !pincode) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Missing required address fields' } });
        return;
    }
    const parsedCoords = parseOptionalCoordinates(latitude, longitude);
    if (!parsedCoords.valid) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: parsedCoords.message } });
        return;
    }
    try {
        const user_id = req.user.id;
        // If setting as default, unset others
        if (is_default) {
            await prisma.address.updateMany({
                where: { user_id },
                data: { is_default: false }
            });
        }
        // If it's the first active address, make it default automatically
        const count = await prisma.address.count({ where: { user_id, is_deleted: false } });
        const shouldBeDefault = is_default || count === 0;
        const address = await prisma.address.create({
            data: {
                user_id,
                label: (label ? label.toLowerCase() : 'home'),
                address_line,
                city,
                state,
                pincode,
                latitude: parsedCoords.latitude ?? 0,
                longitude: parsedCoords.longitude ?? 0,
                is_default: shouldBeDefault
            }
        });
        res.status(201).json({ success: true, data: address });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to create address' } });
    }
});
router.delete('/addresses/:id', async (req, res) => {
    const { id } = req.params;
    const user_id = req.user.id;
    try {
        const address = await prisma.address.findFirst({
            where: { id: id, user_id, is_deleted: false }
        });
        if (!address) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Address not found' } });
            return;
        }
        await prisma.address.update({
            where: { id: id },
            data: { is_deleted: true }
        });
        // If we deleted the default, set another one as default if it exists
        if (address.is_default) {
            const nextAddress = await prisma.address.findFirst({
                where: { user_id, is_deleted: false }
            });
            if (nextAddress) {
                await prisma.address.update({
                    where: { id: nextAddress.id },
                    data: { is_default: true }
                });
            }
        }
        res.json({ success: true, message: 'Address deleted successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to delete address' } });
    }
});
router.patch('/addresses/:id/default', async (req, res) => {
    const { id } = req.params;
    const user_id = req.user.id;
    try {
        const address = await prisma.address.findFirst({
            where: { id: id, user_id, is_deleted: false }
        });
        if (!address) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Address not found' } });
            return;
        }
        await prisma.$transaction([
            prisma.address.updateMany({
                where: { user_id },
                data: { is_default: false }
            }),
            prisma.address.update({
                where: { id: id },
                data: { is_default: true }
            })
        ]);
        res.json({ success: true, message: 'Default address updated successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to set default address' } });
    }
});
// ─── RESTAURANT & MENU ROUTES ───────────────────────────────────────────────
// GET /api/customer/restaurants?filter=for_you|trending|top_rated|fast_delivery|offers|veg&pincode=441802&city=Sakoli
// Returns active restaurants, prioritizing and sorting by nearby Pincode proximity.
router.get('/restaurants', optionalAuthenticate, async (req, res) => {
    const filter = req.query.filter || 'all';
    const queryPincode = req.query.pincode ? String(req.query.pincode).trim() : '';
    const queryCity = req.query.city ? String(req.query.city).trim() : '';
    const queryCoords = parseOptionalCoordinates(req.query.latitude, req.query.longitude);
    const customerId = req.user?.id;
    try {
        let targetPincode = /^\d{6}$/.test(queryPincode) ? queryPincode : '';
        let targetCity = queryCity;
        let targetLat = queryCoords.valid ? queryCoords.latitude : undefined;
        let targetLng = queryCoords.valid ? queryCoords.longitude : undefined;
        // Fallback to customer's default saved address pincode/city/coords when logged in
        if (customerId && (!targetPincode || !targetCity || targetLat === undefined || targetLng === undefined)) {
            const defaultAddr = await prisma.address.findFirst({
                where: { user_id: customerId, is_deleted: false },
                orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
                select: { pincode: true, city: true, latitude: true, longitude: true },
            });
            if (!targetPincode && defaultAddr?.pincode && /^\d{6}$/.test(defaultAddr.pincode.trim())) {
                targetPincode = defaultAddr.pincode.trim();
            }
            if (!targetCity && defaultAddr?.city) {
                targetCity = defaultAddr.city.trim();
            }
            if (targetLat === undefined && defaultAddr?.latitude !== undefined && Number(defaultAddr.latitude) !== 0) {
                targetLat = Number(defaultAddr.latitude);
            }
            if (targetLng === undefined && defaultAddr?.longitude !== undefined && Number(defaultAddr.longitude) !== 0) {
                targetLng = Number(defaultAddr.longitude);
            }
        }
        const baseWhere = {
            status: 'active',
            approval_status: 'approved',
            account_status: 'active',
            visibility_status: 'visible',
        };
        // ── Build filter-specific where + orderBy ─────────────────────────
        let extraWhere = {};
        let orderBy = { created_at: 'desc' };
        if (filter === 'veg') {
            extraWhere = { is_pure_veg: true };
        }
        else if (filter === 'fast_delivery') {
            orderBy = { avg_preparation_time_mins: 'asc' };
        }
        else if (filter === 'offers') {
            const now = new Date();
            // Only show restaurants that have active coupons right now
            extraWhere = {
                coupons: {
                    some: {
                        is_active: true,
                        valid_from: { lte: now },
                        valid_until: { gte: now }
                    }
                }
            };
        }
        const restaurants = await prisma.restaurant.findMany({
            where: { ...baseWhere, ...extraWhere },
            select: {
                id: true,
                name: true,
                type: true,
                address_line: true,
                city: true,
                pincode: true,
                latitude: true,
                longitude: true,
                service_radius_km: true,
                cover_image_url: true,
                logo_url: true,
                is_pure_veg: true,
                cuisine_tags: true,
                avg_preparation_time_mins: true,
                is_open: true,
                created_at: true,
                ratings: { select: { restaurant_rating: true } },
                menu_items: {
                    where: { is_available: true, is_deleted: false },
                    select: { id: true, name: true, price: true, image_url: true, is_veg: true, is_bestseller: true },
                    take: 6,
                    orderBy: [{ is_bestseller: 'desc' }, { created_at: 'asc' }]
                },
                coupons: {
                    where: {
                        is_active: true,
                        valid_from: { lte: new Date() },
                        valid_until: { gte: new Date() }
                    },
                    select: { id: true, code: true, discount_type: true, discount_value: true },
                    take: 1
                },
                orders: filter === 'trending' ? {
                    where: { created_at: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }, status: 'delivered' },
                    select: { id: true }
                } : undefined
            },
            orderBy
        });
        // ── Post-process with Pincode Proximity Scoring ──────────────────
        let result = restaurants.map((r) => {
            let rating = 0;
            let reviews_count = 0;
            if (r.ratings && r.ratings.length > 0) {
                const sum = r.ratings.reduce((acc, curr) => acc + curr.restaurant_rating, 0);
                rating = Number((sum / r.ratings.length).toFixed(1));
                reviews_count = r.ratings.length;
            }
            const recent_orders = r.orders ? r.orders.length : undefined;
            const active_offer = r.coupons && r.coupons.length > 0 ? r.coupons[0] : null;
            const rPin = r.pincode ? String(r.pincode).trim() : '';
            let pincode_tier = 3;
            let pincode_distance = 999999;
            let is_nearby_pincode = false;
            if (targetPincode && /^\d{6}$/.test(rPin)) {
                const diff = Math.abs(parseInt(rPin, 10) - parseInt(targetPincode, 10));
                pincode_distance = diff;
                if (rPin === targetPincode) {
                    pincode_tier = 0;
                    is_nearby_pincode = true;
                }
                else if (rPin.slice(0, 3) === targetPincode.slice(0, 3) || diff <= 25) {
                    pincode_tier = 1;
                    is_nearby_pincode = true;
                }
                else if (targetCity && r.city?.toLowerCase() === targetCity.toLowerCase()) {
                    pincode_tier = 2;
                }
            }
            else if (targetCity && r.city?.toLowerCase() === targetCity.toLowerCase()) {
                pincode_tier = 2;
                pincode_distance = 500;
            }
            const rLat = r.latitude !== null && r.latitude !== undefined ? Number(r.latitude) : null;
            const rLng = r.longitude !== null && r.longitude !== undefined ? Number(r.longitude) : null;
            const distance_km = calculateDistanceKm(targetLat, targetLng, rLat, rLng);
            return {
                id: r.id,
                name: r.name,
                type: r.type,
                address_line: r.address_line,
                city: r.city,
                pincode: rPin,
                latitude: rLat,
                longitude: rLng,
                distance_km,
                service_radius_km: Number(r.service_radius_km || 5),
                pincode_tier,
                pincode_distance,
                is_nearby_pincode,
                is_pure_veg: r.is_pure_veg,
                cuisine_tags: r.cuisine_tags,
                avg_preparation_time_mins: r.avg_preparation_time_mins,
                is_open: r.is_open,
                created_at: r.created_at,
                rating,
                reviews_count,
                recent_orders,
                has_offer: !!active_offer,
                active_offer,
                logo_url: getPublicUrl(r.logo_url),
                cover_image_url: getPublicUrl(r.cover_image_url),
                menu_items: Array.isArray(r.menu_items) ? r.menu_items.map((m) => ({
                    id: m.id,
                    name: m.name,
                    price: Number(m.price),
                    image_url: getPublicUrl(m.image_url),
                    is_veg: m.is_veg,
                    is_bestseller: m.is_bestseller
                })) : [],
            };
        });
        // ── Regional Discovery Filter (keep exact, nearby pincodes & same city, prioritize by pincode tier) ──
        if (targetPincode) {
            result = result.filter((r) => r.pincode_tier <= 2);
        }
        else if (targetCity) {
            const normalizedTargetCity = targetCity.toLowerCase();
            result = result.filter((r) => String(r.city || '').trim().toLowerCase() === normalizedTargetCity);
        }
        // ── Sort filtered restaurants by open status and filter criteria ─────────
        let pastRestaurantIds = new Set();
        if (filter === 'for_you' && customerId) {
            const pastOrders = await prisma.order.findMany({
                where: { customer_id: customerId },
                select: { restaurant_id: true },
                distinct: ['restaurant_id'],
                take: 20
            });
            pastRestaurantIds = new Set(pastOrders.map((o) => o.restaurant_id));
        }
        result = result.sort((a, b) => {
            // 1. Pincode tier & physical Haversine distance take primary priority
            if (targetPincode || targetCity) {
                if (a.pincode_tier !== b.pincode_tier)
                    return a.pincode_tier - b.pincode_tier;
                if (a.distance_km !== null && b.distance_km !== null && a.distance_km !== b.distance_km) {
                    return a.distance_km - b.distance_km;
                }
                if (a.pincode_distance !== b.pincode_distance)
                    return a.pincode_distance - b.pincode_distance;
            }
            else if (a.distance_km !== null && b.distance_km !== null && a.distance_km !== b.distance_km) {
                return a.distance_km - b.distance_km;
            }
            // 2. Open restaurants prioritized over closed ones
            if (a.is_open !== b.is_open)
                return a.is_open ? -1 : 1;
            // 3. Filter-specific tiebreakers
            if (filter === 'trending') {
                return (b.recent_orders || 0) - (a.recent_orders || 0);
            }
            if (filter === 'top_rated') {
                return b.rating - a.rating;
            }
            if (filter === 'for_you') {
                const aWas = pastRestaurantIds.has(a.id) ? 1 : 0;
                const bWas = pastRestaurantIds.has(b.id) ? 1 : 0;
                if (bWas !== aWas)
                    return bWas - aWas;
                return b.rating - a.rating;
            }
            return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        });
        res.json({ success: true, data: result });
    }
    catch (error) {
        console.error('Restaurants fetch error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch restaurants' } });
    }
});
// GET /api/customer/restaurants/:id/menu
// Fetch restaurant details and its active menu items, grouped by category
router.get('/restaurants/:id/menu', optionalAuthenticate, async (req, res) => {
    const id = req.params.id;
    const queryCoords = parseOptionalCoordinates(req.query.latitude, req.query.longitude);
    const customerId = req.user?.id;
    try {
        let targetLat = queryCoords.valid ? queryCoords.latitude : undefined;
        let targetLng = queryCoords.valid ? queryCoords.longitude : undefined;
        if (customerId && (targetLat === undefined || targetLng === undefined)) {
            const defaultAddr = await prisma.address.findFirst({
                where: { user_id: customerId, is_deleted: false },
                orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
                select: { latitude: true, longitude: true },
            });
            if (targetLat === undefined && defaultAddr?.latitude !== undefined && Number(defaultAddr.latitude) !== 0) {
                targetLat = Number(defaultAddr.latitude);
            }
            if (targetLng === undefined && defaultAddr?.longitude !== undefined && Number(defaultAddr.longitude) !== 0) {
                targetLng = Number(defaultAddr.longitude);
            }
        }
        const restaurant = await prisma.restaurant.findUnique({
            where: {
                id,
                status: 'active',
                approval_status: 'approved',
                account_status: 'active',
                visibility_status: 'visible'
            },
            select: {
                id: true,
                name: true,
                type: true,
                address_line: true,
                city: true,
                pincode: true,
                latitude: true,
                longitude: true,
                is_pure_veg: true,
                cuisine_tags: true,
                avg_preparation_time_mins: true,
                cover_image_url: true,
                logo_url: true,
                is_open: true,
                ratings: { select: { restaurant_rating: true } }
            }
        });
        if (!restaurant) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Restaurant not found or inactive' } });
            return;
        }
        const categories = await prisma.menuCategory.findMany({
            where: { restaurant_id: id, is_active: true },
            orderBy: { display_order: 'asc' },
            include: {
                menu_items: {
                    where: { is_available: true, is_deleted: false },
                    orderBy: { name: 'asc' },
                    include: {
                        customizations: {
                            include: {
                                options: {
                                    where: { is_available: true },
                                    orderBy: { additional_price: 'asc' }
                                }
                            }
                        }
                    }
                }
            }
        });
        // Filter out empty categories for the customer view
        const filteredCategories = categories
            .filter((cat) => cat.menu_items && cat.menu_items.length > 0)
            .map((cat) => ({
            ...cat,
            menu_items: cat.menu_items.map((item) => ({
                ...item,
                image_url: getPublicUrl(item.image_url),
                // Separate variants from regular customizations and addons
                variants: item.customizations
                    .filter((c) => c.variant_group)
                    .flatMap((c) => c.options.map((o) => ({
                    id: o.id,
                    group_id: c.id,
                    group_name: c.group_name,
                    label: o.label,
                    additional_price: Number(o.additional_price),
                    is_available: o.is_available
                }))),
                customizations: item.customizations.filter((c) => !c.variant_group && !c.is_addon),
                has_variants: item.customizations.some((c) => c.variant_group),
            }))
        }));
        // Fetch restaurant-level add-ons (is_addon=true items linked to any category's items)
        const addonGroups = await prisma.menuItemCustomization.findMany({
            where: {
                is_addon: true,
                menu_item: { restaurant_id: id, is_deleted: false }
            },
            include: {
                options: { where: { is_available: true }, orderBy: { additional_price: 'asc' } },
                menu_item: { select: { restaurant_id: true } }
            },
            distinct: ['group_name']
        });
        const addons = addonGroups.flatMap((g) => g.options.map((o) => ({
            group_id: g.id,
            group_name: g.group_name,
            option_id: o.id,
            label: o.label,
            price: Number(o.additional_price),
            is_available: o.is_available
        })));
        let rating = 0;
        if (restaurant.ratings && restaurant.ratings.length > 0) {
            const sum = restaurant.ratings.reduce((acc, curr) => acc + curr.restaurant_rating, 0);
            rating = Number((sum / restaurant.ratings.length).toFixed(1));
        }
        const { ratings, ...restRestaurant } = restaurant;
        const rLat = restRestaurant.latitude !== null && restRestaurant.latitude !== undefined ? Number(restRestaurant.latitude) : null;
        const rLng = restRestaurant.longitude !== null && restRestaurant.longitude !== undefined ? Number(restRestaurant.longitude) : null;
        const distance_km = calculateDistanceKm(targetLat, targetLng, rLat, rLng);
        const formattedRestaurant = {
            ...restRestaurant,
            latitude: rLat,
            longitude: rLng,
            distance_km,
            rating,
            reviews_count: restaurant.ratings.length,
            logo_url: getPublicUrl(restaurant.logo_url),
            cover_image_url: getPublicUrl(restaurant.cover_image_url),
        };
        res.json({ success: true, data: { restaurant: formattedRestaurant, menu: filteredCategories, addons } });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch menu' } });
    }
});
// GET /api/customer/offers
// Public/customer endpoint listing active, currently valid platform & restaurant promo coupons
router.get('/offers', optionalAuthenticate, async (_req, res) => {
    try {
        const now = new Date();
        const coupons = await prisma.coupon.findMany({
            where: {
                is_active: true,
                valid_from: { lte: now },
                valid_until: { gte: now },
                OR: [
                    { restaurant_id: null },
                    {
                        restaurant: {
                            status: 'active',
                            approval_status: 'approved',
                            account_status: 'active',
                            visibility_status: 'visible',
                        },
                    },
                ],
            },
            include: {
                restaurant: {
                    select: {
                        id: true,
                        name: true,
                        logo_url: true,
                        city: true,
                        is_open: true,
                    },
                },
            },
            orderBy: [{ funded_by: 'asc' }, { discount_value: 'desc' }],
            take: 50,
        });
        const formatted = coupons.map((c) => ({
            id: c.id,
            code: c.code,
            discount_type: c.discount_type,
            discount_value: Number(c.discount_value),
            max_discount_cap: c.max_discount_cap !== null ? Number(c.max_discount_cap) : null,
            min_order_value: Number(c.min_order_value),
            funded_by: c.funded_by,
            restaurant_id: c.restaurant_id,
            valid_from: c.valid_from,
            valid_until: c.valid_until,
            restaurant: c.restaurant
                ? {
                    ...c.restaurant,
                    logo_url: getPublicUrl(c.restaurant.logo_url),
                }
                : null,
        }));
        res.json({ success: true, data: formatted });
    }
    catch (error) {
        console.error('Offers fetch error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch active offers' } });
    }
});
export default router;
//# sourceMappingURL=customer.routes.js.map