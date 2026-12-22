import { Router } from 'express';
import { authenticate } from '../middlewares/auth.js';
import { prisma } from '../utils/prisma.js';
const router = Router();
router.use(authenticate);
function recipientType(role) {
    return role === 'restaurant_partner' || role === 'delivery_partner' || role === 'admin' ? role : 'customer';
}
router.get('/', async (req, res) => {
    const user = req.user;
    try {
        const notifications = await prisma.notification.findMany({
            where: { recipient_id: user.id, recipient_type: recipientType(user.role) },
            orderBy: { created_at: 'desc' },
            take: 50,
        });
        res.json({ success: true, data: notifications });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to fetch notifications' } });
    }
});
router.get('/preferences', async (req, res) => {
    const user = req.user;
    try {
        const pref = await prisma.userNotificationPreference.findUnique({ where: { user_id: user.id } });
        res.json({
            success: true,
            data: pref || {
                user_id: user.id,
                push_enabled: true,
                sms_enabled: true,
                marketing_enabled: true,
                quiet_hours_start: null,
                quiet_hours_end: null,
            },
        });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to load preferences' } });
    }
});
router.put('/preferences', async (req, res) => {
    const user = req.user;
    const { push_enabled, sms_enabled, marketing_enabled, quiet_hours_start, quiet_hours_end } = req.body || {};
    try {
        const saved = await prisma.userNotificationPreference.upsert({
            where: { user_id: user.id },
            create: {
                user_id: user.id,
                push_enabled: push_enabled !== undefined ? Boolean(push_enabled) : true,
                sms_enabled: sms_enabled !== undefined ? Boolean(sms_enabled) : true,
                marketing_enabled: marketing_enabled !== undefined ? Boolean(marketing_enabled) : true,
                quiet_hours_start: quiet_hours_start ? String(quiet_hours_start).slice(0, 5) : null,
                quiet_hours_end: quiet_hours_end ? String(quiet_hours_end).slice(0, 5) : null,
            },
            update: {
                ...(push_enabled !== undefined ? { push_enabled: Boolean(push_enabled) } : {}),
                ...(sms_enabled !== undefined ? { sms_enabled: Boolean(sms_enabled) } : {}),
                ...(marketing_enabled !== undefined ? { marketing_enabled: Boolean(marketing_enabled) } : {}),
                ...(quiet_hours_start !== undefined ? { quiet_hours_start: quiet_hours_start ? String(quiet_hours_start).slice(0, 5) : null } : {}),
                ...(quiet_hours_end !== undefined ? { quiet_hours_end: quiet_hours_end ? String(quiet_hours_end).slice(0, 5) : null } : {}),
            },
        });
        res.json({ success: true, data: saved });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to save preferences' } });
    }
});
router.patch('/read-all', async (req, res) => {
    const user = req.user;
    try {
        await prisma.notification.updateMany({
            where: { recipient_id: user.id, recipient_type: recipientType(user.role), is_read: false },
            data: { is_read: true },
        });
        res.json({ success: true });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update notifications' } });
    }
});
router.patch('/:id/read', async (req, res) => {
    const user = req.user;
    try {
        const notification = await prisma.notification.updateMany({
            where: { id: req.params.id, recipient_id: user.id, recipient_type: recipientType(user.role) },
            data: { is_read: true },
        });
        if (!notification.count) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Notification not found' } });
            return;
        }
        res.json({ success: true });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to update notification' } });
    }
});
export default router;
//# sourceMappingURL=notification.routes.js.map