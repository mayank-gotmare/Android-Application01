import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from '../utils/prisma.js';
import { supabase, createSupabaseAuthClient } from '../utils/supabase.js';
import { smsQueue } from '../jobs/queues.js';
import { redisClient } from '../utils/redis.js';
import { ACCESS_TOKEN_EXPIRY_SECONDS, REFRESH_TOKEN_EXPIRY_SECONDS, generateRefreshToken, hashOtp, hashRefreshToken, isConstantTimeEqual, revokeToken, signAuthToken, } from '../utils/jwt.js';
import { logger, setLogContext } from '../utils/logger.js';
import { incAuthMetric } from '../utils/metrics.js';
import { enqueueOutboxEvent } from '../utils/outbox.js';
import { getPublicUrl, uploadFile, deleteFile, validateFile, generateFilename } from '../services/storage.service.js';
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const SELF_REGISTER_ROLES = new Set(['customer', 'restaurant_partner', 'delivery_partner']);
const OTP_LOCKOUT_SECONDS = 15 * 60; // 15 minutes
const OTP_MAX_ATTEMPTS = 5;
const ROLE_LABELS = {
    customer: 'Customer',
    restaurant_partner: 'Restaurant Partner',
    delivery_partner: 'Delivery Partner',
    admin: 'Admin',
};
const formatRoleLabel = (role) => ROLE_LABELS[role] || role;
// Prevent concurrent verification race conditions
const verificationLocks = new Set();
const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const normalizePhone = (value) => String(value || '').trim();
const generateSecureOtp = () => crypto.randomInt(100000, 1000000).toString();
const generateRandomPassword = () => `${crypto.randomBytes(24).toString('hex')}A1!`;
const extractDeviceId = (req) => {
    const headerId = typeof req?.headers?.['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
    const bodyId = typeof req?.body?.device_id === 'string' ? req.body.device_id.trim() : '';
    return (headerId || bodyId || 'web-default').slice(0, 128);
};
const cleanupOrphanSupabaseUser = async (userId) => {
    if (!userId)
        return;
    try {
        const deleteUser = supabase.auth.admin?.deleteUser;
        if (typeof deleteUser === 'function') {
            await deleteUser(userId);
        }
    }
    catch (cleanupErr) {
        console.warn('[Auth] Failed to roll back Supabase user after registration error:', cleanupErr);
    }
};
const buildSessionResponse = async (user, req) => {
    const token = signAuthToken(user, ACCESS_TOKEN_EXPIRY_SECONDS);
    const refreshToken = generateRefreshToken();
    const tokenHash = hashRefreshToken(refreshToken);
    const deviceId = extractDeviceId(req);
    const userAgent = typeof req?.headers?.['user-agent'] === 'string'
        ? req.headers['user-agent'].slice(0, 255)
        : null;
    if (typeof prisma.refreshToken?.create === 'function') {
        try {
            await prisma.refreshToken.create({
                data: {
                    user_id: user.id,
                    token_hash: tokenHash,
                    device_id: deviceId,
                    user_agent: userAgent,
                    expires_at: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_SECONDS * 1000),
                },
            });
        }
        catch (err) {
            logger.warn('refresh_token_persist_failed', { userId: user.id, message: err?.message });
        }
    }
    setLogContext({ userId: user.id });
    incAuthMetric('session', 'issued');
    return {
        success: true,
        user: { ...user, profile_photo_url: getPublicUrl(user.profile_photo_url) },
        session: {
            access_token: token,
            refresh_token: refreshToken,
            token_type: 'bearer',
            expires_in: ACCESS_TOKEN_EXPIRY_SECONDS,
            refresh_expires_in: REFRESH_TOKEN_EXPIRY_SECONDS,
            user: { id: user.id, phone: user.phone, email: user.email },
        },
    };
};
export const sendOtp = async (req, res) => {
    const phone = normalizePhone(req.body?.phone); // Ignore client-provided role
    if (!phone) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Phone number is required' } });
        return;
    }
    try {
        // Rate limit: check lockout and per-phone cooldown first
        const locked = await redisClient.get(`otp_lock:${phone}`);
        if (locked) {
            incAuthMetric('otp_send', 'locked');
            res.status(429).json({
                success: false,
                error: { code: 'OTP_LOCKED', message: 'Too many failed OTP attempts. Please try again in 15 minutes.' },
            });
            return;
        }
        const cooldown = await redisClient.get(`otp_cooldown:${phone}`);
        if (cooldown) {
            incAuthMetric('otp_send', 'cooldown');
            res.status(429).json({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Please wait before requesting another OTP' } });
            return;
        }
        // Multi-dimensional anti-pumping throttle (per IP and per device)
        const clientIp = req.ip || 'unknown';
        const deviceId = extractDeviceId(req);
        if (typeof redisClient.incr === 'function') {
            const ipCount = await redisClient.incr(`otp_ip:${clientIp}`);
            if (ipCount === 1)
                await redisClient.expire?.(`otp_ip:${clientIp}`, 900);
            if (ipCount > 25) {
                incAuthMetric('otp_send', 'ip_throttled');
                res.status(429).json({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many OTP requests from this network. Please try later.' } });
                return;
            }
            if (deviceId !== 'web-default') {
                const devCount = await redisClient.incr(`otp_dev:${deviceId}`);
                if (devCount === 1)
                    await redisClient.expire?.(`otp_dev:${deviceId}`, 900);
                if (devCount > 10) {
                    incAuthMetric('otp_send', 'device_throttled');
                    res.status(429).json({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many OTP requests from this device. Please try later.' } });
                    return;
                }
            }
        }
        // Role Isolation: Prevent non-customers from using this endpoint
        const existingUser = await prisma.user.findFirst({ where: { phone } });
        if (existingUser && existingUser.role !== 'customer') {
            res.status(409).json({
                success: false,
                error: {
                    code: 'PHONE_ALREADY_REGISTERED',
                    message: 'This phone number belongs to another account type. Please login via the appropriate portal.',
                },
            });
            return;
        }
        const otp = generateSecureOtp();
        const otpHash = hashOtp(otp, phone);
        // Store hashed OTP in Redis with 5 minute TTL (300 seconds) and attempts = 0
        await redisClient.setex(`otp:${phone}`, 300, JSON.stringify({ otp_hash: otpHash, role: 'customer', attempts: 0 }));
        await redisClient.setex(`otp_cooldown:${phone}`, 30, '1');
        incAuthMetric('otp_send', 'sent');
        if (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV !== 'test') {
            console.log(`[DEV ONLY] Generated OTP for ${phone}: ${otp}`);
        }
        await smsQueue.add('send-auth-otp', { type: 'auth', phone, otp, role: 'customer' }, { attempts: 3, backoff: { type: 'exponential', delay: 2000 } });
        res.json({ success: true, message: 'OTP sent successfully' });
    }
    catch (error) {
        console.error('Send OTP Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    }
};
export const verifyOtp = async (req, res) => {
    const phone = normalizePhone(req.body?.phone);
    const otp = String(req.body?.otp || '').trim();
    if (!phone || !otp) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Phone and OTP are required' } });
        return;
    }
    if (!/^\d{6}$/.test(otp)) {
        res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid OTP format' } });
        return;
    }
    if (verificationLocks.has(phone)) {
        res.status(409).json({ success: false, error: { code: 'CONCURRENT_REQUEST', message: 'Please wait — your OTP is being verified.' } });
        return;
    }
    verificationLocks.add(phone);
    try {
        const raw = await redisClient.get(`otp:${phone}`);
        if (!raw) {
            res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid or expired OTP' } });
            return;
        }
        let record;
        try {
            record = JSON.parse(raw);
        }
        catch {
            await redisClient.del(`otp:${phone}`);
            res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid or expired OTP' } });
            return;
        }
        const attempts = Number(record.attempts || 0);
        if (attempts >= OTP_MAX_ATTEMPTS) {
            await redisClient.del(`otp:${phone}`);
            await redisClient.setex(`otp_lock:${phone}`, OTP_LOCKOUT_SECONDS, '1');
            incAuthMetric('otp_verify', 'locked');
            res.status(403).json({
                success: false,
                error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many invalid attempts. Please wait 15 minutes and request a new OTP.' },
            });
            return;
        }
        const actualHash = hashOtp(otp, phone);
        if (!record.otp_hash || !isConstantTimeEqual(String(record.otp_hash), actualHash)) {
            const nextAttempts = attempts + 1;
            if (nextAttempts >= OTP_MAX_ATTEMPTS) {
                await redisClient.del(`otp:${phone}`);
                await redisClient.setex(`otp_lock:${phone}`, OTP_LOCKOUT_SECONDS, '1');
                incAuthMetric('otp_verify', 'locked');
                res.status(403).json({
                    success: false,
                    error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many invalid attempts. Please wait 15 minutes and request a new OTP.' },
                });
                return;
            }
            const nextRecord = { ...record, attempts: nextAttempts };
            await redisClient.setex(`otp:${phone}`, 300, JSON.stringify(nextRecord));
            incAuthMetric('otp_verify', 'invalid');
            res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid OTP' } });
            return;
        }
        // OTP is valid; consume immediately
        await redisClient.del(`otp:${phone}`);
        incAuthMetric('otp_verify', 'success');
        const role = 'customer';
        let dbUser = await prisma.user.findFirst({ where: { phone } });
        if (!dbUser) {
            const sanitizedLocalPart = phone.replace(/[^a-zA-Z0-9]/g, '') || crypto.randomUUID();
            const dummyEmail = `${sanitizedLocalPart}@tastifyy.app`;
            const dummyPassword = generateRandomPassword();
            const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
                email: dummyEmail,
                phone,
                password: dummyPassword,
                email_confirm: true,
                phone_confirm: true,
            });
            if (adminError || !adminData?.user) {
                console.error('Supabase create user error:', adminError);
                res.status(500).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Failed to create user in identity provider' } });
                return;
            }
            try {
                dbUser = await prisma.user.create({
                    data: {
                        id: adminData.user.id,
                        phone,
                        email: dummyEmail,
                        name: 'Tastifyy User',
                        role: role,
                    },
                });
            }
            catch (dbErr) {
                await cleanupOrphanSupabaseUser(adminData.user.id);
                throw dbErr;
            }
        }
        if (dbUser.role !== 'customer') {
            res.status(403).json({
                success: false,
                error: {
                    code: 'ROLE_MISMATCH',
                    message: `This phone number belongs to a ${formatRoleLabel(dbUser.role)} account. Please sign in via the ${formatRoleLabel(dbUser.role)} portal.`,
                },
            });
            return;
        }
        if (!dbUser.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' } });
            return;
        }
        res.json(await buildSessionResponse(dbUser, req));
    }
    catch (error) {
        console.error('Verify OTP Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error during verification' } });
    }
    finally {
        verificationLocks.delete(phone);
    }
};
export const register = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const phone = normalizePhone(req.body?.phone);
    const name = String(req.body?.name || '').trim();
    const { password, role, dob, address_line, city, state, pincode } = req.body;
    const file = req.file;
    if (!email || !password || !phone || !name || !role) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Email, password, phone, name, and role are required' } });
        return;
    }
    // Block self-registration of admin accounts and invalid roles
    if (role === 'admin') {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin accounts cannot be self-registered' } });
        return;
    }
    if (!SELF_REGISTER_ROLES.has(role)) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid role specified for registration' } });
        return;
    }
    if (file) {
        const validation = validateFile(file.buffer, file.mimetype, file.size);
        if (!validation.valid) {
            res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: validation.error } });
            return;
        }
    }
    let createdSupabaseUserId = null;
    try {
        // Reject duplicates in application DB BEFORE touching Supabase Auth
        const existingDbUser = await prisma.user.findFirst({
            where: { OR: [{ email }, { phone }] },
            select: { id: true },
        });
        if (existingDbUser) {
            res.status(409).json({
                success: false,
                error: { code: 'DUPLICATE', message: 'A user with this phone or email already exists' },
            });
            return;
        }
        const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
        });
        if (adminError) {
            if (adminError.code === 'email_exists' || adminError.message?.includes('already been registered')) {
                res.status(409).json({
                    success: false,
                    error: {
                        code: 'ACCOUNT_EXISTS',
                        message: 'An account with this email already exists. Please sign in instead.',
                    },
                });
                return;
            }
            res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: adminError.message } });
            return;
        }
        if (!adminData?.user) {
            res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Failed to create user in identity provider' } });
            return;
        }
        createdSupabaseUserId = adminData.user.id;
        const authClient = typeof createSupabaseAuthClient === 'function' ? createSupabaseAuthClient() : supabase;
        const { data: authData, error: authError } = await authClient.auth.signInWithPassword({ email, password });
        if (authError || !authData.session || !authData.user) {
            await cleanupOrphanSupabaseUser(createdSupabaseUserId);
            res.status(500).json({ success: false, error: { code: 'SESSION_ERROR', message: 'User created but failed to generate session.' } });
            return;
        }
        let profile_photo_url = null;
        if (file) {
            const filename = generateFilename(file.originalname, 'profile');
            const uploadRes = await uploadFile(authData.user.id, 'profile', filename, file.buffer, file.mimetype);
            profile_photo_url = uploadRes.path;
        }
        const parsedDob = dob ? new Date(dob) : null;
        const user = await prisma.user.create({
            data: {
                id: authData.user.id,
                email,
                phone,
                name,
                role,
                dob: parsedDob,
                profile_photo_url,
            },
        });
        // DB record persisted — Supabase user is no longer an orphan
        createdSupabaseUserId = null;
        if (address_line && city && state && pincode) {
            await prisma.address.create({
                data: {
                    user_id: user.id,
                    label: 'home',
                    address_line,
                    city,
                    state,
                    pincode,
                    latitude: 0,
                    longitude: 0,
                    is_default: true,
                },
            });
        }
        res.status(201).json(await buildSessionResponse(user, req));
    }
    catch (error) {
        await cleanupOrphanSupabaseUser(createdSupabaseUserId);
        console.error('Registration Error:', error);
        if (error.code === 'P2002') {
            res.status(409).json({ success: false, error: { code: 'DUPLICATE', message: 'A user with this phone or email already exists' } });
            return;
        }
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error during registration' } });
    }
};
export const login = async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const { password, role } = req.body;
    if (!email || !password) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Email and password are required' } });
        return;
    }
    try {
        const authClient = typeof createSupabaseAuthClient === 'function' ? createSupabaseAuthClient() : supabase;
        const { data: authData, error: authError } = await authClient.auth.signInWithPassword({ email, password });
        if (authError) {
            res.status(401).json({ success: false, error: { code: 'AUTH_FAILED', message: 'Invalid email or password' } });
            return;
        }
        if (!authData.user || !authData.session) {
            res.status(500).json({ success: false, error: { code: 'SESSION_ERROR', message: 'Failed to retrieve session' } });
            return;
        }
        const user = await prisma.user.findUnique({ where: { id: authData.user.id } });
        if (!user) {
            res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'User profile not found' } });
            return;
        }
        const requestedLoginRole = String(role || '').trim();
        if (user.role === 'admin' && requestedLoginRole !== 'admin') {
            res.status(403).json({
                success: false,
                error: {
                    code: 'ROLE_MISMATCH',
                    message: 'Admin accounts must sign in through the dedicated Admin portal.',
                },
            });
            return;
        }
        if (requestedLoginRole && user.role !== requestedLoginRole) {
            res.status(403).json({
                success: false,
                error: {
                    code: 'ROLE_MISMATCH',
                    message: `This account is registered as ${formatRoleLabel(user.role)}. Switch to the ${formatRoleLabel(user.role)} portal or sign in with a different email.`,
                },
            });
            return;
        }
        if (!user.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Your account has been suspended. Contact support.' } });
            return;
        }
        res.json(await buildSessionResponse(user, req));
    }
    catch (error) {
        console.error('Login Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error during login' } });
    }
};
// GET /auth/me — validate session and return full user profile + role
export const me = async (req, res) => {
    const user = req.user;
    if (user && user.profile_photo_url) {
        user.profile_photo_url = getPublicUrl(user.profile_photo_url);
    }
    res.json({ success: true, user });
};
// POST /auth/refresh — rotate refresh token and issue a fresh 15m access JWT
export const refresh = async (req, res) => {
    const rawRefreshToken = typeof req.body?.refresh_token === 'string' ? req.body.refresh_token.trim() : '';
    if (!rawRefreshToken) {
        res.status(400).json({
            success: false,
            error: { code: 'VALIDATION_ERROR', message: 'refresh_token is required' },
        });
        return;
    }
    try {
        const tokenHash = hashRefreshToken(rawRefreshToken);
        const existing = await prisma.refreshToken.findUnique({
            where: { token_hash: tokenHash },
            include: { user: true },
        });
        if (!existing) {
            incAuthMetric('token_refresh', 'invalid');
            res.status(401).json({
                success: false,
                error: { code: 'INVALID_REFRESH_TOKEN', message: 'Invalid refresh token' },
            });
            return;
        }
        // Reuse detection: if an already-rotated/revoked token is replayed, revoke all user sessions
        if (existing.revoked_at !== null) {
            await prisma.refreshToken.updateMany({
                where: { user_id: existing.user_id, revoked_at: null },
                data: { revoked_at: new Date() },
            });
            incAuthMetric('token_refresh', 'reuse_detected');
            logger.warn('refresh_token_reuse_detected', { userId: existing.user_id, tokenId: existing.id });
            res.status(401).json({
                success: false,
                error: { code: 'TOKEN_REUSE_DETECTED', message: 'Session compromised. Please sign in again.' },
            });
            return;
        }
        if (new Date(existing.expires_at) <= new Date()) {
            incAuthMetric('token_refresh', 'expired');
            res.status(401).json({
                success: false,
                error: { code: 'REFRESH_TOKEN_EXPIRED', message: 'Refresh token expired. Please sign in again.' },
            });
            return;
        }
        if (!existing.user || !existing.user.is_active) {
            res.status(403).json({
                success: false,
                error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' },
            });
            return;
        }
        const nextRefreshToken = generateRefreshToken();
        const nextTokenHash = hashRefreshToken(nextRefreshToken);
        const nextId = crypto.randomUUID();
        const deviceId = extractDeviceId(req);
        const userAgent = typeof req.headers['user-agent'] === 'string'
            ? req.headers['user-agent'].slice(0, 255)
            : existing.user_agent;
        const rotated = await prisma.$transaction(async (tx) => {
            const revoked = await tx.refreshToken.updateMany({
                where: { id: existing.id, revoked_at: null },
                data: { revoked_at: new Date(), replaced_by: nextId },
            });
            if (revoked.count !== 1) {
                return false;
            }
            await tx.refreshToken.create({
                data: {
                    id: nextId,
                    user_id: existing.user_id,
                    token_hash: nextTokenHash,
                    device_id: deviceId,
                    user_agent: userAgent,
                    expires_at: new Date(Date.now() + REFRESH_TOKEN_EXPIRY_SECONDS * 1000),
                },
            });
            await enqueueOutboxEvent(tx, {
                aggregateType: 'User',
                aggregateId: existing.user_id,
                topic: 'user.token_refreshed',
                payload: { deviceId },
            });
            return true;
        });
        if (!rotated) {
            await prisma.refreshToken.updateMany({
                where: { user_id: existing.user_id, revoked_at: null },
                data: { revoked_at: new Date() },
            });
            incAuthMetric('token_refresh', 'reuse_detected');
            res.status(401).json({
                success: false,
                error: { code: 'TOKEN_REUSE_DETECTED', message: 'Session compromised. Please sign in again.' },
            });
            return;
        }
        const accessToken = signAuthToken(existing.user, ACCESS_TOKEN_EXPIRY_SECONDS);
        incAuthMetric('token_refresh', 'success');
        setLogContext({ userId: existing.user.id });
        res.json({
            success: true,
            user: { ...existing.user, profile_photo_url: getPublicUrl(existing.user.profile_photo_url) },
            session: {
                access_token: accessToken,
                refresh_token: nextRefreshToken,
                token_type: 'bearer',
                expires_in: ACCESS_TOKEN_EXPIRY_SECONDS,
                refresh_expires_in: REFRESH_TOKEN_EXPIRY_SECONDS,
                user: { id: existing.user.id, phone: existing.user.phone, email: existing.user.email },
            },
        });
    }
    catch (error) {
        logger.error('refresh_token_error', { message: error?.message });
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Failed to refresh session' } });
    }
};
// POST /auth/logout — revoke current JWT jti/hash and refresh token(s)
export const logout = async (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.slice(7).trim();
        if (token) {
            try {
                await revokeToken(token);
            }
            catch (err) {
                console.warn('[Auth] Token revocation failed during logout:', err);
            }
        }
    }
    const rawRefresh = typeof req.body?.refresh_token === 'string' ? req.body.refresh_token.trim() : '';
    if (rawRefresh && typeof prisma.refreshToken?.updateMany === 'function') {
        try {
            await prisma.refreshToken.updateMany({
                where: { token_hash: hashRefreshToken(rawRefresh), revoked_at: null },
                data: { revoked_at: new Date() },
            });
        }
        catch (err) {
            console.warn('[Auth] Refresh token revocation failed during logout:', err);
        }
    }
    res.json({ success: true, message: 'Logged out successfully' });
};
// DELETE /auth/account — self-service PII erasure & deactivation for Play Store compliance
export const deleteAccount = async (req, res) => {
    const user = req.user;
    if (!user?.id) {
        res.status(401).json({ success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
        return;
    }
    if (user.role === 'admin') {
        res.status(403).json({
            success: false,
            error: { code: 'FORBIDDEN', message: 'Administrator accounts cannot be self-deleted.' },
        });
        return;
    }
    try {
        const activeOrdersCount = await prisma.order.count({
            where: {
                customer_id: user.id,
                status: { in: ['pending', 'restaurant_confirmed', 'preparing', 'ready', 'out_for_delivery'] },
            },
        });
        if (activeOrdersCount > 0) {
            res.status(409).json({
                success: false,
                error: {
                    code: 'ACTIVE_ORDERS_EXIST',
                    message: 'Please wait for active orders to finish or cancel them before deleting your account.',
                },
            });
            return;
        }
        const existing = await prisma.user.findUnique({
            where: { id: user.id },
            select: { profile_photo_url: true },
        });
        const deletedPhone = `del_${String(user.id).replace(/-/g, '').slice(0, 11)}`;
        await prisma.$transaction(async (tx) => {
            await tx.address.updateMany({
                where: { user_id: user.id, is_deleted: false },
                data: { is_deleted: true, is_default: false },
            });
            await tx.userFavorite.deleteMany({ where: { user_id: user.id } });
            await tx.refreshToken.updateMany({
                where: { user_id: user.id, revoked_at: null },
                data: { revoked_at: new Date() },
            });
            await tx.user.update({
                where: { id: user.id },
                data: {
                    is_active: false,
                    name: 'Deleted User',
                    email: null,
                    phone: deletedPhone,
                    profile_photo_url: null,
                    dob: null,
                    fcm_token: null,
                },
            });
        });
        if (existing?.profile_photo_url) {
            await deleteFile(existing.profile_photo_url).catch(() => undefined);
        }
        try {
            const deleteSupaUser = supabase.auth.admin?.deleteUser;
            if (typeof deleteSupaUser === 'function') {
                await deleteSupaUser(user.id);
            }
        }
        catch (supaErr) {
            console.warn('[Auth] Supabase deleteUser skipped/failed during account deletion:', supaErr);
        }
        const authHeader = req.headers.authorization;
        if (authHeader?.startsWith('Bearer ')) {
            const token = authHeader.slice(7).trim();
            if (token) {
                await revokeToken(token).catch(() => undefined);
            }
        }
        res.json({ success: true, message: 'Account and personal data deleted successfully.' });
    }
    catch (error) {
        console.error('[Auth] Account deletion error:', error);
        res.status(500).json({
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Failed to delete account' },
        });
    }
};
const getAllowedGoogleAudiences = () => String(process.env.GOOGLE_CLIENT_ID || '')
    .split(',')
    .map((id) => id.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
const decodeUnverifiedJwtClaims = (token) => {
    try {
        const segment = String(token || '').split('.')[1];
        if (!segment)
            return {};
        const parsed = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
        return {
            aud: typeof parsed?.aud === 'string' ? parsed.aud : undefined,
            azp: typeof parsed?.azp === 'string' ? parsed.azp : undefined,
        };
    }
    catch {
        return {};
    }
};
// POST /auth/google
export const googleLogin = async (req, res) => {
    const { credential, role } = req.body;
    const rawRole = String(role || '').trim();
    if (rawRole && !SELF_REGISTER_ROLES.has(rawRole)) {
        res.status(403).json({
            success: false,
            error: {
                code: 'ROLE_MISMATCH',
                message: 'Google Sign-In is only available for Customer, Restaurant Partner, and Delivery Partner accounts.',
            },
        });
        return;
    }
    const requestedRole = rawRole === 'restaurant_partner' || rawRole === 'delivery_partner' ? rawRole : 'customer';
    if (!credential) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Google credential is required' } });
        return;
    }
    let createdSupabaseUserId = null;
    try {
        const audiences = getAllowedGoogleAudiences();
        if (audiences.length === 0) {
            res.status(503).json({ success: false, error: { code: 'AUTH_CONFIGURATION_ERROR', message: 'Google authentication is not configured' } });
            return;
        }
        let ticket;
        try {
            ticket = await googleClient.verifyIdToken({
                idToken: credential,
                audience: audiences.length === 1 ? audiences[0] : audiences,
            });
        }
        catch (verifyErr) {
            const verifyMsg = String(verifyErr?.message || verifyErr || '');
            const isAudienceMismatch = /Wrong recipient|audience/i.test(verifyMsg);
            const claims = isAudienceMismatch ? decodeUnverifiedJwtClaims(credential) : {};
            console.error('Google ID Token Verification Failed:', {
                reason: verifyMsg,
                tokenAud: claims.aud,
                tokenAzp: claims.azp,
                expectedAudiences: audiences,
            });
            res.status(401).json({
                success: false,
                error: {
                    code: isAudienceMismatch ? 'GOOGLE_CLIENT_MISMATCH' : 'AUTH_FAILED',
                    message: isAudienceMismatch
                        ? `Google Client ID mismatch: app sent ${claims.aud || 'unknown'}, server expects ${audiences.join(', ')}.`
                        : 'Invalid or expired Google credential. Please try signing in again.',
                },
            });
            return;
        }
        const payload = ticket.getPayload();
        if (!payload || !payload.email || payload.email_verified !== true) {
            res.status(401).json({ success: false, error: { code: 'AUTH_FAILED', message: 'Invalid or unverified Google account' } });
            return;
        }
        const email = normalizeEmail(payload.email);
        const { name, picture } = payload;
        let dbUser = await prisma.user.findUnique({ where: { email } });
        if (!dbUser) {
            if (req.body.phone) {
                const cleanedPhone = normalizePhone(req.body.phone).replace(/[\s()-]/g, '');
                const digits = cleanedPhone.replace(/\D/g, '');
                const local10 = digits.length >= 10 ? digits.slice(-10) : '';
                if (local10.length !== 10) {
                    res.status(400).json({
                        success: false,
                        error: { code: 'VALIDATION_ERROR', message: 'Please enter a valid 10-digit mobile number.' },
                    });
                    return;
                }
                const formattedPhone = cleanedPhone.startsWith('+') ? cleanedPhone : `+91${local10}`;
                const existingPhone = await prisma.user.findFirst({
                    where: {
                        OR: [{ phone: formattedPhone }, { phone: local10 }],
                    },
                });
                if (existingPhone) {
                    res.status(409).json({
                        success: false,
                        error: {
                            code: 'PHONE_ALREADY_REGISTERED',
                            message: 'This phone number is already registered to another account. Please sign in with that number.',
                        },
                    });
                    return;
                }
                let supabaseUserId;
                const dummyPassword = generateRandomPassword();
                const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
                    email,
                    phone: formattedPhone,
                    password: dummyPassword,
                    email_confirm: true,
                    phone_confirm: true,
                });
                if (adminError) {
                    if (adminError.code === 'email_exists' || adminError.message?.includes('already been registered')) {
                        // Email ownership is already proved by Google verified ID token; link to existing Supabase UID without mutating password
                        let foundUser = null;
                        let page = 1;
                        while (true) {
                            const { data: usersData } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
                            if (!usersData?.users || usersData.users.length === 0)
                                break;
                            foundUser = usersData.users.find((u) => normalizeEmail(u.email) === email);
                            if (foundUser)
                                break;
                            page++;
                        }
                        if (foundUser) {
                            supabaseUserId = foundUser.id;
                        }
                        else {
                            res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Email already registered in identity provider' } });
                            return;
                        }
                    }
                    else if (adminError.code === 'phone_exists' || /phone/i.test(adminError.message || '')) {
                        res.status(409).json({
                            success: false,
                            error: {
                                code: 'PHONE_ALREADY_REGISTERED',
                                message: 'This phone number is already registered to another account. Please sign in with that number.',
                            },
                        });
                        return;
                    }
                    else {
                        res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: adminError.message } });
                        return;
                    }
                }
                else if (!adminData?.user) {
                    res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Failed to create user in identity provider' } });
                    return;
                }
                else {
                    supabaseUserId = adminData.user.id;
                    createdSupabaseUserId = supabaseUserId;
                }
                dbUser = await prisma.user.create({
                    data: {
                        id: supabaseUserId,
                        email,
                        name: name || 'Tastifyy User',
                        phone: formattedPhone,
                        role: requestedRole,
                        profile_photo_url: picture || null,
                    },
                });
                createdSupabaseUserId = null;
            }
            else {
                res.status(404).json({
                    success: false,
                    error: { code: 'GOOGLE_USER_NOT_REGISTERED', message: 'User not registered. Please complete signup.' },
                    data: { email, name, picture },
                });
                return;
            }
        }
        if (dbUser.role === 'admin' || (rawRole && dbUser.role !== rawRole)) {
            res.status(403).json({
                success: false,
                error: {
                    code: 'ROLE_MISMATCH',
                    message: `This Google account is already registered as ${formatRoleLabel(dbUser.role)}. Switch to the ${formatRoleLabel(dbUser.role)} category or choose another Google account.`,
                },
            });
            return;
        }
        if (!dbUser.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' } });
            return;
        }
        res.json(await buildSessionResponse(dbUser, req));
    }
    catch (error) {
        await cleanupOrphanSupabaseUser(createdSupabaseUserId);
        console.error('Google Login Error:', error);
        if (error?.code === 'P2002') {
            res.status(409).json({
                success: false,
                error: { code: 'DUPLICATE', message: 'An account with this phone or email already exists' },
            });
            return;
        }
        res.status(500).json({
            success: false,
            error: { code: 'INTERNAL_ERROR', message: 'Internal server error during Google login' },
        });
    }
};
//# sourceMappingURL=auth.controller.js.map