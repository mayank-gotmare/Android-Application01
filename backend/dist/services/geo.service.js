import { prisma } from '../utils/prisma.js';
import { redisClient } from '../utils/redis.js';
import { calculateDistanceKm } from '../utils/coordinates.js';
import { logger } from '../utils/logger.js';
const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
/**
 * Fallback Sakoli zone metadata used when `delivery_zones` table has no rows yet
 * (preserves zero-config startup while allowing dynamic DB/Admin overrides).
 */
export const DEFAULT_SAKOLI_ZONES = [
    {
        id: 'sakoli-core',
        city: 'Sakoli',
        state: 'Maharashtra',
        name: 'Sakoli Central Zone',
        geohash: 'tek612',
        center_lat: 21.0833,
        center_lng: 79.9833,
        is_active: true,
        base_delivery_fee: 20,
        max_radius_km: 12,
        surge_multiplier: 1,
        polygon_geojson: {
            type: 'Polygon',
            coordinates: [
                [
                    [79.92, 21.02],
                    [80.05, 21.02],
                    [80.05, 21.15],
                    [79.92, 21.15],
                    [79.92, 21.02],
                ],
            ],
        },
    },
];
/**
 * Pure TypeScript base-32 Geohash encoder (precision 1..12, default 6 ≈ 1.2km x 0.6km cell).
 */
export function computeGeohash(lat, lng, precision = 6) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng))
        return '';
    const clampedPrecision = Math.max(1, Math.min(12, Math.floor(precision)));
    let idx = 0;
    let bit = 0;
    let evenBit = true;
    let geohash = '';
    let latMin = -90;
    let latMax = 90;
    let lngMin = -180;
    let lngMax = 180;
    while (geohash.length < clampedPrecision) {
        if (evenBit) {
            const mid = (lngMin + lngMax) / 2;
            if (lng >= mid) {
                idx = idx * 2 + 1;
                lngMin = mid;
            }
            else {
                idx = idx * 2;
                lngMax = mid;
            }
        }
        else {
            const mid = (latMin + latMax) / 2;
            if (lat >= mid) {
                idx = idx * 2 + 1;
                latMin = mid;
            }
            else {
                idx = idx * 2;
                latMax = mid;
            }
        }
        evenBit = !evenBit;
        if (++bit === 5) {
            geohash += BASE32.charAt(idx);
            bit = 0;
            idx = 0;
        }
    }
    return geohash;
}
function decodeGeohashBounds(hash) {
    let evenBit = true;
    let latMin = -90;
    let latMax = 90;
    let lngMin = -180;
    let lngMax = 180;
    for (const ch of hash.toLowerCase()) {
        const cd = BASE32.indexOf(ch);
        if (cd === -1)
            break;
        for (let n = 4; n >= 0; n -= 1) {
            const bitN = (cd >> n) & 1;
            if (evenBit) {
                const mid = (lngMin + lngMax) / 2;
                if (bitN === 1)
                    lngMin = mid;
                else
                    lngMax = mid;
            }
            else {
                const mid = (latMin + latMax) / 2;
                if (bitN === 1)
                    latMin = mid;
                else
                    latMax = mid;
            }
            evenBit = !evenBit;
        }
    }
    return {
        lat: (latMin + latMax) / 2,
        lng: (lngMin + lngMax) / 2,
        latStep: latMax - latMin,
        lngStep: lngMax - lngMin,
    };
}
/**
 * Returns the target geohash plus its 8 neighboring cells to avoid boundary edge misses.
 */
export function getGeohashNeighborhood(lat, lng, precision = 6) {
    const center = computeGeohash(lat, lng, precision);
    if (!center)
        return [];
    const { lat: cLat, lng: cLng, latStep, lngStep } = decodeGeohashBounds(center);
    const cells = new Set([center]);
    for (const dLat of [-latStep, 0, latStep]) {
        for (const dLng of [-lngStep, 0, lngStep]) {
            const neighbor = computeGeohash(Math.max(-89.999, Math.min(89.999, cLat + dLat)), ((cLng + dLng + 540) % 360) - 180, precision);
            if (neighbor)
                cells.add(neighbor);
        }
    }
    return Array.from(cells);
}
/**
 * Ray-casting point-in-polygon check supporting GeoJSON Polygon `{ coordinates: [[[lng, lat], ...]] }`
 * or a plain ring array `[[lng, lat], ...]`.
 */
export function isPointInPolygon(lat, lng, polygonGeoJson) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !polygonGeoJson)
        return false;
    let ring = null;
    if (Array.isArray(polygonGeoJson)) {
        ring = Array.isArray(polygonGeoJson[0]?.[0]) ? polygonGeoJson[0] : polygonGeoJson;
    }
    else if (typeof polygonGeoJson === 'object' && Array.isArray(polygonGeoJson.coordinates)) {
        const coords = polygonGeoJson.coordinates;
        ring = Array.isArray(coords[0]?.[0]) ? coords[0] : coords;
    }
    if (!ring || ring.length < 3)
        return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = Number(ring[i]?.[0]);
        const yi = Number(ring[i]?.[1]);
        const xj = Number(ring[j]?.[0]);
        const yj = Number(ring[j]?.[1]);
        if (![xi, yi, xj, yj].every(Number.isFinite))
            continue;
        const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
        if (intersect)
            inside = !inside;
    }
    return inside;
}
function normalizeZoneRow(row) {
    return {
        id: String(row.id),
        city: String(row.city || ''),
        state: String(row.state || ''),
        name: String(row.name || ''),
        geohash: String(row.geohash || ''),
        center_lat: Number(row.center_lat),
        center_lng: Number(row.center_lng),
        is_active: Boolean(row.is_active),
        base_delivery_fee: Number(row.base_delivery_fee ?? 20),
        max_radius_km: Number(row.max_radius_km ?? 8),
        surge_multiplier: Number(row.surge_multiplier ?? 1),
        polygon_geojson: row.polygon_geojson,
    };
}
export async function listActiveZones(city) {
    const normalizedCity = city ? city.trim().toLowerCase() : 'all';
    const cacheKey = `zones:active:${normalizedCity}`;
    const cached = await redisClient.get(cacheKey);
    if (cached) {
        try {
            const parsed = JSON.parse(cached);
            if (Array.isArray(parsed))
                return parsed;
        }
        catch {
            // ignore corrupt cache
        }
    }
    let zones = [];
    if (typeof prisma.deliveryZone?.findMany === 'function') {
        try {
            const rows = await prisma.deliveryZone.findMany({
                where: {
                    is_active: true,
                    ...(city ? { city: { equals: city.trim(), mode: 'insensitive' } } : {}),
                },
                orderBy: [{ city: 'asc' }, { name: 'asc' }],
            });
            if (Array.isArray(rows) && rows.length > 0) {
                zones = rows.map(normalizeZoneRow);
            }
        }
        catch (err) {
            logger.warn('geo_zones_query_fallback', { message: err?.message });
        }
    }
    if (zones.length === 0) {
        zones = city
            ? DEFAULT_SAKOLI_ZONES.filter((z) => z.city.toLowerCase() === normalizedCity)
            : DEFAULT_SAKOLI_ZONES;
    }
    await redisClient.setex(cacheKey, 300, JSON.stringify(zones));
    return zones;
}
export async function invalidateZoneCache() {
    await redisClient.del('zones:active:all');
    await redisClient.del('zones:active:sakoli');
}
/**
 * Resolves whether `(lat, lng)` falls inside an active polygon delivery zone
 * or within a zone's configured service radius.
 */
export async function resolveZoneForCoordinates(lat, lng) {
    const geohash = computeGeohash(lat, lng, 6);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        return { serviceable: false, geohash: '', zone: null, distance_km: null, reason: 'Invalid coordinates' };
    }
    const zones = await listActiveZones();
    for (const zone of zones) {
        if (isPointInPolygon(lat, lng, zone.polygon_geojson)) {
            const dist = calculateDistanceKm(lat, lng, zone.center_lat, zone.center_lng);
            return { serviceable: true, geohash, zone, distance_km: dist };
        }
    }
    // Fallback radius match if point is just outside polygon boundary
    let bestZone = null;
    let bestDistance = null;
    for (const zone of zones) {
        const dist = calculateDistanceKm(lat, lng, zone.center_lat, zone.center_lng);
        if (dist !== null && dist <= zone.max_radius_km && (bestDistance === null || dist < bestDistance)) {
            bestZone = zone;
            bestDistance = dist;
        }
    }
    if (bestZone) {
        return { serviceable: true, geohash, zone: bestZone, distance_km: bestDistance };
    }
    return {
        serviceable: false,
        geohash,
        zone: null,
        distance_km: null,
        reason: 'We are expanding rapidly, but this location is outside our active delivery zones.',
    };
}
/**
 * Reverse-geocodes coordinates with a 24h Redis cache keyed by 5-decimal coordinate rounding (~1m).
 */
export async function reverseGeocodeCached(lat, lng) {
    const key = `geocode:rev:${lat.toFixed(5)}:${lng.toFixed(5)}`;
    const geohash = computeGeohash(lat, lng, 6);
    const cached = await redisClient.get(key);
    if (cached) {
        try {
            const parsed = JSON.parse(cached);
            return { ...parsed, geohash, cached: true };
        }
        catch {
            // ignore corrupt cache
        }
    }
    let result = {
        address_line: '',
        area: '',
        city: 'Sakoli',
        state: 'Maharashtra',
        pincode: '441802',
    };
    try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}&addressdetails=1`;
        const response = await fetch(url, {
            headers: {
                'User-Agent': 'Tastifyy-Platform/2.0 (https://tastifyy.in)',
                Accept: 'application/json',
            },
            signal: AbortSignal.timeout(5000),
        });
        if (response.ok) {
            const data = await response.json();
            const addr = data?.address || {};
            const area = String(addr.suburb || addr.neighbourhood || addr.road || addr.village || '').trim();
            const city = String(addr.city || addr.town || addr.village || addr.county || 'Sakoli').trim();
            const state = String(addr.state || 'Maharashtra').trim();
            const pincode = String(addr.postcode || '').replace(/\D/g, '').slice(0, 6);
            const displayName = String(data?.display_name || '').trim();
            result = {
                address_line: displayName || [area, city, state].filter(Boolean).join(', '),
                area,
                city,
                state,
                pincode,
            };
            await redisClient.setex(key, 86400, JSON.stringify(result));
        }
    }
    catch (err) {
        logger.warn('reverse_geocode_provider_failed', { message: err?.message });
    }
    return { ...result, geohash, cached: false };
}
//# sourceMappingURL=geo.service.js.map