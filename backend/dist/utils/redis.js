import { Redis } from 'ioredis';
/**
 * In-memory Redis substitute for tests and Redis-free development environments.
 */
class MemoryRedis {
    store = new Map();
    hashStore = new Map();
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
const redisUrl = (process.env.REDIS_URL || '').trim();
const useExternalRedis = Boolean(redisUrl) && process.env.NODE_ENV !== 'test';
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
            redisReady = false;
            console.warn('[Redis] Connection error (falling back if unavailable):', err?.message || err);
        });
        // Dedicated BullMQ connection requires maxRetriesPerRequest = null per BullMQ spec
        bullConnection = new Redis(redisUrl, {
            maxRetriesPerRequest: null,
            enableReadyCheck: false,
        });
        bullConnection.on('error', (err) => {
            console.warn('[BullMQ Redis] Connection error:', err?.message || err);
        });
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
 * to MemoryRedis in tests or when Redis is temporarily unreachable.
 */
export const redisClient = {
    async setex(key, seconds, value) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.setex(key, Math.max(1, Math.floor(seconds)), value);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.setex(key, seconds, value);
    },
    async get(key) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.get(key);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.get(key);
    },
    async del(key) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.del(key);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.del(key);
    },
    async incr(key) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.incr(key);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.incr(key);
    },
    async decr(key) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.decr(key);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.decr(key);
    },
    async hset(key, data) {
        const entries = Object.entries(data);
        if (entries.length === 0)
            return 0;
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.hset(key, data);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.hset(key, data);
    },
    async hgetall(key) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.hgetall(key);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.hgetall(key);
    },
    async hincrby(key, field, increment) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.hincrby(key, field, increment);
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.hincrby(key, field, increment);
    },
    async expire(key, seconds) {
        if (liveRedis && redisReady) {
            try {
                return await liveRedis.expire(key, Math.max(1, Math.floor(seconds)));
            }
            catch {
                // fallback below
            }
        }
        return memoryFallback.expire(key, seconds);
    },
    on(event, cb) {
        if (liveRedis) {
            return liveRedis.on(event, cb);
        }
        return memoryFallback.on(event, cb);
    },
};
export function getRedisMode() {
    return liveRedis ? 'redis' : 'memory';
}
export function isRedisConnected() {
    return liveRedis ? redisReady : false;
}
export function getBullMqConnection() {
    return bullConnection;
}
//# sourceMappingURL=redis.js.map