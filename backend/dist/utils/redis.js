import { Redis } from 'ioredis';
import { calculateDistanceKm } from './coordinates.js';
/**
 * In-memory Redis substitute for tests and Redis-free development environments.
 */
class MemoryRedis {
    store = new Map();
    hashStore = new Map();
    geoStore = new Map();
    zsetStore = new Map();
    async setex(key, seconds, value) {
        if (this.store.has(key)) {
            const existing = this.store.get(key);
            if (existing?.expiry)
                clearTimeout(existing.expiry);
        }
        const safeSeconds = Math.max(1, Math.floor(seconds));
        const expiresAt = Date.now() + safeSeconds * 1000;
        const delayMs = Math.min(safeSeconds * 1000, 2_147_483_647);
        const timer = setTimeout(() => {
            this.store.delete(key);
        }, delayMs);
        timer.unref?.();
        this.store.set(key, { value, expiresAt, expiry: timer });
    }
    async get(key) {
        const record = this.store.get(key);
        if (!record)
            return null;
        if (Date.now() >= record.expiresAt) {
            await this.del(key);
            return null;
        }
        return record.value;
    }
    async del(key) {
        const record = this.store.get(key);
        if (record?.expiry) {
            clearTimeout(record.expiry);
        }
        this.store.delete(key);
        this.hashStore.delete(key);
    }
    async incr(key) {
        const existing = await this.get(key);
        const next = (Number(existing) || 0) + 1;
        const record = this.store.get(key);
        if (record) {
            record.value = String(next);
        }
        else {
            await this.setex(key, 900, String(next));
        }
        return next;
    }
    async decr(key) {
        const existing = await this.get(key);
        const next = (Number(existing) || 0) - 1;
        const record = this.store.get(key);
        if (record) {
            record.value = String(next);
        }
        else {
            await this.setex(key, 900, String(next));
        }
        return next;
    }
    async hset(key, data) {
        let hash = this.hashStore.get(key);
        if (!hash) {
            hash = new Map();
            this.hashStore.set(key, hash);
        }
        let added = 0;
        for (const [k, v] of Object.entries(data)) {
            if (!hash.has(k))
                added += 1;
            hash.set(k, String(v));
        }
        return added;
    }
    async hgetall(key) {
        const hash = this.hashStore.get(key);
        if (!hash)
            return {};
        const out = {};
        for (const [k, v] of hash.entries()) {
            out[k] = v;
        }
        return out;
    }
    async hincrby(key, field, increment) {
        let hash = this.hashStore.get(key);
        if (!hash) {
            hash = new Map();
            this.hashStore.set(key, hash);
        }
        const current = Number(hash.get(field) || 0);
        const next = current + increment;
        hash.set(field, String(next));
        return next;
    }
    async expire(key, seconds) {
        const existing = await this.get(key);
        if (existing !== null) {
            await this.setex(key, seconds, existing);
        }
    }
    async setNxEx(key, seconds, value) {
        const existing = await this.get(key);
        if (existing !== null)
            return false;
        await this.setex(key, seconds, value);
        return true;
    }
    async geoadd(key, lng, lat, member) {
        let geo = this.geoStore.get(key);
        if (!geo) {
            geo = new Map();
            this.geoStore.set(key, geo);
        }
        const existed = geo.has(member);
        geo.set(member, { lat, lng });
        return existed ? 0 : 1;
    }
    async geosearch(key, lng, lat, radiusKm) {
        const geo = this.geoStore.get(key);
        if (!geo)
            return [];
        const results = [];
        for (const [member, coords] of geo.entries()) {
            const dist = calculateDistanceKm(lat, lng, coords.lat, coords.lng);
            if (dist !== null && dist <= radiusKm) {
                results.push({ member, distanceKm: dist, lat: coords.lat, lng: coords.lng });
            }
        }
        return results.sort((a, b) => a.distanceKm - b.distanceKm);
    }
    async zadd(key, score, member) {
        let zset = this.zsetStore.get(key);
        if (!zset) {
            zset = new Map();
            this.zsetStore.set(key, zset);
        }
        const existed = zset.has(member);
        zset.set(member, score);
        return existed ? 0 : 1;
    }
    async zrangebyscore(key, min, max) {
        const zset = this.zsetStore.get(key);
        if (!zset)
            return [];
        return Array.from(zset.entries())
            .filter(([, score]) => score >= min && score <= max)
            .sort((a, b) => a[1] - b[1])
            .map(([member]) => member);
    }
    async zrem(key, member) {
        const zset = this.zsetStore.get(key);
        if (!zset)
            return 0;
        return zset.delete(member) ? 1 : 0;
    }
    on(event, cb) {
        if (event === 'connect') {
            setImmediate(cb);
        }
    }
}
const memoryFallback = new MemoryRedis();
let liveRedis = null;
let bullConnection = null;
let redisReady = false;
let redisQuotaCooldownUntil = 0;
const fallbackKeys = new Set();
function isQuotaOrLimitError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    return (msg.includes('max requests limit exceeded') ||
        msg.includes('limit exceeded') ||
        msg.includes('maxdaily') ||
        msg.includes('maxmonthly'));
}
function handleLiveRedisError(err) {
    if (isQuotaOrLimitError(err)) {
        const now = Date.now();
        if (now >= redisQuotaCooldownUntil) {
            console.warn('[Redis] Quota limit exceeded; routing to MemoryRedis fallback for 5m:', err?.message || err);
        }
        redisQuotaCooldownUntil = now + 5 * 60 * 1000;
    }
}
function canUseLiveRedis() {
    return Boolean(liveRedis && redisReady && Date.now() >= redisQuotaCooldownUntil);
}
const redisUrl = (process.env.REDIS_URL || '').trim();
const useExternalRedis = Boolean(redisUrl) && process.env.NODE_ENV !== 'test';
const bullMqEnabled = useExternalRedis &&
    String(process.env.BULLMQ_ENABLED ?? 'false').trim().toLowerCase() === 'true';
if (useExternalRedis) {
    try {
        liveRedis = new Redis(redisUrl, {
            maxRetriesPerRequest: 3,
            enableReadyCheck: true,
            lazyConnect: false,
        });
        liveRedis.on('ready', () => {
            redisReady = true;
            console.log('[Redis] Connected to Redis instance.');
        });
        liveRedis.on('close', () => {
            redisReady = false;
        });
        liveRedis.on('error', (err) => {
            handleLiveRedisError(err);
            if (!isQuotaOrLimitError(err)) {
                redisReady = false;
            }
            console.warn('[Redis] Connection error (falling back if unavailable):', err?.message || err);
        });
        if (bullMqEnabled) {
            // Dedicated BullMQ connection requires maxRetriesPerRequest = null per BullMQ spec
            bullConnection = new Redis(redisUrl, {
                maxRetriesPerRequest: null,
                enableReadyCheck: false,
            });
            bullConnection.on('error', (err) => {
                handleLiveRedisError(err);
                console.warn('[BullMQ Redis] Connection error:', err?.message || err);
            });
        }
        else {
            console.log('[Redis] KV mode active; BullMQ polling disabled (set BULLMQ_ENABLED=true to opt in).');
        }
    }
    catch (err) {
        console.warn('[Redis] Failed to initialize ioredis, using MemoryRedis fallback:', err?.message || err);
        liveRedis = null;
        bullConnection = null;
    }
}
else {
    console.log('[Redis] Using In-Memory Redis substitute to bypass free tier limits.');
}
/**
 * Shared key-value client routing to live ioredis when connected and cleanly falling back
 * to MemoryRedis in tests or when Redis is temporarily unreachable or quota-limited.
 */
export const redisClient = {
    async setex(key, seconds, value) {
        if (canUseLiveRedis()) {
            try {
                const res = await liveRedis.setex(key, Math.max(1, Math.floor(seconds)), value);
                fallbackKeys.delete(key);
                return res;
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        fallbackKeys.add(key);
        return memoryFallback.setex(key, seconds, value);
    },
    async get(key) {
        if (canUseLiveRedis()) {
            try {
                const val = await liveRedis.get(key);
                if (val !== null)
                    return val;
                if (!fallbackKeys.has(key))
                    return null;
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.get(key);
    },
    async del(key) {
        fallbackKeys.delete(key);
        if (canUseLiveRedis()) {
            try {
                await liveRedis.del(key);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.del(key);
    },
    async incr(key) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.incr(key);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.incr(key);
    },
    async decr(key) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.decr(key);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.decr(key);
    },
    async hset(key, data) {
        const entries = Object.entries(data);
        if (entries.length === 0)
            return 0;
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.hset(key, data);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.hset(key, data);
    },
    async hgetall(key) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.hgetall(key);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.hgetall(key);
    },
    async hincrby(key, field, increment) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.hincrby(key, field, increment);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.hincrby(key, field, increment);
    },
    async expire(key, seconds) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.expire(key, Math.max(1, Math.floor(seconds)));
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.expire(key, seconds);
    },
    async setNxEx(key, seconds, value) {
        if (canUseLiveRedis()) {
            try {
                const res = await liveRedis.set(key, value, 'EX', Math.max(1, Math.floor(seconds)), 'NX');
                return res === 'OK';
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.setNxEx(key, seconds, value);
    },
    async geoadd(key, lng, lat, member) {
        if (canUseLiveRedis()) {
            try {
                return Number(await liveRedis.geoadd(key, lng, lat, member));
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.geoadd(key, lng, lat, member);
    },
    async geosearch(key, lng, lat, radiusKm) {
        if (canUseLiveRedis()) {
            try {
                const raw = await liveRedis.georadius(key, lng, lat, radiusKm, 'km', 'WITHDIST', 'WITHCOORD', 'ASC');
                if (Array.isArray(raw)) {
                    return raw.map((row) => ({
                        member: String(row[0]),
                        distanceKm: Number(row[1]),
                        lng: Number(row[2]?.[0]),
                        lat: Number(row[2]?.[1]),
                    }));
                }
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.geosearch(key, lng, lat, radiusKm);
    },
    async zadd(key, score, member) {
        if (canUseLiveRedis()) {
            try {
                return Number(await liveRedis.zadd(key, score, member));
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.zadd(key, score, member);
    },
    async zrangebyscore(key, min, max) {
        if (canUseLiveRedis()) {
            try {
                return await liveRedis.zrangebyscore(key, min, max);
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.zrangebyscore(key, min, max);
    },
    async zrem(key, member) {
        if (canUseLiveRedis()) {
            try {
                return Number(await liveRedis.zrem(key, member));
            }
            catch (err) {
                handleLiveRedisError(err);
            }
        }
        return memoryFallback.zrem(key, member);
    },
    on(event, cb) {
        if (liveRedis) {
            return liveRedis.on(event, cb);
        }
        return memoryFallback.on(event, cb);
    },
};
export function getRedisMode() {
    return canUseLiveRedis() ? 'redis' : 'memory';
}
export function isRedisConnected() {
    return canUseLiveRedis();
}
export function getBullMqConnection() {
    return bullConnection;
}
//# sourceMappingURL=redis.js.map