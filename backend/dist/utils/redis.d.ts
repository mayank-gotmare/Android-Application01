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
 * Shared key-value client routing to live ioredis when connected and cleanly falling back
 * to MemoryRedis in tests or when Redis is temporarily unreachable.
 */
export declare const redisClient: RedisLike;
export declare function getRedisMode(): 'redis' | 'memory';
export declare function isRedisConnected(): boolean;
export declare function getBullMqConnection(): Redis | null;
export {};
//# sourceMappingURL=redis.d.ts.map