import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from '../utils/prisma.js';
import { supabase } from '../utils/supabase.js';
import { smsQueue } from '../jobs/queues.js';
import { redisClient } from '../utils/redis.js';
import { revokeToken, signAuthToken } from '../utils/jwt.js';
import { getPublicUrl, uploadFile, validateFile, generateFilename } from '../services/storage.service.js';
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const SELF_REGISTER_ROLES = new Set(['customer', 'restaurant_partner', 'delivery_partner']);
const SESSION_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;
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
const isConstantTimeEqual = (expected, actual) => {
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(actual, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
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
const buildSessionResponse = (user) => {
    const token = signAuthToken(user, SESSION_EXPIRES_IN_SECONDS);
    return {
        success: true,
        user: { ...user, profile_photo_url: getPublicUrl(user.profile_photo_url) },
        session: {
            access_token: token,
            token_type: 'bearer',
            expires_in: SESSION_EXPIRES_IN_SECONDS,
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
        // Rate limit: check if user recently requested an OTP (cooldown 30s)
        const cooldown = await redisClient.get(`otp_cooldown:${phone}`);
        if (cooldown) {
            res.status(429).json({ success: false, error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Please wait before requesting another OTP' } });
            return;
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
        // Store in Redis with 5 minute TTL (300 seconds) and set attempts to 0
        await redisClient.setex(`otp:${phone}`, 300, JSON.stringify({ otp, role: 'customer', attempts: 0 }));
        await redisClient.setex(`otp_cooldown:${phone}`, 30, '1');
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
        if (attempts >= 5) {
            await redisClient.del(`otp:${phone}`);
            res.status(403).json({
                success: false,
                error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many invalid attempts. Please request a new OTP.' },
            });
            return;
        }
        if (!record.otp || !isConstantTimeEqual(String(record.otp), otp)) {
            const nextRecord = { ...record, attempts: attempts + 1 };
            await redisClient.setex(`otp:${phone}`, 300, JSON.stringify(nextRecord));
            res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid OTP' } });
            return;
        }
        // OTP is valid; consume immediately
        await redisClient.del(`otp:${phone}`);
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
        res.json(buildSessionResponse(dbUser));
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
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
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
        res.status(201).json(buildSessionResponse(user));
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
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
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
        res.json(buildSessionResponse(user));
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
// POST /auth/logout — revoke current JWT jti/hash in revocation store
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
    res.json({ success: true, message: 'Logged out successfully' });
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
        res.json(buildSessionResponse(dbUser));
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