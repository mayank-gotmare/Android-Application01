import { prisma } from './prisma.js';
import { redisClient } from './redis.js';

const CONFIG_CACHE_KEY = 'config:all:v1';
const CONFIG_TTL_SECONDS = 60;

let localConfigMap: Record<string, string> | null = null;
let localConfigExpiresAt = 0;

export async function getLiveConfigMap(): Promise<Record<string, string>> {
  if (localConfigMap && Date.now() < localConfigExpiresAt) {
    return localConfigMap;
  }

  try {
    const cached = await redisClient.get(CONFIG_CACHE_KEY);
    if (cached) {
      const parsed = JSON.parse(cached) as Record<string, string>;
      localConfigMap = parsed;
      localConfigExpiresAt = Date.now() + 15_000;
      return parsed;
    }
  } catch {
    // Fall through to DB
  }

  const rows = (await prisma.adminConfig.findMany()) || [];
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  localConfigMap = map;
  localConfigExpiresAt = Date.now() + 15_000;

  await redisClient.setex(CONFIG_CACHE_KEY, CONFIG_TTL_SECONDS, JSON.stringify(map)).catch(() => undefined);
  return map;
}

export async function getLiveConfigValue(key: string, fallback = ''): Promise<string> {
  const map = await getLiveConfigMap();
  return map[key] !== undefined ? map[key]! : fallback;
}

export async function isKillSwitchEnabled(key: string): Promise<boolean> {
  const val = (await getLiveConfigValue(key, 'false')).trim().toLowerCase();
  return val === 'true' || val === '1' || val === 'on';
}

export async function invalidateConfigCache(updatedEntries?: Record<string, string>): Promise<void> {
  if (updatedEntries) {
    localConfigMap = { ...(localConfigMap || {}), ...updatedEntries };
    localConfigExpiresAt = Date.now() + 15_000;
    await redisClient.setex(CONFIG_CACHE_KEY, CONFIG_TTL_SECONDS, JSON.stringify(localConfigMap)).catch(() => undefined);
    return;
  }
  localConfigMap = null;
  localConfigExpiresAt = 0;
  await redisClient.del(CONFIG_CACHE_KEY).catch(() => undefined);
}
