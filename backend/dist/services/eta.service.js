import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
const FEATURE_TTL_SECONDS = 3600; // 1 hour
const DEFAULT_AVG_SPEED_KMPH = 22;
export async function updateRestaurantFeatures(restaurantId, patch) {
    const key = `features:rest:${restaurantId}`;
    const existingRaw = await redisClient.get(key);
    const existing = existingRaw
        ? JSON.parse(existingRaw)
        : { rolling_prep_p50: 20, active_order_count: 0, acceptance_rate: 0.95 };
    const merged = { ...existing, ...patch };
    await redisClient.setex(key, FEATURE_TTL_SECONDS, JSON.stringify(merged));
    return merged;
}
export async function getRestaurantFeatures(restaurantId) {
    const raw = await redisClient.get(`features:rest:${restaurantId}`);
    if (raw) {
        try {
            return JSON.parse(raw);
        }
        catch {
            // fall through
        }
    }
    return { rolling_prep_p50: 20, active_order_count: 0, acceptance_rate: 0.95 };
}
export async function updateZoneFeatures(zoneId, patch) {
    const key = `features:zone:${zoneId}`;
    const existingRaw = await redisClient.get(key);
    const existing = existingRaw
        ? JSON.parse(existingRaw)
        : { avg_speed_kmph: DEFAULT_AVG_SPEED_KMPH, traffic_factor: 1.0, weather_code: 'clear' };
    const merged = { ...existing, ...patch };
    await redisClient.setex(key, FEATURE_TTL_SECONDS, JSON.stringify(merged));
    return merged;
}
export async function getZoneFeatures(zoneId) {
    if (!zoneId)
        return { avg_speed_kmph: DEFAULT_AVG_SPEED_KMPH, traffic_factor: 1.0, weather_code: 'clear' };
    const raw = await redisClient.get(`features:zone:${zoneId}`);
    if (raw) {
        try {
            return JSON.parse(raw);
        }
        catch {
            // fall through
        }
    }
    return { avg_speed_kmph: DEFAULT_AVG_SPEED_KMPH, traffic_factor: 1.0, weather_code: 'clear' };
}
export function computeTravelEtaMinutes(distanceKm, avgSpeedKmph = DEFAULT_AVG_SPEED_KMPH, trafficFactor = 1.0) {
    if (distanceKm === null || !Number.isFinite(distanceKm) || distanceKm <= 0)
        return 5;
    const effectiveSpeed = Math.max(8, avgSpeedKmph / Math.max(0.5, trafficFactor));
    return Math.max(2, Math.round((distanceKm / effectiveSpeed) * 60));
}
/**
 * Predicts decomposed ETAs (`confirm + prep + travel + last_mile`) for a batch of restaurants
 * using the Redis Online Feature Store (`features:rest:*`, `features:zone:*`).
 */
export async function predictBatchEta(restaurants, userLat, userLng) {
    const results = new Map();
    await Promise.all(restaurants.map(async (rest) => {
        const [restFeat, zoneFeat] = await Promise.all([
            getRestaurantFeatures(rest.id),
            getZoneFeatures(rest.zone_id),
        ]);
        const prepMins = Number(rest.avg_preparation_time_mins || restFeat.rolling_prep_p50 || 20);
        const queuePenalty = Math.min(15, Math.floor((restFeat.active_order_count || 0) / 3) * 2);
        const distKm = calculateDistanceKm(userLat, userLng, rest.latitude ?? null, rest.longitude ?? null);
        const travelMins = computeTravelEtaMinutes(distKm, zoneFeat.avg_speed_kmph, zoneFeat.traffic_factor);
        const lastMileMins = 3;
        const totalMins = Math.max(10, Math.round(2 + prepMins + queuePenalty + travelMins + lastMileMins));
        results.set(rest.id, {
            restaurant_id: rest.id,
            eta_mins: totalMins,
            eta_range: `${Math.max(5, totalMins - 5)}-${totalMins + 5} min`,
            distance_km: distKm,
        });
    }));
    return results;
}
/**
 * Predicts decomposed ETA for a single order (checkout promised ETA or live tracking ETA),
 * incorporating live rider coordinates from Redis when available.
 */
export async function predictOrderEta(orderId) {
    const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: {
            restaurant: { select: { id: true, latitude: true, longitude: true, avg_preparation_time_mins: true, zone_id: true } },
            delivery_address: { select: { latitude: true, longitude: true } },
        },
    });
    if (!order)
        return null;
    const [restFeat, zoneFeat] = await Promise.all([
        getRestaurantFeatures(order.restaurant_id),
        getZoneFeatures(order.restaurant?.zone_id),
    ]);
    const restLat = Number(order.restaurant?.latitude);
    const restLng = Number(order.restaurant?.longitude);
    const custLat = Number(order.delivery_address?.latitude);
    const custLng = Number(order.delivery_address?.longitude);
    let riderLat = null;
    let riderLng = null;
    if (order.delivery_partner_id) {
        const locRaw = await redisClient.get(`rider:loc:${order.delivery_partner_id}`);
        if (locRaw) {
            try {
                const parsed = JSON.parse(locRaw);
                riderLat = Number(parsed.lat);
                riderLng = Number(parsed.lng);
            }
            catch {
                // ignore
            }
        }
    }
    let prepRemaining = 0;
    if (['pending', 'restaurant_confirmed', 'preparing'].includes(order.status)) {
        const basePrep = Number(order.restaurant?.avg_preparation_time_mins || restFeat.rolling_prep_p50 || 20);
        const elapsedMins = Math.max(0, (Date.now() - new Date(order.created_at).getTime()) / 60_000);
        prepRemaining = Math.max(2, Math.round(basePrep - elapsedMins));
    }
    let riderToRestMins = 0;
    let restToCustMins = 0;
    if (['picked_up', 'out_for_delivery'].includes(order.status) && riderLat !== null && riderLng !== null) {
        const distRiderToCust = calculateDistanceKm(riderLat, riderLng, custLat, custLng);
        restToCustMins = computeTravelEtaMinutes(distRiderToCust, zoneFeat.avg_speed_kmph, zoneFeat.traffic_factor);
    }
    else {
        const distRestToCust = calculateDistanceKm(restLat, restLng, custLat, custLng);
        restToCustMins = computeTravelEtaMinutes(distRestToCust, zoneFeat.avg_speed_kmph, zoneFeat.traffic_factor);
        if (riderLat !== null && riderLng !== null) {
            const distRiderToRest = calculateDistanceKm(riderLat, riderLng, restLat, restLng);
            riderToRestMins = computeTravelEtaMinutes(distRiderToRest, zoneFeat.avg_speed_kmph, zoneFeat.traffic_factor);
        }
    }
    const lastMileMins = order.status === 'delivered' ? 0 : 2;
    const liveEtaMins = order.status === 'delivered'
        ? 0
        : Math.max(2, Math.max(prepRemaining, riderToRestMins) + restToCustMins + lastMileMins);
    return {
        order_id: order.id,
        live_eta_mins: liveEtaMins,
        components: {
            prep_remaining_mins: prepRemaining,
            rider_to_rest_mins: riderToRestMins,
            rest_to_cust_mins: restToCustMins,
            last_mile_mins: lastMileMins,
        },
    };
}
//# sourceMappingURL=eta.service.js.map