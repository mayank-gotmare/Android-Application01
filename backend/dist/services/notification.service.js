import { prisma } from '../utils/prisma.js';
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
const ANDROID_ORDER_CHANNEL_ID = 'tastifyy_orders';
const INVALID_FCM_TOKEN_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
]);
/**
 * Parses `FIREBASE_SERVICE_ACCOUNT_KEY` from raw JSON or base64-encoded JSON
 * and normalizes escaped newlines in `private_key`.
 */
export function parseFirebaseServiceAccount(raw) {
    if (!raw || !raw.trim())
        return null;
    let jsonText = raw.trim();
    if (!jsonText.startsWith('{')) {
        try {
            jsonText = Buffer.from(jsonText, 'base64').toString('utf8').trim();
        }
        catch {
            return null;
        }
    }
    if (!jsonText.startsWith('{'))
        return null;
    try {
        const parsed = JSON.parse(jsonText);
        if (parsed && typeof parsed.private_key === 'string') {
            parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
        }
        return parsed;
    }
    catch {
        return null;
    }
}
export function isFirebaseAdminConfigured() {
    return getApps().length > 0;
}
// Initialize Firebase Admin once
if (!getApps().length && process.env.FIREBASE_SERVICE_ACCOUNT_KEY) {
    const serviceAccount = parseFirebaseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
    if (serviceAccount) {
        try {
            initializeApp({
                credential: cert(serviceAccount)
            });
            console.log('[FCM] Firebase Admin initialized successfully');
        }
        catch (error) {
            console.error('[FCM] Failed to initialize Firebase Admin', error);
        }
    }
    else {
        console.error('[FCM] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY');
    }
}
export async function sendPushNotification(userId, title, body, data) {
    try {
        const user = await prisma.user.findUnique({
            where: { id: userId },
            select: { fcm_token: true }
        });
        if (!user || !user.fcm_token) {
            console.warn(`[FCM-MOCK] Cannot send notification, user ${userId} has no fcm_token.`);
            return false;
        }
        if (getApps().length > 0) {
            await getMessaging().send({
                token: user.fcm_token,
                notification: { title, body },
                data: data || {},
                android: {
                    priority: 'high',
                    notification: {
                        channelId: ANDROID_ORDER_CHANNEL_ID,
                    },
                },
            });
            console.log(`[FCM] Sent real push notification to user ${userId}`);
        }
        else {
            // Local Stub Logging
            console.log(`\n================== FCM PUSH NOTIFICATION ==================`);
            console.log(`To: User ${userId} (Token: ${user.fcm_token})`);
            console.log(`Title: ${title}`);
            console.log(`Body: ${body}`);
            if (data)
                console.log(`Data Payload:`, data);
            console.log(`===========================================================\n`);
        }
        return true;
    }
    catch (error) {
        const errorCode = error?.code || error?.errorInfo?.code;
        if (typeof errorCode === 'string' && INVALID_FCM_TOKEN_CODES.has(errorCode)) {
            await prisma.user.update({
                where: { id: userId },
                data: { fcm_token: null }
            }).catch(() => { });
            console.warn(`[FCM] Cleared stale fcm_token for user ${userId} (${errorCode})`);
        }
        else {
            console.error(`[FCM-ERROR] Failed to send push notification to user ${userId}:`, error);
        }
        return false;
    }
}
import { getIO } from '../socket.js';
export async function createNotification(recipientId, recipientType, type, title, body, data) {
    try {
        const notification = await prisma.notification.create({
            data: {
                recipient_id: recipientId,
                recipient_type: recipientType,
                type,
                title,
                body,
                data: data || null,
                is_read: false
            }
        });
        try {
            getIO().to(`${recipientType}_${recipientId}`).emit('notification:new', notification);
        }
        catch (e) {
            console.error('[Notification] Failed to emit socket event', e);
        }
        return notification;
    }
    catch (e) {
        console.error('[Notification] Failed to create DB notification', e);
        return null;
    }
}
import { redisClient } from '../utils/redis.js';
const NOTIF_DEDUPE_TTL_SECONDS = 86400; // 24 hours
/**
 * Checks whether `now` (in HH:MM 24h format) falls inside `[startHHMM, endHHMM]`,
 * supporting overnight ranges like `22:00` to `07:00`.
 */
export function isWithinQuietHours(startHHMM, endHHMM, now = new Date()) {
    if (!startHHMM || !endHHMM)
        return false;
    const parseMins = (hhmm) => {
        const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
        if (!m)
            return null;
        const h = Number(m[1]);
        const min = Number(m[2]);
        if (h > 23 || min > 59)
            return null;
        return h * 60 + min;
    };
    const start = parseMins(startHHMM);
    const end = parseMins(endHHMM);
    if (start === null || end === null || start === end)
        return false;
    const cur = now.getHours() * 60 + now.getMinutes();
    if (start < end) {
        return cur >= start && cur < end;
    }
    return cur >= start || cur < end;
}
export async function claimNotificationChannel(eventId, channel) {
    if (!eventId)
        return true;
    const key = `notif:dedupe:${eventId}:${channel}`;
    const existing = await redisClient.get(key);
    if (existing)
        return false;
    await redisClient.setex(key, NOTIF_DEDUPE_TTL_SECONDS, '1');
    return true;
}
/**
 * Dispatches notifications with priority separation, user preference & quiet-hour checks,
 * Redis event deduplication, and automatic Push -> SMS fallback on transactional alerts.
 */
export async function dispatchNotificationWithFallback(input) {
    const { userId, userRole, eventId, priority = 'transactional', title, body, data, smsFallback } = input;
    let prefs = null;
    if (typeof prisma.userNotificationPreference?.findUnique === 'function') {
        prefs = await Promise.resolve(prisma.userNotificationPreference.findUnique({ where: { user_id: userId } })).catch(() => null);
    }
    if (priority === 'marketing') {
        if (prefs && prefs.marketing_enabled === false) {
            return { delivered: false, channel: 'none', skippedReason: 'marketing_opted_out' };
        }
        if (prefs && isWithinQuietHours(prefs.quiet_hours_start, prefs.quiet_hours_end)) {
            return { delivered: false, channel: 'none', skippedReason: 'quiet_hours' };
        }
    }
    const pushEnabled = prefs ? prefs.push_enabled !== false : true;
    if (pushEnabled) {
        const canSendPush = await claimNotificationChannel(eventId, 'push');
        if (!canSendPush) {
            return { delivered: false, channel: 'deduped', skippedReason: 'duplicate_event' };
        }
        const pushOk = await sendPushNotification(userId, title, body, data ? Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v)])) : undefined);
        if (pushOk) {
            return { delivered: true, channel: 'push' };
        }
    }
    // Transactional Push -> SMS fallback when FCM fails or token is missing
    const smsEnabled = prefs ? prefs.sms_enabled !== false : true;
    if (priority === 'transactional' && smsEnabled) {
        const canSendSms = await claimNotificationChannel(eventId, 'sms');
        if (!canSendSms) {
            return { delivered: false, channel: 'deduped', skippedReason: 'duplicate_event' };
        }
        const user = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
        if (user?.phone) {
            if (smsFallback) {
                const smsOk = await smsFallback(user.phone, `${title}: ${body}`);
                if (smsOk)
                    return { delivered: true, channel: 'sms_fallback' };
            }
            else {
                console.log(`[SMS-FALLBACK] Transactional fallback to ${user.phone}: ${title} - ${body}`);
                return { delivered: true, channel: 'sms_fallback' };
            }
        }
    }
    await createNotification(userId, userRole, 'system', title, body, data);
    return { delivered: true, channel: 'in_app_db' };
}
//# sourceMappingURL=notification.service.js.map