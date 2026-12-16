import { redisClient } from '../utils/redis.js';

export interface FraudCheckInput {
  userId: string;
  deviceId?: string | null;
  ip?: string | null;
  paymentMethod?: string;
  couponCode?: string | null;
  orderTotal?: number;
}

export interface FraudCheckResult {
  riskScore: number;
  disableCod: boolean;
  blockCoupon: boolean;
  reasons: string[];
  latencyMs: number;
}

/**
 * Real-time Redis-backed fraud scorer (< 50 ms budget).
 * Evaluates checkout velocity, multi-account device coupon reuse, and COD abuse risk.
 */
export async function scoreCheckoutRisk(input: FraudCheckInput): Promise<FraudCheckResult> {
  const t0 = Date.now();
  let riskScore = 0;
  const reasons: string[] = [];
  let blockCoupon = false;

  const userVelKey = `fraud:vel:user:${input.userId}`;
  const velCount = redisClient.incr ? await redisClient.incr(userVelKey) : 1;
  if (velCount === 1 && redisClient.expire) {
    await redisClient.expire(userVelKey, 300);
  }
  if (velCount > 10) {
    riskScore += 45;
    reasons.push('High checkout velocity');
  }

  if (input.couponCode && input.deviceId) {
    const devCouponKey = `fraud:coupon:dev:${String(input.couponCode).trim().toUpperCase()}:${input.deviceId}`;
    const existingUser = await redisClient.get(devCouponKey);
    if (existingUser && existingUser !== input.userId) {
      riskScore += 50;
      blockCoupon = true;
      reasons.push('Multi-account coupon reuse on same device');
    } else if (!existingUser) {
      await redisClient.setex(devCouponKey, 86400 * 7, input.userId);
    }
  }

  if (input.paymentMethod === 'cod' && Number(input.orderTotal || 0) >= 3000) {
    riskScore += 30;
    reasons.push('High-value COD order');
  }

  const disableCod = riskScore >= 70;
  return {
    riskScore: Math.min(100, riskScore),
    disableCod,
    blockCoupon,
    reasons,
    latencyMs: Date.now() - t0,
  };
}
