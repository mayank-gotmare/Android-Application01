// In-memory substitute for Redis to bypass limits and avoid external dependencies
class MemoryRedis {
    store = new Map();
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
    }
    on(event, cb) {
        if (event === 'connect') {
            setImmediate(cb);
        }
    }
}
export const redisClient = new MemoryRedis();
console.log('[Redis] Using In-Memory Redis substitute to bypass free tier limits.');
//# sourceMappingURL=redis.js.map