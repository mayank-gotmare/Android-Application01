import { Redis } from 'ioredis';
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
 * Shared key-value client routing to live ioredis when connected and cleanly falling back
 * to MemoryRedis in tests or when Redis is temporarily unreachable or quota-limited.
 */
export declare const redisClient: RedisLike;
export declare function getRedisMode(): 'redis' | 'memory';
export declare function isRedisConnected(): boolean;
export declare function getBullMqConnection(): Redis | null;
export {};
//# sourceMappingURL=redis.d.ts.map