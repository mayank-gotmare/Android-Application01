import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
import { getPublicUrl } from '../services/storage.service.js';
const router = Router();
router.use(authenticate);
// POST /api/ai/recommend
router.post('/recommend', async (req, res) => {
    const { prompt, pincode, city } = req.body;
    if (!prompt) {
        return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'Prompt is required' } });
    }
    try {
        const customerId = req.user?.id;
        let targetPincode = pincode && /^\d{6}$/.test(String(pincode).trim()) ? String(pincode).trim() : '';
        let targetCity = city ? String(city).trim() : '';
        if (customerId && (!targetPincode || !targetCity)) {
            const defaultAddr = await prisma.address.findFirst({
                where: { user_id: customerId, is_deleted: false },
                orderBy: [{ is_default: 'desc' }, { created_at: 'desc' }],
                select: { pincode: true, city: true },
            });
            if (!targetPincode && defaultAddr?.pincode && /^\d{6}$/.test(defaultAddr.pincode.trim())) {
                targetPincode = defaultAddr.pincode.trim();
            }
            if (!targetCity && defaultAddr?.city) {
                targetCity = defaultAddr.city.trim();
            }
        }
        // Keep intent extraction deterministic and local; recommendations still come from live DB data.
        let maxPrice = 9999;
        let isVeg = null;
        let keywords = [];
        const lowerPrompt = prompt.toLowerCase();
        // Extract price (e.g. "under 200", "< 300", "budget 500")
        const priceMatch = lowerPrompt.match(/(?:under|below|<|budget)\s*₹?\s*(\d+)/);
        if (priceMatch && priceMatch[1]) {
            maxPrice = parseInt(priceMatch[1], 10);
        }
        // Extract dietary
        if (/(?:veg|vegetarian|शाकाहारी|शाकाहार)/i.test(lowerPrompt) && !/(?:non-veg|chicken|meat|मांस|चिकन)/i.test(lowerPrompt)) {
            isVeg = true;
        }
        else if (/(?:non-veg|chicken|meat|biryani|मांस|चिकन|बिरयानी)/i.test(lowerPrompt)) {
            isVeg = false;
        }
        // Extract keywords (strip non-alpha and drop empty strings so empty tokens don't match every row)
        const commonWords = ['i', 'want', 'something', 'to', 'eat', 'under', 'below', 'rupees', 'rs', 'veg', 'vegetarian', 'non-veg', 'a', 'an', 'the', 'some', 'food', 'show', 'best', 'please'];
        keywords = lowerPrompt.split(/\s+/)
            .filter((w) => !commonWords.includes(w) && isNaN(Number(w)))
            .map((w) => w.replace(/[^a-z]/g, ''))
            .filter(Boolean);
        // 2. Query DB based on extracted intent + regional pincode/city discovery
        const restaurantFilter = {
            status: 'active',
            approval_status: 'approved',
            account_status: 'active',
            visibility_status: 'visible',
            operating_status: 'open',
            is_open: true,
        };
        if (targetPincode) {
            restaurantFilter.OR = [
                { pincode: targetPincode },
                { pincode: { startsWith: targetPincode.slice(0, 3) } },
                ...(targetCity ? [{ city: { equals: targetCity, mode: 'insensitive' } }] : []),
            ];
        }
        else if (targetCity) {
            restaurantFilter.city = { equals: targetCity, mode: 'insensitive' };
        }
        const whereClause = {
            is_available: true,
            is_deleted: false,
            price: { lte: maxPrice },
            restaurant: restaurantFilter,
        };
        if (isVeg !== null) {
            whereClause.is_veg = isVeg;
        }
        if (keywords.length > 0) {
            whereClause.OR = [
                ...keywords.map((k) => ({ name: { contains: k, mode: 'insensitive' } })),
                ...keywords.map((k) => ({ description: { contains: k, mode: 'insensitive' } }))
            ];
        }
        const recommendations = await prisma.menuItem.findMany({
            where: whereClause,
            take: 8,
            include: {
                restaurant: {
                    select: {
                        id: true,
                        name: true,
                        city: true,
                        pincode: true,
                        is_open: true,
                        logo_url: true,
                        cover_image_url: true,
                        avg_preparation_time_mins: true,
                        ratings: { select: { restaurant_rating: true } }
                    }
                }
            }
        });
        // 3. Format AI Response
        const areaLabel = targetPincode ? `pincode ${targetPincode}` : targetCity || 'your area';
        let aiMessage = `I found some great options for you in ${areaLabel}!`;
        if (recommendations.length === 0) {
            aiMessage = `I couldn't find any matching dishes in ${areaLabel}. Try adjusting your budget or keywords!`;
        }
        else if (priceMatch) {
            aiMessage = `Here are some ${isVeg ? 'vegetarian ' : ''}options under ₹${maxPrice} in ${areaLabel}:`;
        }
        const results = recommendations
            .filter(item => item.restaurant.is_open)
            .map(item => {
            const ratings = item.restaurant.ratings || [];
            const rating = ratings.length
                ? Number((ratings.reduce((sum, entry) => sum + entry.restaurant_rating, 0) / ratings.length).toFixed(1))
                : null;
            const { ratings: _ratings, ...restaurant } = item.restaurant;
            return {
                id: item.id,
                name: item.name,
                description: item.description,
                price: Number(item.price),
                image_url: getPublicUrl(item.image_url),
                is_veg: item.is_veg,
                is_available: item.is_available,
                restaurant: {
                    ...restaurant,
                    logo_url: getPublicUrl(restaurant.logo_url),
                    cover_image_url: getPublicUrl(restaurant.cover_image_url),
                    rating,
                }
            };
        });
        res.json({
            success: true,
            data: {
                message: aiMessage,
                parsedIntent: { maxPrice, isVeg, keywords },
                results
            }
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'AI Assistant failed' } });
    }
});
export default router;
//# sourceMappingURL=ai.routes.js.map