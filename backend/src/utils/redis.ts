import { Redis } from 'ioredis';

interface RedisLike {
  setex(key: string, seconds: number, value: string): Promise<unknown>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<unknown>;
  incr?(key: string): Promise<number>;
  decr?(key: string): Promise<number>;
  expire?(key: string, seconds: number): Promise<unknown>;
  hset?(key: string, data: Record<string, string>): Promise<unknown>;
  hgetall?(key: string): Promise<Record<string, string>>;
  hincrby?(key: string, field: string, increment: number): Promise<number>;
  on(event: string, cb: (...args: any[]) => void): unknown;
}

/**
 * In-memory Redis substitute for tests and Redis-free development environments.
 */
class MemoryRedis implements RedisLike {
  private store = new Map<string, { value: string; expiresAt: number; expiry: NodeJS.Timeout | null }>();

  private hashStore = new Map<string, Map<string, string>>();

  async setex(key: string, seconds: number, value: string) {
    if (this.store.has(key)) {
      const existing = this.store.get(key);
      if (existing?.expiry) clearTimeout(existing.expiry);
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

  async get(key: string): Promise<string | null> {
    const record = this.store.get(key);
    if (!record) return null;
    if (Date.now() >= record.expiresAt) {
      await this.del(key);
      return null;
    }
    return record.value;
  }

  async del(key: string) {
    const record = this.store.get(key);
    if (record?.expiry) {
      clearTimeout(record.expiry);
    }
    this.store.delete(key);
    this.hashStore.delete(key);
  }

  async incr(key: string): Promise<number> {
    const existing = await this.get(key);
    const next = (Number(existing) || 0) + 1;
    const record = this.store.get(key);
    if (record) {
      record.value = String(next);
    } else {
      await this.setex(key, 900, String(next));
    }
    return next;
  }

  async decr(key: string): Promise<number> {
    const existing = await this.get(key);
    const next = (Number(existing) || 0) - 1;
    const record = this.store.get(key);
    if (record) {
      record.value = String(next);
    } else {
      await this.setex(key, 900, String(next));
    }
    return next;
  }

  async hset(key: string, data: Record<string, string>): Promise<number> {
    let hash = this.hashStore.get(key);
    if (!hash) {
      hash = new Map<string, string>();
      this.hashStore.set(key, hash);
    }
    let added = 0;
    for (const [k, v] of Object.entries(data)) {
      if (!hash.has(k)) added += 1;
      hash.set(k, String(v));
    }
    return added;
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    const hash = this.hashStore.get(key);
    if (!hash) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of hash.entries()) {
      out[k] = v;
    }
    return out;
  }

  async hincrby(key: string, field: string, increment: number): Promise<number> {
    let hash = this.hashStore.get(key);
    if (!hash) {
      hash = new Map<string, string>();
      this.hashStore.set(key, hash);
    }
    const current = Number(hash.get(field) || 0);
    const next = current + increment;
    hash.set(field, String(next));
    return next;
  }

  async expire(key: string, seconds: number) {
    const existing = await this.get(key);
    if (existing !== null) {
      await this.setex(key, seconds, existing);
    }
  }

  on(event: string, cb: (...args: any[]) => void) {
    if (event === 'connect') {
      setImmediate(cb);
    }
  }
}

const memoryFallback = new MemoryRedis();
let liveRedis: Redis | null = null;
let bullConnection: Redis | null = null;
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
  } catch (err: any) {
    console.warn('[Redis] Failed to initialize ioredis, using MemoryRedis fallback:', err?.message || err);
    liveRedis = null;
    bullConnection = null;
  }
} else {
  console.log('[Redis] Using In-Memory Redis substitute to bypass free tier limits.');
}

/**
 * Shared key-value client routing to live ioredis when connected and cleanly falling back
 * to MemoryRedis in tests or when Redis is temporarily unreachable.
 */
export const redisClient: RedisLike = {
  async setex(key: string, seconds: number, value: string) {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.setex(key, Math.max(1, Math.floor(seconds)), value);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.setex(key, seconds, value);
  },

  async get(key: string): Promise<string | null> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.get(key);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.get(key);
  },

  async del(key: string) {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.del(key);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.del(key);
  },

  async incr(key: string): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.incr(key);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.incr(key);
  },

  async decr(key: string): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.decr(key);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.decr(key);
  },

  async hset(key: string, data: Record<string, string>): Promise<unknown> {
    const entries = Object.entries(data);
    if (entries.length === 0) return 0;
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.hset(key, data);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.hset(key, data);
  },

  async hgetall(key: string): Promise<Record<string, string>> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.hgetall(key);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.hgetall(key);
  },

  async hincrby(key: string, field: string, increment: number): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.hincrby(key, field, increment);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.hincrby(key, field, increment);
  },

  async expire(key: string, seconds: number) {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.expire(key, Math.max(1, Math.floor(seconds)));
      } catch {
        // fallback below
      }
    }
    return memoryFallback.expire(key, seconds);
  },

  on(event: string, cb: (...args: any[]) => void) {
    if (liveRedis) {
      return liveRedis.on(event, cb);
    }
    return memoryFallback.on(event, cb);
  },
};

export function getRedisMode(): 'redis' | 'memory' {
  return liveRedis ? 'redis' : 'memory';
}

export function isRedisConnected(): boolean {
  return liveRedis ? redisReady : false;
}

export function getBullMqConnection(): Redis | null {
  return bullConnection;
}
