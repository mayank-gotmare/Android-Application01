import crypto from 'node:crypto';
import { redisClient } from '../utils/redis.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
import { computeGeohash } from '../services/geo.service.js';
import { getLiveRestaurantFlags, loadIndexedRestaurants, } from '../jobs/searchIndexer.js';
const SYNONYMS = {
    biryani: ['biriyani', 'briyani', 'pulao'],
    biriyani: ['biryani', 'briyani'],
    pizza: ['pizzeria', 'pizzas'],
    burger: ['burgers'],
    burgers: ['burger'],
    momo: ['momos', 'dumpling'],
    momos: ['momo', 'dumplings'],
    chinese: ['noodles', 'manchurian', 'fried rice'],
    thali: ['meal', 'meals', 'combo'],
    chai: ['tea'],
};
function levenshtein(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0)
        return n;
    if (n === 0)
        return m;
    const dp = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i += 1) {
        let prev = dp[0];
        dp[0] = i;
        for (let j = 1; j <= n; j += 1) {
            const temp = dp[j];
            if (a[i - 1] === b[j - 1]) {
                dp[j] = prev;
            }
            else {
                dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
            }
            prev = temp;
        }
    }
    return dp[n];
}
function expandQueryTokens(rawQuery) {
    const tokens = rawQuery
        .toLowerCase()
        .trim()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-z0-9]/g, ''))
        .filter(Boolean);
    const expanded = new Set(tokens);
    for (const token of tokens) {
        const syns = SYNONYMS[token];
        if (syns) {
            for (const s of syns)
                expanded.add(s);
        }
    }
    return Array.from(expanded);
}
function scoreTextMatch(haystack, tokens) {
    if (tokens.length === 0)
        return 0;
    const normalized = haystack.toLowerCase();
    const words = normalized.split(/\s+/).filter(Boolean);
    let score = 0;
    for (const token of tokens) {
        if (normalized === token) {
            score += 100;
        }
        else if (normalized.startsWith(token)) {
            score += 60;
        }
        else if (normalized.includes(token)) {
            score += 35;
        }
        else if (token.length >= 4) {
            // Typo tolerance: allow edit distance <= 1 (<=2 for longer terms)
            const maxDist = token.length >= 7 ? 2 : 1;
            for (const w of words) {
                if (Math.abs(w.length - token.length) <= maxDist && levenshtein(w, token) <= maxDist) {
                    score += 20;
                    break;
                }
            }
        }
    }
    return score;
}
function encodeCursor(offset) {
    return Buffer.from(JSON.stringify({ offset }), 'utf8').toString('base64url');
}
function decodeCursor(cursor) {
    if (!cursor)
        return 0;
    try {
        const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
        const offset = Number(parsed?.offset);
        return Number.isInteger(offset) && offset >= 0 ? offset : 0;
    }
    catch {
        return 0;
    }
}
async function applyLiveOverlays(docs) {
    return Promise.all(docs.map(async (doc) => {
        const live = await getLiveRestaurantFlags(doc.restaurant_id);
        if (!live)
            return doc;
        return {
            ...doc,
            is_open: typeof live.is_open === 'boolean' ? live.is_open : doc.is_open,
            busy_mode: typeof live.busy_mode === 'boolean' ? live.busy_mode : doc.busy_mode,
            avg_prep_time_mins: typeof live.prep_time_override === 'number' && live.prep_time_override > 0
                ? live.prep_time_override
                : doc.avg_prep_time_mins,
        };
    }));
}
function buildFilterHash(params) {
    return crypto.createHash('sha1').update(JSON.stringify(params)).digest('hex').slice(0, 12);
}
function formatSearchRestaurant(doc, distanceKm, relevanceScore) {
    return {
        id: doc.restaurant_id,
        name: doc.name,
        city: doc.city,
        pincode: doc.pincode,
        area: doc.area,
        geohash: doc.geohash,
        zone_id: doc.zone_id,
        latitude: doc.location.lat,
        longitude: doc.location.lon,
        is_pure_veg: doc.is_pure_veg,
        cuisine_tags: doc.cuisines,
        rating: doc.avg_rating,
        reviews_count: doc.rating_count,
        avg_preparation_time_mins: doc.avg_prep_time_mins,
        is_open: doc.is_open,
        busy_mode: doc.busy_mode,
        logo_url: doc.logo_url,
        cover_image_url: doc.cover_image_url,
        distance_km: distanceKm,
        relevance_score: relevanceScore,
        menu_items: doc.dishes.slice(0, 6).map((d) => ({
            id: d.item_id,
            name: d.name,
            price: d.price,
            image_url: d.image_url,
            is_veg: d.is_veg,
            is_bestseller: d.is_bestseller,
        })),
    };
}
/**
 * GET /api/search
 * CQRS-backed restaurant & dish search with fuzzy typo tolerance, geo filtering,
 * live open/busy overlays, Redis query cache, and cursor pagination.
 */
export const searchDiscovery = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim();
        const pincode = String(req.query.pincode || '').trim();
        const city = String(req.query.city || '').trim();
        const cuisine = String(req.query.cuisine || '').trim().toLowerCase();
        const vegOnly = req.query.veg === 'true' || req.query.veg === '1';
        const openOnly = req.query.open === 'true' || req.query.open === '1';
        const minRating = Number(req.query.min_rating || 0);
        const maxTime = Number(req.query.max_time || 0);
        const sort = String(req.query.sort || 'relevance').toLowerCase();
        const lat = req.query.lat !== undefined ? Number(req.query.lat) : req.query.latitude !== undefined ? Number(req.query.latitude) : null;
        const lng = req.query.lng !== undefined ? Number(req.query.lng) : req.query.longitude !== undefined ? Number(req.query.longitude) : null;
        const hasCoords = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
        const offset = decodeCursor(req.query.cursor ? String(req.query.cursor) : undefined);
        const geohash = hasCoords ? computeGeohash(lat, lng, 6) : pincode || city.toLowerCase() || 'global';
        const cacheKey = `search:${geohash}:${buildFilterHash({ q, pincode, city, cuisine, vegOnly, openOnly, minRating, maxTime, sort, offset, limit })}`;
        const cachedRaw = await redisClient.get(cacheKey);
        if (cachedRaw) {
            try {
                const cachedPayload = JSON.parse(cachedRaw);
                res.json({ success: true, data: cachedPayload, cache_hit: true });
                return;
            }
            catch {
                // ignore corrupt cache
            }
        }
        const baseDocs = await loadIndexedRestaurants();
        const docs = await applyLiveOverlays(baseDocs);
        const tokens = expandQueryTokens(q);
        const matchedRestaurants = [];
        const matchedDishes = [];
        for (const doc of docs) {
            if (vegOnly && !doc.is_pure_veg)
                continue;
            if (openOnly && !doc.is_open)
                continue;
            if (Number.isFinite(minRating) && minRating > 0 && doc.avg_rating < minRating)
                continue;
            if (Number.isFinite(maxTime) && maxTime > 0 && doc.avg_prep_time_mins > maxTime)
                continue;
            if (cuisine && !doc.cuisines.some((c) => c.toLowerCase().includes(cuisine)))
                continue;
            if (pincode && /^\d{6}$/.test(pincode) && doc.pincode) {
                const samePrefix = doc.pincode === pincode || doc.pincode.slice(0, 3) === pincode.slice(0, 3);
                if (!samePrefix && (!city || doc.city.toLowerCase() !== city.toLowerCase())) {
                    continue;
                }
            }
            else if (city && doc.city.toLowerCase() !== city.toLowerCase()) {
                continue;
            }
            const distanceKm = hasCoords
                ? calculateDistanceKm(lat, lng, doc.location.lat, doc.location.lon)
                : null;
            let restaurantScore = 0;
            const dishHits = [];
            if (tokens.length > 0) {
                restaurantScore += scoreTextMatch(doc.name, tokens) * 1.5;
                restaurantScore += scoreTextMatch(doc.cuisines.join(' '), tokens);
                for (const dish of doc.dishes) {
                    const dScore = scoreTextMatch(`${dish.name} ${dish.description || ''}`, tokens);
                    if (dScore > 0) {
                        dishHits.push({ dish, score: dScore });
                    }
                }
                if (restaurantScore === 0 && dishHits.length === 0) {
                    continue;
                }
                restaurantScore += Math.min(80, dishHits.length * 15);
            }
            else {
                restaurantScore = 10;
            }
            if (doc.is_open)
                restaurantScore += 25;
            restaurantScore += doc.avg_rating * 5;
            if (distanceKm !== null) {
                restaurantScore -= Math.min(20, distanceKm * 1.5);
            }
            matchedRestaurants.push({
                item: formatSearchRestaurant(doc, distanceKm, Number(restaurantScore.toFixed(1))),
                score: restaurantScore,
                distanceKm,
            });
            for (const hit of dishHits) {
                matchedDishes.push({
                    id: hit.dish.item_id,
                    name: hit.dish.name,
                    description: hit.dish.description,
                    price: hit.dish.price,
                    is_veg: hit.dish.is_veg,
                    image_url: hit.dish.image_url,
                    restaurant: {
                        id: doc.restaurant_id,
                        name: doc.name,
                        logo_url: doc.logo_url,
                        city: doc.city,
                        is_open: doc.is_open,
                    },
                    _score: hit.score + (doc.is_open ? 20 : 0),
                });
            }
        }
        matchedRestaurants.sort((a, b) => {
            if (sort === 'distance') {
                const da = a.distanceKm ?? 9999;
                const db = b.distanceKm ?? 9999;
                return da - db;
            }
            if (sort === 'rating') {
                return (b.item.rating || 0) - (a.item.rating || 0);
            }
            if (sort === 'delivery_time') {
                return (a.item.avg_preparation_time_mins || 30) - (b.item.avg_preparation_time_mins || 30);
            }
            return b.score - a.score;
        });
        matchedDishes.sort((a, b) => b._score - a._score);
        const pagedRestaurants = matchedRestaurants.slice(offset, offset + limit).map((x) => x.item);
        const hasMore = offset + limit < matchedRestaurants.length;
        const payload = {
            restaurants: pagedRestaurants,
            menuItems: matchedDishes.slice(0, 24).map(({ _score, ...rest }) => rest),
            total: matchedRestaurants.length,
            next_cursor: hasMore ? encodeCursor(offset + limit) : null,
            has_more: hasMore,
            geohash,
        };
        await redisClient.setex(cacheKey, 45, JSON.stringify(payload));
        res.json({ success: true, data: payload, cache_hit: false });
    }
    catch (error) {
        console.error('Search discovery error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to execute search' } });
    }
};
/**
 * GET /api/search/autocomplete
 * Fast prefix suggestions cached by city & query prefix.
 */
export const searchAutocomplete = async (req, res) => {
    try {
        const q = String(req.query.q || '').trim().toLowerCase();
        const city = String(req.query.city || '').trim().toLowerCase();
        if (!q) {
            res.json({ success: true, data: [] });
            return;
        }
        const cacheKey = `search:ac:${city || 'all'}:${q.slice(0, 24)}`;
        const cached = await redisClient.get(cacheKey);
        if (cached) {
            res.json({ success: true, data: JSON.parse(cached), cache_hit: true });
            return;
        }
        const docs = await loadIndexedRestaurants();
        const suggestions = [];
        const seen = new Set();
        for (const doc of docs) {
            if (city && doc.city.toLowerCase() !== city)
                continue;
            if (doc.name.toLowerCase().includes(q) && !seen.has(`r:${doc.restaurant_id}`)) {
                seen.add(`r:${doc.restaurant_id}`);
                suggestions.push({ type: 'restaurant', label: doc.name, restaurant_id: doc.restaurant_id });
            }
            for (const c of doc.cuisines) {
                if (c.toLowerCase().includes(q) && !seen.has(`c:${c.toLowerCase()}`)) {
                    seen.add(`c:${c.toLowerCase()}`);
                    suggestions.push({ type: 'cuisine', label: c });
                }
            }
            for (const d of doc.dishes) {
                if (d.name.toLowerCase().includes(q) && !seen.has(`d:${d.name.toLowerCase()}`)) {
                    seen.add(`d:${d.name.toLowerCase()}`);
                    suggestions.push({ type: 'dish', label: d.name, restaurant_id: doc.restaurant_id });
                }
            }
            if (suggestions.length >= 12)
                break;
        }
        const trimmed = suggestions.slice(0, 10);
        await redisClient.setex(cacheKey, 120, JSON.stringify(trimmed));
        res.json({ success: true, data: trimmed, cache_hit: false });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Autocomplete failed' } });
    }
};
/**
 * GET /api/customer/feed
 * Geohash-cached Home Feed returning curated discovery collections + nearby restaurants.
 */
export const getHomeFeed = async (req, res) => {
    try {
        const pincode = String(req.query.pincode || '').trim();
        const city = String(req.query.city || '').trim();
        const lat = req.query.lat !== undefined ? Number(req.query.lat) : req.query.latitude !== undefined ? Number(req.query.latitude) : null;
        const lng = req.query.lng !== undefined ? Number(req.query.lng) : req.query.longitude !== undefined ? Number(req.query.longitude) : null;
        const hasCoords = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
        const geohash = hasCoords ? computeGeohash(lat, lng, 6) : pincode || city.toLowerCase() || 'default';
        const hourBucket = new Date().toISOString().slice(0, 13); // YYYY-MM-DDTHH
        const feedCacheKey = `feed:${geohash}:${hourBucket}`;
        const cachedFeed = await redisClient.get(feedCacheKey);
        if (cachedFeed) {
            try {
                res.json({ success: true, data: JSON.parse(cachedFeed), cache_hit: true });
                return;
            }
            catch {
                // ignore corrupt cache
            }
        }
        const baseDocs = await loadIndexedRestaurants();
        const docs = await applyLiveOverlays(baseDocs);
        const eligible = docs
            .filter((doc) => {
            if (pincode && /^\d{6}$/.test(pincode) && doc.pincode) {
                const samePrefix = doc.pincode === pincode || doc.pincode.slice(0, 3) === pincode.slice(0, 3);
                if (!samePrefix && (!city || doc.city.toLowerCase() !== city.toLowerCase()))
                    return false;
            }
            else if (city && doc.city.toLowerCase() !== city.toLowerCase()) {
                return false;
            }
            return true;
        })
            .map((doc) => {
            const dist = hasCoords ? calculateDistanceKm(lat, lng, doc.location.lat, doc.location.lon) : null;
            return formatSearchRestaurant(doc, dist, (doc.is_open ? 100 : 0) + doc.avg_rating * 10);
        });
        eligible.sort((a, b) => {
            if (a.is_open !== b.is_open)
                return a.is_open ? -1 : 1;
            const da = a.distance_km ?? 9999;
            const db = b.distance_km ?? 9999;
            if (da !== db)
                return da - db;
            return (b.rating || 0) - (a.rating || 0);
        });
        const topRated = [...eligible].sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 8);
        const fastDelivery = [...eligible]
            .filter((r) => (r.avg_preparation_time_mins || 30) <= 30)
            .sort((a, b) => (a.avg_preparation_time_mins || 30) - (b.avg_preparation_time_mins || 30))
            .slice(0, 8);
        const pureVeg = eligible.filter((r) => r.is_pure_veg).slice(0, 8);
        const under200 = eligible
            .filter((r) => (r.menu_items || []).some((m) => Number(m.price) > 0 && Number(m.price) <= 200))
            .slice(0, 8);
        const data = {
            geohash,
            collections: {
                top_rated: topRated,
                fast_delivery: fastDelivery,
                pure_veg: pureVeg,
                under_200: under200,
            },
            restaurants: eligible,
        };
        await redisClient.setex(feedCacheKey, 180, JSON.stringify(data));
        res.json({ success: true, data, cache_hit: false });
    }
    catch (error) {
        console.error('Home feed error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load home feed' } });
    }
};
//# sourceMappingURL=search.controller.js.map