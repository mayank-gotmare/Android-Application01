import { Router } from 'express';
import { renderPrometheusMetrics } from '../utils/metrics.js';
const router = Router();
router.get('/', (req, res) => {
    const configuredToken = process.env.METRICS_TOKEN?.trim();
    if (configuredToken) {
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (token !== configuredToken) {
            res.status(401).json({
                success: false,
                error: { code: 'UNAUTHORIZED', message: 'Valid metrics bearer token required' },
            });
            return;
        }
    }
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.status(200).send(renderPrometheusMetrics());
});
export default router;
//# sourceMappingURL=metrics.routes.js.map