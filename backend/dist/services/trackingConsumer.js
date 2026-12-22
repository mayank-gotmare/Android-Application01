import { redisClient } from '../utils/redis.js';
import { getIO } from '../socket.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
import { computeTravelEtaMinutes } from './eta.service.js';
const RIDER_LOC_TTL_SECONDS = 120;
const ACTIVE_ORDER_TTL_SECONDS = 7200;
const MAX_ACCURACY_METERS = 100;
const MAX_SPEED_KMPH = 120;
export async function setRiderActiveOrder(riderId, context) {
    await redisClient.setex(`rider:active_order:${riderId}`, ACTIVE_ORDER_TTL_SECONDS, JSON.stringify(context));
    await redisClient.setex(`order:rider:${context.order_id}`, ACTIVE_ORDER_TTL_SECONDS, riderId);
}
export async function clearRiderActiveOrder(riderId, orderId) {
    await redisClient.del(`rider:active_order:${riderId}`);
    if (orderId) {
        await redisClient.del(`order:rider:${orderId}`);
    }
}
export async function getOrderLiveLocation(orderId) {
    const riderId = await redisClient.get(`order:rider:${orderId}`);
    if (!riderId)
        return null;
    const raw = await redisClient.get(`rider:loc:${riderId}`);
    if (!raw)
        return null;
    try {
        const loc = JSON.parse(raw);
        let liveEtaMins;
        const activeRaw = await redisClient.get(`rider:active_order:${riderId}`);
        if (activeRaw) {
            const active = JSON.parse(activeRaw);
            if (active.drop_lat !== undefined && active.drop_lng !== undefined) {
                const dist = calculateDistanceKm(loc.lat, loc.lng, active.drop_lat, active.drop_lng);
                liveEtaMins = computeTravelEtaMinutes(dist);
            }
        }
        return { ...loc, rider_id: riderId, live_eta_mins: liveEtaMins };
    }
    catch {
        return null;
    }
}
/**
 * High-throughput GPS ingestion consumer:
 * 1. Filters noisy pings (`accuracy > 100m`) and impossible jumps (`> 120 km/h`).
 * 2. Updates `GEOADD riders:{zoneId}` and `rider:loc:{riderId}` in Redis (zero PostgreSQL writes).
 * 3. Fans out `rider_location_update` to active order customers via Socket.IO.
 */
export async function ingestRiderLocationBatch(params) {
    const { riderId, pings } = params;
    const zoneId = params.zoneId || 'default';
    let prevState = null;
    const prevRaw = await redisClient.get(`rider:loc:${riderId}`);
    if (prevRaw) {
        try {
            prevState = JSON.parse(prevRaw);
        }
        catch {
            prevState = null;
        }
    }
    let accepted = 0;
    let rejected = 0;
    let latestAccepted = null;
    const sortedPings = [...pings].sort((a, b) => Number(a.ts || Date.now()) - Number(b.ts || Date.now()));
    for (const ping of sortedPings) {
        const lat = Number(ping.lat);
        const lng = Number(ping.lng);
        const accuracy = ping.accuracy !== undefined ? Number(ping.accuracy) : 10;
        const ts = ping.ts !== undefined ? Number(ping.ts) : Date.now();
        if (!Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            lat < -90 ||
            lat > 90 ||
            lng < -180 ||
            lng > 180 ||
            (lat === 0 && lng === 0) ||
            !Number.isFinite(accuracy) ||
            accuracy > MAX_ACCURACY_METERS) {
            rejected += 1;
            continue;
        }
        if (prevState) {
            const distKm = calculateDistanceKm(prevState.lat, prevState.lng, lat, lng) ?? 0;
            const dtHours = Math.max(1 / 3600, Math.abs(ts - prevState.ts) / 3_600_000);
            const speedKmph = distKm / dtHours;
            if (speedKmph > MAX_SPEED_KMPH) {
                rejected += 1;
                continue;
            }
        }
        const nextState = {
            lat,
            lng,
            speed: Number(ping.speed || 0),
            bearing: Number(ping.bearing || 0),
            accuracy,
            ts,
            zone_id: zoneId,
        };
        prevState = nextState;
        latestAccepted = nextState;
        accepted += 1;
    }
    if (latestAccepted) {
        await redisClient.setex(`rider:loc:${riderId}`, RIDER_LOC_TTL_SECONDS, JSON.stringify(latestAccepted));
        if (redisClient.geoadd) {
            await redisClient.geoadd(`riders:${zoneId}`, latestAccepted.lng, latestAccepted.lat, riderId);
        }
        const activeRaw = await redisClient.get(`rider:active_order:${riderId}`);
        if (activeRaw) {
            try {
                const active = JSON.parse(activeRaw);
                let liveEtaMins;
                if (active.drop_lat !== undefined && active.drop_lng !== undefined) {
                    const dist = calculateDistanceKm(latestAccepted.lat, latestAccepted.lng, active.drop_lat, active.drop_lng);
                    liveEtaMins = computeTravelEtaMinutes(dist);
                }
                const io = getIO();
                io.to(`customer_${active.customer_id}`).emit('rider_location_update', {
                    orderId: active.order_id,
                    lat: latestAccepted.lat,
                    lng: latestAccepted.lng,
                    bearing: latestAccepted.bearing,
                    live_eta_mins: liveEtaMins,
                    ts: latestAccepted.ts,
                });
            }
            catch {
                // Socket not initialized in unit tests
            }
        }
    }
    return { accepted, rejected, latest: latestAccepted };
}
//# sourceMappingURL=trackingConsumer.js.map