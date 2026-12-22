import { prisma } from '../utils/prisma.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';

const BLOCKED_TERMS = ['scam', 'fraudulent', 'http://', 'https://', 'whatsapp me', 'free money'];

export interface ModerationResult {
  status: 'PUBLISHED' | 'QUARANTINED';
  reason?: string;
}

/**
 * Async-ready spam/profanity/link moderation filter for customer reviews.
 */
export function moderateReviewContent(reviewText?: string | null): ModerationResult {
  if (!reviewText || !reviewText.trim()) {
    return { status: 'PUBLISHED' };
  }
  const lower = reviewText.trim().toLowerCase();
  for (const term of BLOCKED_TERMS) {
    if (lower.includes(term)) {
      return { status: 'QUARANTINED', reason: `Flagged moderation rule: ${term}` };
    }
  }
  if (/(.)\1{9,}/.test(lower)) {
    return { status: 'QUARANTINED', reason: 'Repeated character spam detected' };
  }
  return { status: 'PUBLISHED' };
}

/**
 * Computes Bayesian weighted rating average so low-count 5.0 stores
 * do not outrank established high-volume 4.6 stores.
 */
export function computeBayesianAverage(params: {
  ratingSum: number;
  ratingCount: number;
  priorCount?: number;
  priorMean?: number;
}): number {
  const C = params.priorCount ?? 10;
  const m = params.priorMean ?? 4.0;
  const count = Math.max(0, Number(params.ratingCount || 0));
  const sum = Math.max(0, Number(params.ratingSum || 0));
  return Number(((C * m + sum) / (C + count)).toFixed(2));
}

export async function publishReviewAndAggregate(params: {
  restaurantId: string;
  ratingId: string;
  restaurantRating: number;
}): Promise<{ avg_rating: number; rating_count: number }> {
  const agg = await prisma.rating.aggregate({
    where: { restaurant_id: params.restaurantId },
    _sum: { restaurant_rating: true },
    _count: { restaurant_rating: true },
  });

  const ratingCount = Number(agg?._count?.restaurant_rating || 1);
  const ratingSum = Number(agg?._sum?.restaurant_rating || params.restaurantRating);
  const bayesianAvg = computeBayesianAverage({ ratingSum, ratingCount });

  await prisma.restaurant.update({
    where: { id: params.restaurantId },
    data: { avg_rating: bayesianAvg, rating_count: ratingCount },
  }).catch(() => undefined);

  await enqueueOutboxEvent(prisma, {
    aggregateType: 'Restaurant',
    aggregateId: params.restaurantId,
    topic: 'review.published',
    payload: {
      ratingId: params.ratingId,
      avgRating: bayesianAvg,
      ratingCount,
    },
  }).catch(() => undefined);

  return { avg_rating: bayesianAvg, rating_count: ratingCount };
}
