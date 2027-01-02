import { Router } from 'express';
import { register, login, me, logout, refresh, sendOtp, verifyOtp, googleLogin, deleteAccount } from '../controllers/auth.controller.js';
const router = Router();
import { authenticate } from '../middlewares/auth.js';
import multer from 'multer';
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});
router.post('/register', upload.single('profile_photo'), register);
router.post('/login', login);
router.post('/google', googleLogin);
router.post('/otp/send', sendOtp);
router.post('/otp/verify', verifyOtp);
router.post('/refresh', refresh);
router.get('/me', authenticate, me);
router.post('/logout', logout);
router.delete('/account', authenticate, deleteAccount);
// FCM Token Registration
router.post('/fcm-token', authenticate, async (req, res) => {
    const rawToken = req.body?.token;
    const token = typeof rawToken === 'string' ? rawToken.trim() : '';
    const user = req.user;
    if (!token || token.length > 4096) {
        res.status(400).json({ success: false, error: { code: 'INVALID_INPUT', message: 'Valid FCM token is required' } });
        return;
    }
    try {
        const { prisma } = await import('../utils/prisma.js');
        await prisma.user.update({
            where: { id: user.id },
            data: { fcm_token: token }
        });
        res.json({ success: true, message: 'FCM Token saved successfully' });
    }
    catch (error) {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to save FCM token' } });
    }
});
// Clear FCM Token on logout so shared devices stop receiving prior user notifications
router.delete('/fcm-token', authenticate, async (req, res) => {
    const user = req.user;
    try {
        const { prisma } = await import('../utils/prisma.js');
        await prisma.user.update({
            where: { id: user.id },
            data: { fcm_token: null }
        });
        res.json({ success: true, message: 'FCM Token cleared successfully' });
    }
    catch {
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to clear FCM token' } });
    }
});
export default router;
//# sourceMappingURL=auth.routes.js.map