import { redisClient } from '../utils/redis.js';

const ZONE_STATE_TTL_SECONDS = 180;

export interface ZoneSurgeState {
  zone_id: string;
  demand_supply_ratio: number;
  surge_fee: number;
  radius_km: number;
  rider_bonus: number;
  kitchen_throttle: boolean;
  updated_at: string;
}

/**
 * Computes and caches `zone_state:{zoneId}` in Redis based on live demand/supply ratio.
 */
export async function computeZoneSurgeState(params: {
  zoneId: string;
  activeOrders: number;
  onlineRiders: number;
  avgAssignLatencySecs?: number;
}): Promise<ZoneSurgeState> {
  const { zoneId, activeOrders, onlineRiders } = params;
  const ratio = Number((Math.max(0, activeOrders) / Math.max(1, onlineRiders)).toFixed(2));

  let surgeFee = 0;
  let radiusKm = 8;
  let riderBonus = 0;
  let kitchenThrottle = false;

  if (ratio >= 2.5) {
    surgeFee = 30;
    radiusKm = 3.5;
    riderBonus = 20;
    kitchenThrottle = true;
  } else if (ratio >= 1.5) {
    surgeFee = 15;
    radiusKm = 5;
    riderBonus = 10;
  }

  const state: ZoneSurgeState = {
    zone_id: zoneId,
    demand_supply_ratio: ratio,
    surge_fee: surgeFee,
    radius_km: radiusKm,
    rider_bonus: riderBonus,
    kitchen_throttle: kitchenThrottle,
    updated_at: new Date().toISOString(),
  };

  await redisClient.setex(`zone_state:${zoneId}`, ZONE_STATE_TTL_SECONDS, JSON.stringify(state));
  return state;
}

export async function getZoneSurgeState(zoneId: string): Promise<ZoneSurgeState | null> {
  const raw = await redisClient.get(`zone_state:${zoneId}`);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ZoneSurgeState;
  } catch {
    return null;
  }
}
