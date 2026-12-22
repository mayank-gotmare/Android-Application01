import { isKillSwitchEnabled } from '../utils/configCache.js';
/**
 * Priority Load Shedding middleware:
 * Sheds non-critical endpoints (`recommendations`, `analytics`) when peak-load kill-switches
 * are active while keeping core checkout, payment, and tracking paths 100% available.
 */
export function loadSheddingMiddleware(feature) {
    return async (_req, res, next) => {
        try {
            const shedRecs = await isKillSwitchEnabled('SHED_RECOMMENDATIONS');
            if (shedRecs && (feature === 'recommendations' || feature === 'analytics')) {
                res.status(503).json({
                    success: false,
                    error: {
                        code: 'LOAD_SHEDDED',
                        message: 'Non-critical feature temporarily shedded to protect checkout capacity.',
                    },
                });
                return;
            }
        }
        catch {
            // Fail-open so normal traffic is never blocked by config read errors
        }
        next();
    };
}
//# sourceMappingURL=loadShedding.js.map