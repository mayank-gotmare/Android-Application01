import { Redis } from 'ioredis';
import { calculateDistanceKm } from './coordinates.js';

export interface GeoMemberResult {
  member: string;
  distanceKm: number;
  lat: number;
  lng: number;
}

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
  setNxEx?(key: string, seconds: number, value: string): Promise<boolean>;
  geoadd?(key: string, lng: number, lat: number, member: string): Promise<number>;
  geosearch?(key: string, lng: number, lat: number, radiusKm: number): Promise<GeoMemberResult[]>;
  zadd?(key: string, score: number, member: string): Promise<number>;
  zrangebyscore?(key: string, min: number, max: number): Promise<string[]>;
  zrem?(key: string, member: string): Promise<number>;
  on(event: string, cb: (...args: any[]) => void): unknown;
}

/**
 * In-memory Redis substitute for tests and Redis-free development environments.
 */
class MemoryRedis implements RedisLike {
  private store = new Map<string, { value: string; expiresAt: number; expiry: NodeJS.Timeout | null }>();

  private hashStore = new Map<string, Map<string, string>>();
  private geoStore = new Map<string, Map<string, { lat: number; lng: number }>>();
  private zsetStore = new Map<string, Map<string, number>>();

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

  async setNxEx(key: string, seconds: number, value: string): Promise<boolean> {
    const existing = await this.get(key);
    if (existing !== null) return false;
    await this.setex(key, seconds, value);
    return true;
  }

  async geoadd(key: string, lng: number, lat: number, member: string): Promise<number> {
    let geo = this.geoStore.get(key);
    if (!geo) {
      geo = new Map();
      this.geoStore.set(key, geo);
    }
    const existed = geo.has(member);
    geo.set(member, { lat, lng });
    return existed ? 0 : 1;
  }

  async geosearch(key: string, lng: number, lat: number, radiusKm: number): Promise<GeoMemberResult[]> {
    const geo = this.geoStore.get(key);
    if (!geo) return [];
    const results: GeoMemberResult[] = [];
    for (const [member, coords] of geo.entries()) {
      const dist = calculateDistanceKm(lat, lng, coords.lat, coords.lng);
      if (dist !== null && dist <= radiusKm) {
        results.push({ member, distanceKm: dist, lat: coords.lat, lng: coords.lng });
      }
    }
    return results.sort((a, b) => a.distanceKm - b.distanceKm);
  }

  async zadd(key: string, score: number, member: string): Promise<number> {
    let zset = this.zsetStore.get(key);
    if (!zset) {
      zset = new Map();
      this.zsetStore.set(key, zset);
    }
    const existed = zset.has(member);
    zset.set(member, score);
    return existed ? 0 : 1;
  }

  async zrangebyscore(key: string, min: number, max: number): Promise<string[]> {
    const zset = this.zsetStore.get(key);
    if (!zset) return [];
    return Array.from(zset.entries())
      .filter(([, score]) => score >= min && score <= max)
      .sort((a, b) => a[1] - b[1])
      .map(([member]) => member);
  }

  async zrem(key: string, member: string): Promise<number> {
    const zset = this.zsetStore.get(key);
    if (!zset) return 0;
    return zset.delete(member) ? 1 : 0;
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

  async setNxEx(key: string, seconds: number, value: string): Promise<boolean> {
    if (liveRedis && redisReady) {
      try {
        const res = await liveRedis.set(key, value, 'EX', Math.max(1, Math.floor(seconds)), 'NX');
        return res === 'OK';
      } catch {
        // fallback below
      }
    }
    return memoryFallback.setNxEx(key, seconds, value);
  },

  async geoadd(key: string, lng: number, lat: number, member: string): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return Number(await liveRedis.geoadd(key, lng, lat, member));
      } catch {
        // fallback below
      }
    }
    return memoryFallback.geoadd(key, lng, lat, member);
  },

  async geosearch(key: string, lng: number, lat: number, radiusKm: number): Promise<GeoMemberResult[]> {
    if (liveRedis && redisReady) {
      try {
        const raw: any = await (liveRedis as any).georadius(
          key,
          lng,
          lat,
          radiusKm,
          'km',
          'WITHDIST',
          'WITHCOORD',
          'ASC'
        );
        if (Array.isArray(raw)) {
          return raw.map((row: any) => ({
            member: String(row[0]),
            distanceKm: Number(row[1]),
            lng: Number(row[2]?.[0]),
            lat: Number(row[2]?.[1]),
          }));
        }
      } catch {
        // fallback below
      }
    }
    return memoryFallback.geosearch(key, lng, lat, radiusKm);
  },

  async zadd(key: string, score: number, member: string): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return Number(await liveRedis.zadd(key, score, member));
      } catch {
        // fallback below
      }
    }
    return memoryFallback.zadd(key, score, member);
  },

  async zrangebyscore(key: string, min: number, max: number): Promise<string[]> {
    if (liveRedis && redisReady) {
      try {
        return await liveRedis.zrangebyscore(key, min, max);
      } catch {
        // fallback below
      }
    }
    return memoryFallback.zrangebyscore(key, min, max);
  },

  async zrem(key: string, member: string): Promise<number> {
    if (liveRedis && redisReady) {
      try {
        return Number(await liveRedis.zrem(key, member));
      } catch {
        // fallback below
      }
    }
    return memoryFallback.zrem(key, member);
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
