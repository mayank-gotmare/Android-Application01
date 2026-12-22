import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { getPublicUrl } from '../services/storage.service.js';
import { computeGeohash } from '../services/geo.service.js';
import { logger } from '../utils/logger.js';
const INDEX_IDS_KEY = 'search:index:ids';
const DOC_PREFIX = 'search:doc:';
const LIVE_PREFIX = 'rest:live:';
function getElasticsearchBaseUrl() {
    const url = (process.env.ELASTICSEARCH_URL || '').trim().replace(/\/+$/, '');
    return url || null;
}
async function syncDocToElasticsearch(doc) {
    const esUrl = getElasticsearchBaseUrl();
    if (!esUrl)
        return;
    try {
        await fetch(`${esUrl}/restaurants_v1/_doc/${encodeURIComponent(doc.restaurant_id)}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                ...(process.env.ELASTICSEARCH_API_KEY
                    ? { Authorization: `ApiKey ${process.env.ELASTICSEARCH_API_KEY}` }
                    : {}),
            },
            body: JSON.stringify(doc),
            signal: AbortSignal.timeout(4000),
        });
    }
    catch (err) {
        logger.warn('elasticsearch_upsert_failed', {
            restaurantId: doc.restaurant_id,
            message: err?.message,
        });
    }
}
async function removeDocFromElasticsearch(restaurantId) {
    const esUrl = getElasticsearchBaseUrl();
    if (!esUrl)
        return;
    try {
        await fetch(`${esUrl}/restaurants_v1/_doc/${encodeURIComponent(restaurantId)}`, {
            method: 'DELETE',
            headers: process.env.ELASTICSEARCH_API_KEY
                ? { Authorization: `ApiKey ${process.env.ELASTICSEARCH_API_KEY}` }
                : undefined,
            signal: AbortSignal.timeout(4000),
        });
    }
    catch (err) {
        logger.warn('elasticsearch_delete_failed', { restaurantId, message: err?.message });
    }
}
export function buildSearchDocFromRow(r) {
    const lat = Number(r.latitude || 0);
    const lon = Number(r.longitude || 0);
    const ratingsArr = Array.isArray(r.ratings) ? r.ratings : [];
    const ratingCount = ratingsArr.length > 0 ? ratingsArr.length : Number(r.rating_count || 0);
    const avgRating = ratingsArr.length > 0
        ? Number((ratingsArr.reduce((sum, item) => sum + Number(item.restaurant_rating || 0), 0) /
            ratingsArr.length).toFixed(1))
        : Number(r.avg_rating || 0);
    const rawItems = Array.isArray(r.menu_items) ? r.menu_items : [];
    const dishes = rawItems
        .filter((item) => item.is_available !== false && !item.is_deleted)
        .map((item) => ({
        item_id: String(item.id),
        name: String(item.name || ''),
        description: item.description ? String(item.description) : null,
        price: Number(item.price || 0),
        is_veg: Boolean(item.is_veg),
        is_bestseller: Boolean(item.is_bestseller),
        image_url: getPublicUrl(item.image_url),
    }));
    return {
        restaurant_id: String(r.id),
        name: String(r.name || ''),
        city: String(r.city || ''),
        pincode: String(r.pincode || ''),
        area: r.area ? String(r.area) : null,
        geohash: String(r.geohash || computeGeohash(lat, lon, 6)),
        zone_id: r.zone_id ? String(r.zone_id) : null,
        location: { lat, lon },
        is_pure_veg: Boolean(r.is_pure_veg),
        cuisines: Array.isArray(r.cuisine_tags) ? r.cuisine_tags.map(String) : [],
        avg_rating: avgRating,
        rating_count: ratingCount,
        avg_prep_time_mins: Number(r.avg_preparation_time_mins || 30),
        is_open: Boolean(r.is_open),
        busy_mode: false,
        status: String(r.status || 'pending'),
        approval_status: String(r.approval_status || 'pending'),
        account_status: String(r.account_status || 'inactive'),
        visibility_status: String(r.visibility_status || 'hidden'),
        logo_url: getPublicUrl(r.logo_url),
        cover_image_url: getPublicUrl(r.cover_image_url),
        dishes,
        updated_at: new Date().toISOString(),
    };
}
async function saveIndexedDoc(doc) {
    const isEligible = doc.status === 'active' &&
        doc.approval_status === 'approved' &&
        doc.account_status === 'active' &&
        doc.visibility_status === 'visible';
    const rawIds = await redisClient.get(INDEX_IDS_KEY);
    const idSet = new Set(rawIds ? JSON.parse(rawIds) : []);
    if (!isEligible) {
        idSet.delete(doc.restaurant_id);
        await redisClient.del(`${DOC_PREFIX}${doc.restaurant_id}`);
        await redisClient.setex(INDEX_IDS_KEY, 3600, JSON.stringify(Array.from(idSet)));
        await removeDocFromElasticsearch(doc.restaurant_id);
        return;
    }
    idSet.add(doc.restaurant_id);
    await redisClient.setex(`${DOC_PREFIX}${doc.restaurant_id}`, 3600, JSON.stringify(doc));
    await redisClient.setex(INDEX_IDS_KEY, 3600, JSON.stringify(Array.from(idSet)));
    await syncDocToElasticsearch(doc);
}
/**
 * Updates only fast-changing live flags (`is_open`, `busy_mode`, `prep_time_override`)
 * in Redis so search and feeds reflect changes in <1s without full re-indexing.
 */
export async function updateLiveRestaurantFlags(restaurantId, flags) {
    if (!restaurantId)
        return;
    const existingRaw = await redisClient.get(`${LIVE_PREFIX}${restaurantId}`);
    let current = {};
    if (existingRaw) {
        try {
            current = JSON.parse(existingRaw);
        }
        catch {
            current = {};
        }
    }
    const merged = { ...current, ...flags, updated_at: new Date().toISOString() };
    await redisClient.setex(`${LIVE_PREFIX}${restaurantId}`, 3600, JSON.stringify(merged));
}
export async function getLiveRestaurantFlags(restaurantId) {
    const raw = await redisClient.get(`${LIVE_PREFIX}${restaurantId}`);
    if (!raw)
        return null;
    try {
        return JSON.parse(raw);
    }
    catch {
        return null;
    }
}
export async function indexRestaurantById(restaurantId) {
    if (!restaurantId || typeof prisma.restaurant?.findUnique !== 'function')
        return null;
    const row = await prisma.restaurant.findUnique({
        where: { id: restaurantId },
        include: {
            menu_items: {
                where: { is_available: true, is_deleted: false },
                orderBy: [{ is_bestseller: 'desc' }, { created_at: 'asc' }],
            },
            ratings: { select: { restaurant_rating: true } },
        },
    });
    if (!row)
        return null;
    const doc = buildSearchDocFromRow(row);
    await saveIndexedDoc(doc);
    return doc;
}
export async function rebuildSearchIndex() {
    if (typeof prisma.restaurant?.findMany !== 'function')
        return [];
    const rows = await prisma.restaurant.findMany({
        where: {
            status: 'active',
            approval_status: 'approved',
            account_status: 'active',
            visibility_status: 'visible',
        },
        include: {
            menu_items: {
                where: { is_available: true, is_deleted: false },
                orderBy: [{ is_bestseller: 'desc' }, { created_at: 'asc' }],
            },
            ratings: { select: { restaurant_rating: true } },
        },
    });
    if (!Array.isArray(rows))
        return [];
    const docs = rows.map(buildSearchDocFromRow);
    const ids = [];
    for (const doc of docs) {
        ids.push(doc.restaurant_id);
        await redisClient.setex(`${DOC_PREFIX}${doc.restaurant_id}`, 3600, JSON.stringify(doc));
        await syncDocToElasticsearch(doc);
    }
    await redisClient.setex(INDEX_IDS_KEY, 3600, JSON.stringify(ids));
    return docs;
}
export async function loadIndexedRestaurants() {
    const rawIds = await redisClient.get(INDEX_IDS_KEY);
    if (rawIds) {
        try {
            const ids = JSON.parse(rawIds);
            if (Array.isArray(ids) && ids.length > 0) {
                const docs = [];
                for (const id of ids) {
                    const rawDoc = await redisClient.get(`${DOC_PREFIX}${id}`);
                    if (rawDoc) {
                        docs.push(JSON.parse(rawDoc));
                    }
                }
                if (docs.length > 0)
                    return docs;
            }
        }
        catch {
            // fall through to rebuild
        }
    }
    return rebuildSearchIndex();
}
//# sourceMappingURL=searchIndexer.js.map