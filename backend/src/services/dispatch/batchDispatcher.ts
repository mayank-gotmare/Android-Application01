import { prisma } from '../../utils/prisma.js';
import { redisClient } from '../../utils/redis.js';
import { calculateDistanceKm } from '../../utils/coordinates.js';
import { computeTravelEtaMinutes } from '../eta.service.js';
import { computeRiderEarning, getBaseDeliveryFee } from '../assignment.service.js';
import { getIO } from '../../socket.js';
import { setRiderActiveOrder } from '../trackingConsumer.js';

const RIDER_LOCK_TTL_SECONDS = 30;
const AVG_PICKUP_TRAVEL_MINS = 8;

export interface MatchCostInput {
  travelTimeToRestMins: number;
  riderArrivalMins: number;
  foodReadyMins: number;
  riderIdleMins: number;
  acceptanceRate: number;
  isStackedMatch?: boolean;
}

/**
 * Weighted bipartite matching cost function:
 * Lower cost = better match.
 */
export function computeMatchCost(input: MatchCostInput): number {
  const w1 = 1.5; // travel time to restaurant
  const w2 = 1.2; // wait/cold time |arrival - ready|
  const w3 = 0.4; // fairness bonus for idle riders
  const w4 = 8.0; // penalty for low acceptance rate
  const w5 = 6.0; // batching/stacking bonus

  const batchingBonus = input.isStackedMatch ? 1 : 0;
  return Number(
    (
      w1 * input.travelTimeToRestMins +
      w2 * Math.abs(input.riderArrivalMins - input.foodReadyMins) -
      w3 * Math.min(30, Math.max(0, input.riderIdleMins)) +
      w4 * (1 - Math.max(0, Math.min(1, input.acceptanceRate))) -
      w5 * batchingBonus
    ).toFixed(3)
  );
}

/**
 * Checks whether a candidate order can be stacked onto a rider already carrying an active order:
 * - Same restaurant or within 500m (`0.5 km`)
 * - Combined dropoff detour ETA penalty < 8 mins
 */
export function canStackOrderOnRider(params: {
  existingRestLat: number;
  existingRestLng: number;
  existingDropLat: number;
  existingDropLng: number;
  candidateRestLat: number;
  candidateRestLng: number;
  candidateDropLat: number;
  candidateDropLng: number;
  maxRestDistanceKm?: number;
  maxEtaPenaltyMins?: number;
}): { stackable: boolean; etaPenaltyMins: number; restDistanceKm: number } {
  const maxRestKm = params.maxRestDistanceKm ?? 0.5;
  const maxPenalty = params.maxEtaPenaltyMins ?? 8;

  const restDist = calculateDistanceKm(
    params.existingRestLat,
    params.existingRestLng,
    params.candidateRestLat,
    params.candidateRestLng
  ) ?? 999;

  if (restDist > maxRestKm) {
    return { stackable: false, etaPenaltyMins: 999, restDistanceKm: restDist };
  }

  const directDropDist = calculateDistanceKm(
    params.existingRestLat,
    params.existingRestLng,
    params.existingDropLat,
    params.existingDropLng
  ) ?? 0;

  const leg1 = calculateDistanceKm(
    params.existingRestLat,
    params.existingRestLng,
    params.candidateDropLat,
    params.candidateDropLng
  ) ?? 0;
  const leg2 = calculateDistanceKm(
    params.candidateDropLat,
    params.candidateDropLng,
    params.existingDropLat,
    params.existingDropLng
  ) ?? 0;

  const detourDist = Math.max(0, leg1 + leg2 - directDropDist);
  const etaPenaltyMins = computeTravelEtaMinutes(detourDist);

  return {
    stackable: etaPenaltyMins < maxPenalty,
    etaPenaltyMins,
    restDistanceKm: restDist,
  };
}

export async function acquireRiderOfferLock(riderId: string, orderId: string): Promise<boolean> {
  if (!redisClient.setNxEx) return true;
  return redisClient.setNxEx(`rider:lock:${riderId}`, RIDER_LOCK_TTL_SECONDS, orderId);
}

export async function releaseRiderOfferLock(riderId: string): Promise<void> {
  await redisClient.del(`rider:lock:${riderId}`);
}

/**
 * Schedules Just-In-Time dispatch for an accepted order inside `dispatch:queue:{zoneId}`.
 */
export async function scheduleJitDispatch(params: {
  orderId: string;
  zoneId?: string | null;
  prepTimeMins?: number;
  immediate?: boolean;
}): Promise<number> {
  const zoneId = params.zoneId || 'default';
  const prepMins = Number(params.prepTimeMins ?? 15);
  const delayMins = params.immediate ? 0 : Math.max(0, prepMins - AVG_PICKUP_TRAVEL_MINS);
  const targetTs = Date.now() + delayMins * 60_000;

  if (redisClient.zadd) {
    await redisClient.zadd(`dispatch:queue:${zoneId}`, targetTs, params.orderId);
  }
  return targetTs;
}

/**
 * Runs one zone-sharded 5s batch matching pass:
 * 1. Fetches due orders from `dispatch:queue:{zoneId}`.
 * 2. Searches nearby riders via `Redis GEOSEARCH` (`riders:{zoneId}`).
 * 3. Solves greedy min-cost bipartite assignment with atomic `rider:lock:{id}` exclusivity.
 */
export async function runZoneBatchDispatch(
  zoneId: string = 'default',
  radiusKm: number = 5
): Promise<{ matched: Array<{ orderId: string; riderId: string; cost: number }>; unmatched: string[] }> {
  const queueKey = `dispatch:queue:${zoneId}`;
  const dueOrderIds = redisClient.zrangebyscore
    ? await redisClient.zrangebyscore(queueKey, 0, Date.now())
    : [];

  const matched: Array<{ orderId: string; riderId: string; cost: number }> = [];
  const unmatched: string[] = [];
  const usedRidersInBatch = new Set<string>();

  for (const orderId of dueOrderIds) {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        restaurant: { select: { id: true, name: true, latitude: true, longitude: true, avg_preparation_time_mins: true } },
        delivery_address: { select: { latitude: true, longitude: true } },
      },
    });

    if (
      !order ||
      order.delivery_partner_id ||
      !['restaurant_confirmed', 'preparing', 'ready'].includes(order.status)
    ) {
      await redisClient.zrem?.(queueKey, orderId);
      continue;
    }

    const restLat = Number(order.restaurant?.latitude);
    const restLng = Number(order.restaurant?.longitude);
    if (!Number.isFinite(restLat) || !Number.isFinite(restLng)) {
      unmatched.push(orderId);
      continue;
    }

    const candidates = redisClient.geosearch
      ? await redisClient.geosearch(`riders:${zoneId}`, restLng, restLat, radiusKm)
      : [];

    const scored = candidates
      .filter((c) => !usedRidersInBatch.has(c.member))
      .map((c) => {
        const travelMins = computeTravelEtaMinutes(c.distanceKm);
        const foodReadyMins = Number(order.restaurant?.avg_preparation_time_mins || 10);
        const cost = computeMatchCost({
          travelTimeToRestMins: travelMins,
          riderArrivalMins: travelMins,
          foodReadyMins,
          riderIdleMins: 10,
          acceptanceRate: 0.95,
          isStackedMatch: false,
        });
        return { riderId: c.member, distanceKm: c.distanceKm, cost };
      })
      .sort((a, b) => a.cost - b.cost);

    let assignedRiderId: string | null = null;
    let winningCost = 0;

    for (const candidate of scored) {
      const locked = await acquireRiderOfferLock(candidate.riderId, order.id);
      if (!locked) continue;

      try {
        const partner = await prisma.deliveryPartner.findUnique({
          where: { id: candidate.riderId },
          select: { id: true, user_id: true, status: true },
        });
        if (!partner || partner.status !== 'active') {
          await releaseRiderOfferLock(candidate.riderId);
          continue;
        }

        const baseFee = await getBaseDeliveryFee();
        const payout = computeRiderEarning(order.delivery_fee, baseFee);

        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: order.id },
            data: { delivery_partner_id: partner.id },
          });
          await tx.deliveryAssignment.create({
            data: {
              order_id: order.id,
              partner_id: partner.id,
              status: 'accepted',
              pickup_distance_km: candidate.distanceKm,
              earning_amount: payout,
            },
          });
        });

        await setRiderActiveOrder(partner.id, {
          order_id: order.id,
          customer_id: order.customer_id,
          drop_lat: Number(order.delivery_address?.latitude),
          drop_lng: Number(order.delivery_address?.longitude),
        });

        try {
          getIO().to(`delivery_partner_${partner.user_id}`).emit('delivery:assigned', {
            orderId: order.id,
            restaurantName: order.restaurant?.name,
            distanceKm: candidate.distanceKm,
            payout,
          });
        } catch {
          // Socket not initialized in unit tests
        }

        assignedRiderId = partner.id;
        winningCost = candidate.cost;
        usedRidersInBatch.add(partner.id);
        break;
      } catch {
        await releaseRiderOfferLock(candidate.riderId);
      }
    }

    if (assignedRiderId) {
      await redisClient.zrem?.(queueKey, orderId);
      matched.push({ orderId, riderId: assignedRiderId, cost: winningCost });
    } else {
      unmatched.push(orderId);
    }
  }

  return { matched, unmatched };
}
