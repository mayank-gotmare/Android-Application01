import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'http';
import { assertJwtConfig } from './utils/jwt.js';
import { getAllowedOrigins } from './utils/cors.js';
import { initSocket, isSocketActive } from './socket.js';
import { prisma } from './utils/prisma.js';
import { getRedisMode, isRedisConnected } from './utils/redis.js';
import { getQueueHealth } from './utils/memoryQueue.js';
import { requestLoggerMiddleware } from './utils/logger.js';
import { startRecoverySweeper, isSweeperActive } from './jobs/sweeper.js';
import { startOutboxRelay, isOutboxRelayActive } from './jobs/outboxRelay.js';
import { startPaymentReconciler, isPaymentReconcilerActive } from './jobs/paymentReconciler.js';
import { isFirebaseAdminConfigured } from './services/notification.service.js';
import './jobs/delayQueue.js';
import './jobs/workers.js';
import metricsRoutes from './routes/metrics.routes.js';
import authRoutes from './routes/auth.routes.js';
import restaurantRoutes from './routes/restaurant.routes.js';
import menuRoutes from './routes/menu.routes.js';
import orderRoutes from './routes/order.routes.js';
import adminRoutes from './routes/admin.routes.js';
import deliveryRoutes from './routes/delivery.routes.js';
import onboardingRoutes from './routes/onboarding.routes.js';
import customerRoutes from './routes/customer.routes.js';
import seoRoutes from './routes/seo.routes.js';
import searchRoutes from './routes/search.routes.js';
import passport from './config/passport.js';
import reviewRoutes from './routes/review.routes.js';
import supportRoutes from './routes/support.routes.js';
import analyticsRoutes from './routes/analytics.routes.js';
import aiRoutes from './routes/ai.routes.js';
import profileRoutes from './routes/profile.routes.js';
import paymentRoutes from './routes/payment.routes.js';
import couponRoutes from './routes/coupon.routes.js';
import notificationRoutes from './routes/notification.routes.js';
import cartRoutes from './routes/cart.routes.js';
import callsRoutes from './routes/calls.routes.js';
import eventsRoutes from './routes/events.routes.js';
import { loadSheddingMiddleware } from './middlewares/loadShedding.js';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
dotenv.config();
assertJwtConfig();
const app = express();
app.set('trust proxy', 1);
const httpServer = createServer(app);
const io = initSocket(httpServer);
// Standard Middleware
const allowedOrigins = getAllowedOrigins();
console.log('--- CORS allowedOrigins ---', allowedOrigins);
app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}));
// Webhook MUST be parsed as raw buffer for cryptographic signature validation
import { handleRazorpayWebhook } from './controllers/payment.controller.js';
app.post('/api/payment/webhook', express.raw({ type: 'application/json' }), handleRazorpayWebhook);
app.use(express.json());
app.use(requestLoggerMiddleware);
// Security Middleware
app.use(helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" }
}));
// Health check & Prometheus metrics (unthrottled for monitoring)
app.use('/metrics', metricsRoutes);
app.get('/', (_req, res) => {
    res.json({ message: 'Tastifyy API is running!', version: '2.0.0' });
});
app.get('/health', async (_req, res) => {
    try {
        const dbStart = Date.now();
        await prisma.$queryRaw `SELECT 1`;
        res.status(200).json({
            status: 'healthy',
            database: 'connected',
            dbLatencyMs: Date.now() - dbStart,
            redisMode: getRedisMode(),
            redisConnected: isRedisConnected(),
            queueHealth: getQueueHealth(),
            socketActive: isSocketActive(),
            recoverySweeperActive: isSweeperActive(),
            outboxRelayActive: isOutboxRelayActive(),
            paymentReconcilerActive: isPaymentReconcilerActive(),
            fcmConfigured: isFirebaseAdminConfigured(),
            uptimeSeconds: Math.round(process.uptime()),
            timestamp: new Date().toISOString()
        });
    }
    catch (error) {
        console.error('Health check failed:', error);
        res.status(503).json({
            status: 'unhealthy',
            database: 'disconnected',
            redisMode: getRedisMode(),
            socketActive: isSocketActive(),
            timestamp: new Date().toISOString()
        });
    }
});
// Global Rate Limiting
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // Limit each IP to 1000 requests per 15 minutes (allows rich SPA/mobile browsing)
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: 'Too many requests from this IP. Please wait a few moments and try again.',
        },
    },
});
app.use(limiter);
// Auth Specific Rate Limiting (Stricter)
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 60, // Limit each IP to 60 auth requests per window
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        error: {
            code: 'AUTH_RATE_LIMIT_EXCEEDED',
            message: 'Too many login/auth attempts. Please wait 15 minutes before trying again.',
        },
    },
});
app.use(passport.initialize());
// Routes
app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/onboarding', onboardingRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/customer', customerRoutes);
app.use('/api/seo', seoRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/restaurants', restaurantRoutes);
app.use('/api/menu', menuRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/delivery', deliveryRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/analytics', analyticsRoutes);
app.use('/api/ai', loadSheddingMiddleware('recommendations'), aiRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/coupons', couponRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/calls', callsRoutes);
app.use('/api/events', eventsRoutes);
if (process.env.NODE_ENV !== 'test') {
    startRecoverySweeper();
    startOutboxRelay();
    startPaymentReconciler();
    const PORT = process.env.PORT ? parseInt(process.env.PORT) : 5000;
    httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`🚀 Server running on port ${PORT} (0.0.0.0)`);
    });
}
export default app;
//# sourceMappingURL=index.js.map