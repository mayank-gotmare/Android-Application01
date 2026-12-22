import { Router } from 'express';
import type { Request, Response } from 'express';
import { optionalAuthenticate } from '../middlewares/auth.js';
import { loadSheddingMiddleware } from '../middlewares/loadShedding.js';
import { redisClient } from '../utils/redis.js';

const router = Router();

export function assignExperimentVariant(userIdOrSession: string): 'control' | 'ltr_personalized' {
  let hash = 0;
  for (let i = 0; i < userIdOrSession.length; i++) {
    hash = (hash * 31 + userIdOrSession.charCodeAt(i)) >>> 0;
  }
  return hash % 2 === 0 ? 'control' : 'ltr_personalized';
}

// POST /api/events/track — capture impression/click/order events for A/B experiment telemetry
router.post('/track', loadSheddingMiddleware('analytics'), optionalAuthenticate, async (req: Request, res: Response) => {
  const user = req.user as any;
  const { event_type, restaurant_id, item_id, variant, session_id } = req.body || {};

  if (!event_type || !['impression', 'click', 'add_to_cart', 'order'].includes(String(event_type))) {
    res.status(400).json({
      success: false,
      error: { code: 'VALIDATION_ERROR', message: 'Valid event_type (impression|click|add_to_cart|order) is required' },
    });
    return;
  }

  const resolvedVariant =
    variant === 'control' || variant === 'ltr_personalized'
      ? variant
      : assignExperimentVariant(String(user?.id || session_id || 'anon'));

  const metricKey = `ab:metrics:${resolvedVariant}:${event_type}`;
  const count = redisClient.incr ? await redisClient.incr(metricKey) : 1;

  res.status(202).json({
    success: true,
    data: {
      recorded: true,
      event_type,
      variant: resolvedVariant,
      restaurant_id: restaurant_id || null,
      item_id: item_id || null,
      count,
    },
  });
});

// GET /api/events/ab-summary — read A/B experiment conversion counters
router.get('/ab-summary', async (_req: Request, res: Response) => {
  const events = ['impression', 'click', 'add_to_cart', 'order'];
  const summary: Record<string, Record<string, number>> = { control: {}, ltr_personalized: {} };

  for (const v of ['control', 'ltr_personalized'] as const) {
    for (const ev of events) {
      summary[v][ev] = Number((await redisClient.get(`ab:metrics:${v}:${ev}`)) || 0);
    }
  }

  res.json({ success: true, data: summary });
});

export default router;
