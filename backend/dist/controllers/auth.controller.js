import { prisma } from '../utils/prisma.js';
import { supabase } from '../utils/supabase.js';
import { smsQueue } from '../jobs/queues.js';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { getPublicUrl, uploadFile, validateFile, generateFilename } from '../services/storage.service.js';
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
import { redisClient } from '../utils/redis.js';
// Prevent concurrent verification race conditions
const verificationLocks = new Set();
export const sendOtp = async (req, res) => {
    const { phone } = req.body; // Ignore client-provided role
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
            res.status(409).json({ success: false, error: { code: 'PHONE_ALREADY_REGISTERED', message: 'This phone number belongs to another account type. Please login via the appropriate portal.' } });
            return;
        }
        // Generate 6-digit OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        // Store in Redis with 5 minute TTL (300 seconds) and set attempts to 0
        await redisClient.setex(`otp:${phone}`, 300, JSON.stringify({ otp, role: 'customer', attempts: 0 }));
        // Set 30 second cooldown
        await redisClient.setex(`otp_cooldown:${phone}`, 30, '1');
        if (process.env.NODE_ENV !== 'production') {
            console.log(`[DEV ONLY] Generated OTP for ${phone}: ${otp}`);
        }
        // Queue via BullMQ
        await smsQueue.add('send-auth-otp', { type: 'auth', phone, otp, role: 'customer' }, {
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 }
        });
        res.json({ success: true, message: 'OTP sent successfully' });
    }
    catch (error) {
        console.error('Send OTP Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    }
};
export const verifyOtp = async (req, res) => {
    const { phone, otp } = req.body;
    if (!phone || !otp) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Phone and OTP are required' } });
        return;
    }
    if (verificationLocks.has(phone)) {
        res.status(409).json({ success: false, error: { code: 'CONCURRENT_REQUEST', message: 'Please wait — your OTP is being verified.' } });
        return;
    }
    verificationLocks.add(phone);
    const raw = await redisClient.get(`otp:${phone}`);
    if (!raw) {
        res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid or expired OTP' } });
        return;
    }
    const record = JSON.parse(raw);
    if (record.attempts >= 5) {
        await redisClient.del(`otp:${phone}`);
        res.status(403).json({ success: false, error: { code: 'TOO_MANY_ATTEMPTS', message: 'Too many invalid attempts. Please request a new OTP.' } });
        return;
    }
    if (record.otp !== otp) {
        // Increment attempts
        record.attempts += 1;
        // We need to fetch current TTL to preserve it, but simpler to just setex with a fresh or remaining TTL
        // The easiest way is to use redisClient.ttl or just keep it simple and give them 5 mins from the last attempt.
        await redisClient.setex(`otp:${phone}`, 300, JSON.stringify(record));
        res.status(401).json({ success: false, error: { code: 'INVALID_OTP', message: 'Invalid OTP' } });
        return;
    }
    // OTP is valid, clear it
    await redisClient.del(`otp:${phone}`);
    try {
        // Server-enforced role for this endpoint
        const role = 'customer';
        // 1. Check if user exists in Supabase by phone
        // We can't directly list by phone with the generic admin API easily, so we'll check our DB first
        let dbUser = await prisma.user.findFirst({ where: { phone } });
        let supabaseUserId = dbUser?.id;
        if (!dbUser) {
            // Create user in Supabase auth
            // We generate a dummy email since Supabase requires it or unique phone (phone can be tricky with formatting)
            // Actually, Supabase allows phone-only users if configured, but let's use a dummy email to be safe
            const dummyEmail = `${phone.replace('+', '')}@tastifyy.app`;
            const dummyPassword = Math.random().toString(36).slice(-10) + 'A1!'; // Secure random password
            const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
                email: dummyEmail,
                phone: phone,
                password: dummyPassword,
                email_confirm: true,
                phone_confirm: true
            });
            if (adminError) {
                console.error("Supabase create user error:", adminError);
                res.status(500).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Failed to create user in identity provider' } });
                return;
            }
            supabaseUserId = adminData.user.id;
            // Create in our DB
            dbUser = await prisma.user.create({
                data: {
                    id: supabaseUserId,
                    phone,
                    email: dummyEmail,
                    name: 'Tastifyy User', // Placeholder, can be updated later
                    role: role
                }
            });
        }
        if (!dbUser.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' } });
            return;
        }
        // We need to generate a custom JWT that matches what our Passport JWT strategy expects
        // The passport strategy checks the Supabase JWT. 
        // Since we verified the OTP manually, we can generate a session using supabase admin
        // Or we can generate a custom JWT using the Supabase JWT secret so it passes the middleware
        const jwtSecret = process.env.JWT_SECRET || 'fallback_development_secret';
        const token = jwt.sign({
            sub: dbUser.id,
            aud: "authenticated",
            role: "authenticated",
            email: dbUser.email,
            phone: dbUser.phone
        }, jwtSecret, { expiresIn: '7d' });
        res.json({
            success: true,
            user: { ...dbUser, profile_photo_url: getPublicUrl(dbUser.profile_photo_url) },
            session: {
                access_token: token,
                token_type: 'bearer',
                expires_in: 7 * 24 * 60 * 60,
                user: { id: dbUser.id, phone: dbUser.phone, email: dbUser.email }
            }
        });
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
    const { email, password, phone, name, role, dob, address_line, city, state, pincode } = req.body;
    const file = req.file;
    if (!email || !password || !phone || !name || !role) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Email, password, phone, name, and role are required' } });
        return;
    }
    // Block self-registration of admin accounts
    if (role === 'admin') {
        res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: 'Admin accounts cannot be self-registered' } });
        return;
    }
    if (file) {
        const validation = validateFile(file.buffer, file.mimetype, file.size);
        if (!validation.valid) {
            res.status(400).json({ success: false, error: { code: 'INVALID_FILE', message: validation.error } });
            return;
        }
    }
    try {
        let adminDataUser = null;
        const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
            email,
            password,
            email_confirm: true
        });
        if (adminError) {
            if (adminError.code === 'email_exists' || adminError.message?.includes('already been registered')) {
                // Find the orphaned Supabase user
                let foundUser = null;
                let page = 1;
                while (true) {
                    const { data: usersData } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
                    if (!usersData || !usersData.users || usersData.users.length === 0)
                        break;
                    foundUser = usersData.users.find(u => u.email === email);
                    if (foundUser)
                        break;
                    page++;
                }
                if (foundUser) {
                    adminDataUser = foundUser;
                    // Update their password to what they just entered during registration
                    await supabase.auth.admin.updateUserById(foundUser.id, { password, email_confirm: true });
                }
                else {
                    res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Email already registered but user not found in identity provider' } });
                    return;
                }
            }
            else {
                res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: adminError.message } });
                return;
            }
        }
        else {
            if (!adminData.user) {
                res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: 'Failed to create user in identity provider' } });
                return;
            }
            adminDataUser = adminData.user;
        }
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({ email, password });
        if (authError || !authData.session) {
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
                profile_photo_url
            }
        });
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
                    is_default: true
                }
            });
        }
        const jwtSecret = process.env.JWT_SECRET || 'fallback_development_secret';
        const token = jwt.sign({
            sub: user.id,
            aud: "authenticated",
            role: "authenticated",
            email: user.email,
            phone: user.phone
        }, jwtSecret, { expiresIn: '7d' });
        res.status(201).json({
            success: true,
            user: { ...user, profile_photo_url: getPublicUrl(user.profile_photo_url) },
            session: {
                access_token: token,
                token_type: 'bearer',
                expires_in: 7 * 24 * 60 * 60,
                user: { id: user.id, phone: user.phone, email: user.email }
            }
        });
    }
    catch (error) {
        console.error('Registration Error:', error);
        if (error.code === 'P2002') {
            res.status(400).json({ success: false, error: { code: 'DUPLICATE', message: 'A user with this phone or email already exists' } });
            return;
        }
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error during registration' } });
    }
};
export const login = async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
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
        if (role && user.role !== role) {
            res.status(403).json({ success: false, error: { code: 'ROLE_MISMATCH', message: 'This account is not authorized for the requested login.' } });
            return;
        }
        if (!user.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Your account has been suspended. Contact support.' } });
            return;
        }
        const jwtSecret = process.env.JWT_SECRET || 'fallback_development_secret';
        const token = jwt.sign({
            sub: user.id,
            aud: "authenticated",
            role: "authenticated",
            email: user.email,
            phone: user.phone
        }, jwtSecret, { expiresIn: '7d' });
        res.json({
            success: true,
            user: { ...user, profile_photo_url: getPublicUrl(user.profile_photo_url) },
            session: {
                access_token: token,
                token_type: 'bearer',
                expires_in: 7 * 24 * 60 * 60,
                user: { id: user.id, phone: user.phone, email: user.email }
            }
        });
    }
    catch (error) {
        console.error('Login Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'Internal server error during login' } });
    }
};
// GET /auth/me — validate session and return full user profile + role
export const me = async (req, res) => {
    // auth.routes.ts now uses `authenticate` middleware which populates req.user
    const user = req.user;
    if (user && user.profile_photo_url) {
        user.profile_photo_url = getPublicUrl(user.profile_photo_url);
    }
    res.json({ success: true, user });
};
// POST /auth/logout
export const logout = async (req, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader?.startsWith('Bearer ')) {
        const token = authHeader.split(' ')[1];
        // Best-effort sign out — invalidates the refresh token on Supabase
        if (token) {
            try {
                await supabase.auth.admin.signOut(token);
            }
            catch (_) { }
        }
    }
    res.json({ success: true, message: 'Logged out successfully' });
};
// POST /auth/google
export const googleLogin = async (req, res) => {
    const { credential, role } = req.body;
    const rawRole = String(role || '').trim();
    const requestedRole = rawRole === 'restaurant_partner' || rawRole === 'delivery_partner' ? rawRole : 'customer';
    if (!credential) {
        res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'Google credential is required' } });
        return;
    }
    try {
        const audience = process.env.GOOGLE_CLIENT_ID;
        if (!audience) {
            res.status(503).json({ success: false, error: { code: 'AUTH_CONFIGURATION_ERROR', message: 'Google authentication is not configured' } });
            return;
        }
        const ticket = await googleClient.verifyIdToken({
            idToken: credential,
            audience: audience,
        });
        const payload = ticket.getPayload();
        if (!payload || !payload.email) {
            res.status(400).json({ success: false, error: { code: 'AUTH_FAILED', message: 'Invalid Google token' } });
            return;
        }
        const { email, name, sub: googleId, picture } = payload;
        // Check if user exists in our DB
        let dbUser = await prisma.user.findUnique({ where: { email } });
        if (!dbUser) {
            if (req.body.phone) {
                const rawPhone = String(req.body.phone).trim();
                const formattedPhone = rawPhone.startsWith('+') ? rawPhone : `+91${rawPhone}`;
                // Role Isolation & uniqueness check on phone number
                const existingPhone = await prisma.user.findFirst({ where: { phone: formattedPhone } });
                if (existingPhone) {
                    res.status(409).json({
                        success: false,
                        error: {
                            code: 'PHONE_ALREADY_REGISTERED',
                            message: 'This phone number is already registered to another account. Please sign in with that number.'
                        }
                    });
                    return;
                }
                // Create user in Supabase auth (with fallback if orphaned user exists)
                let supabaseUserId;
                const dummyPassword = Math.random().toString(36).slice(-10) + 'A1!';
                const { data: adminData, error: adminError } = await supabase.auth.admin.createUser({
                    email,
                    phone: formattedPhone,
                    password: dummyPassword,
                    email_confirm: true,
                    phone_confirm: true
                });
                if (adminError) {
                    if (adminError.code === 'email_exists' || adminError.message?.includes('already been registered')) {
                        let foundUser = null;
                        let page = 1;
                        while (true) {
                            const { data: usersData } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
                            if (!usersData?.users || usersData.users.length === 0)
                                break;
                            foundUser = usersData.users.find(u => u.email === email);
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
                    else {
                        res.status(400).json({ success: false, error: { code: 'AUTH_ERROR', message: adminError.message } });
                        return;
                    }
                }
                else {
                    supabaseUserId = adminData.user.id;
                }
                // Create in Prisma
                dbUser = await prisma.user.create({
                    data: {
                        id: supabaseUserId,
                        email,
                        name: name || 'Tastifyy User',
                        phone: formattedPhone,
                        role: requestedRole,
                        profile_photo_url: picture || null
                    }
                });
            }
            else {
                // User is not registered in Prisma and phone was not yet provided.
                // Return 404 with profile details so frontend can prompt for phone number.
                res.status(404).json({
                    success: false,
                    error: { code: 'GOOGLE_USER_NOT_REGISTERED', message: 'User not registered. Please complete signup.' },
                    data: { email, name, picture }
                });
                return;
            }
        }
        if (!dbUser.is_active) {
            res.status(403).json({ success: false, error: { code: 'ACCOUNT_SUSPENDED', message: 'Account suspended' } });
            return;
        }
        const jwtSecret = process.env.JWT_SECRET || 'fallback_development_secret';
        const token = jwt.sign({
            sub: dbUser.id,
            aud: "authenticated",
            role: "authenticated",
            email: dbUser.email,
            phone: dbUser.phone
        }, jwtSecret, { expiresIn: '7d' });
        res.json({
            success: true,
            user: { ...dbUser, profile_photo_url: getPublicUrl(dbUser.profile_photo_url) },
            session: {
                access_token: token,
                token_type: 'bearer',
                expires_in: 7 * 24 * 60 * 60,
                user: { id: dbUser.id, phone: dbUser.phone, email: dbUser.email }
            }
        });
    }
    catch (error) {
        console.error('Google Login Error:', error);
        res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: `Internal server error during Google login: ${error?.message || 'Unknown error'}` } });
    }
};
//# sourceMappingURL=auth.controller.js.map