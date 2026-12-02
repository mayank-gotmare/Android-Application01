import { prisma } from '../utils/prisma.js';
import { findRestaurantPartner } from '../utils/restaurantPartner.js';
import { redisClient } from '../utils/redis.js';
import { confirmPaidOrder, getRazorpayAuthHeader, isRazorpayConfigured, verifyRazorpayWebhookSignature, } from '../services/paymentLifecycle.service.js';
import { triggerPayoutForAssignment } from '../services/payout.service.js';
import { encryptPii } from '../utils/piiCrypto.js';
import Razorpay from 'razorpay';
import axios from 'axios';
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
    key_secret: process.env.RAZORPAY_KEY_SECRET || 'rzp_secret_mock',
});
// ─── STEP 1: Create Linked Account ─────────────────────────────────────────────
// POST /api/payments/linked-account
export const createLinkedAccount = async (req, res) => {
    const { email, name, business_type, pan_number } = req.body;
    const user = req.user;
    if (!isRazorpayConfigured()) {
        res.status(503).json({ success: false, error: 'Razorpay is not configured on the server.' });
        return;
    }
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(403).json({ success: false, error: 'Not a restaurant partner' });
            return;
        }
        const restaurant = await prisma.restaurant.findUnique({ where: { id: partner.restaurant_id } });
        if (!restaurant) {
            res.status(404).json({ success: false, error: 'Restaurant not found' });
            return;
        }
        // Prevent duplicate account creation
        if (restaurant.razorpay_account_id && restaurant.route_account_status !== 'failed') {
            res.json({ success: true, data: { razorpay_account_id: restaurant.razorpay_account_id, route_account_status: restaurant.route_account_status } });
            return;
        }
        if (!pan_number || pan_number.length !== 10) {
            res.status(400).json({ success: false, error: 'Valid 10-character PAN is required for Route onboarding.' });
            return;
        }
        const account = await razorpay.accounts.create({
            email: email || user.email || restaurant.email || 'partner@tastifyy.app',
            profile: {
                category: 'food',
                subcategory: 'restaurant',
                addresses: {
                    registered: {
                        street1: restaurant.address_line,
                        city: restaurant.city,
                        state: restaurant.state,
                        postal_code: restaurant.pincode,
                        country: 'IN'
                    }
                }
            },
            legal_business_name: restaurant.name,
            business_type: business_type || 'individual',
            contact_name: name || restaurant.owner_name,
            legal_info: { pan: pan_number }
        });
        const razorpay_account_id = account.id;
        await prisma.restaurant.update({
            where: { id: partner.restaurant_id },
            data: { razorpay_account_id, pan_number: encryptPii(pan_number), route_account_status: 'account_created' }
        });
        res.json({ success: true, message: 'Linked account created. Proceed to add stakeholder.', data: { razorpay_account_id } });
    }
    catch (error) {
        console.error('Razorpay Linked Account Error:', error?.error || error);
        res.status(500).json({ success: false, error: 'Failed to create linked account', details: error?.error?.description });
    }
};
// ─── STEP 2: Create Stakeholder ────────────────────────────────────────────────
// POST /api/payments/stakeholder
export const createStakeholder = async (req, res) => {
    const { name, email, phone, relationship, ownership_percentage } = req.body;
    const user = req.user;
    if (!isRazorpayConfigured()) {
        res.status(503).json({ success: false, error: 'Razorpay is not configured on the server.' });
        return;
    }
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(403).json({ success: false, error: 'Not a restaurant partner' });
            return;
        }
        const restaurant = await prisma.restaurant.findUnique({ where: { id: partner.restaurant_id } });
        if (!restaurant?.razorpay_account_id) {
            res.status(400).json({ success: false, error: 'Linked account must be created before adding a stakeholder.' });
            return;
        }
        const sth = await axios.post(`https://api.razorpay.com/v2/accounts/${restaurant.razorpay_account_id}/stakeholders`, {
            name: name || restaurant.owner_name,
            email: email || restaurant.email,
            relationship: { director: relationship === 'director' },
            phone: { primary: phone || restaurant.phone },
            ownership_percentage: ownership_percentage || 100
        }, { headers: { Authorization: getRazorpayAuthHeader() } });
        const stakeholder_id = sth.data.id;
        await prisma.restaurant.update({
            where: { id: restaurant.id },
            data: { razorpay_stakeholder_id: stakeholder_id, route_account_status: 'product_config_pending' }
        });
        res.json({ success: true, message: 'Stakeholder added. Proceed to configure bank details.', data: { stakeholder_id } });
    }
    catch (error) {
        console.error('Stakeholder Error:', error?.response?.data || error.message);
        res.status(500).json({ success: false, error: 'Failed to create stakeholder', details: error?.response?.data });
    }
};
// ─── STEP 3: Configure Product + Bank Details ───────────────────────────────────
// POST /api/payments/product-config
export const configureRouteProduct = async (req, res) => {
    const { account_number, ifsc_code, beneficiary_name } = req.body;
    const user = req.user;
    if (!isRazorpayConfigured()) {
        res.status(503).json({ success: false, error: 'Razorpay is not configured on the server.' });
        return;
    }
    try {
        const partner = await findRestaurantPartner(user);
        if (!partner) {
            res.status(403).json({ success: false, error: 'Not a restaurant partner' });
            return;
        }
        const restaurant = await prisma.restaurant.findUnique({ where: { id: partner.restaurant_id } });
        if (!restaurant?.razorpay_account_id) {
            res.status(400).json({ success: false, error: 'Complete linked account and stakeholder steps first.' });
            return;
        }
        if (!account_number || !ifsc_code || !beneficiary_name) {
            res.status(400).json({ success: false, error: 'Bank account number, IFSC, and beneficiary name are required.' });
            return;
        }
        // Save bank details to DB first (encrypted at rest)
        await prisma.restaurant.update({
            where: { id: restaurant.id },
            data: { bank_account_number: encryptPii(account_number), ifsc_code, bank_beneficiary_name: beneficiary_name }
        });
        const authHeader = getRazorpayAuthHeader();
        // Request Route product access
        await axios.post(`https://api.razorpay.com/v2/accounts/${restaurant.razorpay_account_id}/products`, { requested_product: 'route' }, { headers: { Authorization: authHeader } });
        // Attach bank details to product
        await axios.patch(`https://api.razorpay.com/v2/accounts/${restaurant.razorpay_account_id}/products/route`, { settlements: { account_number, ifsc_code, beneficiary_name }, tnc_accepted: true }, { headers: { Authorization: authHeader } });
        const newStatus = 'verification_pending';
        await prisma.restaurant.update({
            where: { id: restaurant.id },
            data: { route_account_status: newStatus }
        });
        res.json({
            success: true,
            message: 'Bank details submitted. Account pending Razorpay verification.',
            data: { route_account_status: newStatus }
        });
    }
    catch (error) {
        console.error('Product Config Error:', error?.response?.data || error.message);
        res.status(500).json({ success: false, error: 'Failed to configure Route product', details: error?.response?.data });
    }
};
// ─── DELIVERY PAYOUT (FIX-002: X-Payout-Idempotency, FIX-009: reuse contact/fund_account) ──
// POST /api/payments/payout  (admin only)
export const triggerPayout = async (req, res) => {
    const { assignment_id } = req.body;
    const user = req.user;
    if (user.role !== 'admin') {
        res.status(403).json({ success: false, error: 'Admin access required' });
        return;
    }
    try {
        const result = await triggerPayoutForAssignment(String(assignment_id || ''));
        if (!result.ok) {
            res.status(result.status).json({
                success: false,
                error: result.message,
                code: result.code,
                details: result.details,
            });
            return;
        }
        res.json({
            success: true,
            message: result.message,
            data: { payout_id: result.payout_id },
        });
    }
    catch (error) {
        res.status(500).json({ success: false, error: 'Failed to trigger payout', details: error?.message });
    }
};
// ─── WEBHOOK HANDLER ─────────────────────────────────────────────────────────────
export const handleRazorpayWebhook = async (req, res) => {
    if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
        console.error('CRITICAL: RAZORPAY_WEBHOOK_SECRET is not configured in live mode. Denying webhook.');
        res.status(500).send('Webhook secret misconfigured');
        return;
    }
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers['x-razorpay-signature'];
    if (!signature) {
        res.status(400).send('Missing signature');
        return;
    }
    try {
        if (!verifyRazorpayWebhookSignature(req.body, signature, secret)) {
            res.status(400).send('Invalid signature');
            return;
        }
        const eventId = String(req.headers['x-razorpay-event-id'] || '').trim();
        if (eventId) {
            const seen = await redisClient.get(`rzp_webhook_event:${eventId}`);
            if (seen) {
                res.status(200).send('OK');
                return;
            }
            await redisClient.setex(`rzp_webhook_event:${eventId}`, 24 * 60 * 60, '1');
        }
        const payload = JSON.parse(req.body.toString());
        const event = payload.event;
        // ── Payment Events ──────────────────────────────────────────────────────
        if (event === 'payment.captured' || event === 'order.paid') {
            const paymentEntity = payload.payload?.payment?.entity;
            if (!paymentEntity?.order_id) {
                res.status(200).send('OK');
                return;
            }
            const order = await prisma.order.findFirst({
                where: { razorpay_order_id: paymentEntity.order_id },
                include: { restaurant: true, order_items: true, customer: true }
            });
            // Always return 200 to prevent Razorpay retries
            if (!order) {
                res.status(200).send('OK');
                return;
            }
            const notes_order_id = paymentEntity.notes?.order_id;
            if (notes_order_id && notes_order_id !== order.id) {
                console.error(`[Webhook] IDOR: payload order ${notes_order_id} != DB order ${order.id}`);
                res.status(200).send('OK');
                return;
            }
            if (paymentEntity.amount !== undefined) {
                const expectedPaise = Math.round(Number(order.total_amount || 0) * 100);
                if (Math.abs(Number(paymentEntity.amount) - expectedPaise) > 100) {
                    console.error(`[Webhook] Amount mismatch for order ${order.id}: got ${paymentEntity.amount}, expected ${expectedPaise}`);
                    res.status(200).send('OK');
                    return;
                }
            }
            await confirmPaidOrder({
                order,
                razorpayPaymentId: paymentEntity.id,
            });
        }
        else if (event === 'payment.failed') {
            const paymentEntity = payload.payload?.payment?.entity;
            if (!paymentEntity?.order_id) {
                res.status(200).send('OK');
                return;
            }
            const order = await prisma.order.findFirst({
                where: { razorpay_order_id: paymentEntity.order_id },
            });
            if (!order) {
                res.status(200).send('OK');
                return;
            }
            // Keep the order in 'pending' while checkout retry / 5-min timeout timer remain valid.
            await prisma.order.updateMany({
                where: {
                    id: order.id,
                    status: 'pending',
                    payment_status: { notIn: ['success', 'refunded'] },
                },
                data: { payment_status: 'failed' },
            });
        }
        // ── Route Transfer Events ───────────────────────────────────────────────
        else if (event === 'transfer.processed') {
            const transferEntity = payload.payload?.transfer?.entity;
            if (transferEntity?.source) {
                const order = await prisma.order.findFirst({
                    where: {
                        OR: [
                            { razorpay_order_id: transferEntity.source },
                            { razorpay_payment_id: transferEntity.source },
                        ],
                    },
                });
                if (order) {
                    await prisma.order.update({
                        where: { id: order.id },
                        data: { razorpay_transfer_id: transferEntity.id },
                    });
                    console.log(`[Webhook] TRANSFER_PROCESSED: Order ${order.id} — transfer ${transferEntity.id}`);
                }
            }
        }
        // ── Refund Events ───────────────────────────────────────────────────────
        else if (event === 'refund.processed' || event === 'refund.failed') {
            const refundEntity = payload.payload?.refund?.entity;
            if (refundEntity?.id || refundEntity?.payment_id) {
                const order = await prisma.order.findFirst({
                    where: {
                        OR: [
                            ...(refundEntity.id ? [{ razorpay_refund_id: refundEntity.id }] : []),
                            ...(refundEntity.payment_id ? [{ razorpay_payment_id: refundEntity.payment_id }] : []),
                        ],
                    },
                });
                if (order) {
                    if (event === 'refund.processed') {
                        await prisma.order.update({
                            where: { id: order.id },
                            data: {
                                payment_status: 'refunded',
                                refund_status: 'refunded',
                                razorpay_refund_id: refundEntity.id || order.razorpay_refund_id,
                                refund_failure_reason: null,
                            },
                        });
                    }
                    else {
                        await prisma.order.update({
                            where: { id: order.id },
                            data: {
                                refund_status: 'refund_failed',
                                refund_failure_reason: refundEntity.failure_reason || 'Razorpay refund failed',
                            },
                        });
                    }
                }
            }
        }
        // ── RazorpayX Payout Events (FIX-008) ─────────────────────────────────
        else if (event === 'payout.processed') {
            const payoutId = payload.payload?.payout?.entity?.id;
            if (payoutId) {
                await prisma.deliveryAssignment.updateMany({
                    where: { payout_reference_id: payoutId },
                    data: { payout_status: 'success', payout_processed_at: new Date() }
                });
                console.log(`[Webhook] PAYOUT_PROCESSED: ${payoutId}`);
            }
        }
        else if (event === 'payout.failed') {
            const payoutId = payload.payload?.payout?.entity?.id;
            if (payoutId) {
                const description = payload.payload?.payout?.entity?.failure_reason || 'Webhook failed';
                await prisma.deliveryAssignment.updateMany({
                    where: { payout_reference_id: payoutId, payout_status: 'processing' },
                    data: { payout_status: 'failed', payout_failure_reason: description }
                });
                console.warn(`[Webhook] PAYOUT_FAILED: ${payoutId} — admin should retry.`);
            }
        }
        else if (event === 'payout.reversed') {
            const payoutId = payload.payload?.payout?.entity?.id;
            if (payoutId) {
                const description = payload.payload?.payout?.entity?.failure_reason || 'Webhook reversed';
                // Clear reference so payout can be re-triggered
                await prisma.deliveryAssignment.updateMany({
                    where: { payout_reference_id: payoutId },
                    data: { payout_status: 'reversed', payout_reference_id: null, payout_failure_reason: description }
                });
                console.warn(`[Webhook] PAYOUT_REVERSED: ${payoutId} — admin must re-trigger payout.`);
            }
        }
        // ── Route Account Activation Events ─────────────────────────────────────
        else if (event === 'account.instantly_activated' || event === 'account.activated') {
            const accountId = payload.payload?.account?.entity?.id;
            if (accountId) {
                await prisma.restaurant.updateMany({
                    where: { razorpay_account_id: accountId },
                    data: { route_account_status: 'activated', route_activated_at: new Date() }
                });
                console.log(`[Webhook] ROUTE_ACCOUNT_ACTIVATED: ${accountId}`);
            }
        }
        else if (event === 'account.needs_clarification' || event === 'account.rejected') {
            const accountId = payload.payload?.account?.entity?.id;
            if (accountId) {
                await prisma.restaurant.updateMany({
                    where: { razorpay_account_id: accountId },
                    data: { route_account_status: 'rejected' }
                });
                console.warn(`[Webhook] ROUTE_ACCOUNT_REJECTED/CLARIFICATION: ${accountId}`);
            }
        }
        res.status(200).send('OK');
    }
    catch (error) {
        console.error('Webhook Error:', error);
        res.status(500).send('Internal Server Error');
    }
};
// ─── REFUND UTILITY (FIX-003 + FIX-006) ─────────────────────────────────────────
export const processRefund = async (order_id, reason = 'Order cancelled', isPartialRefund = false, refundAmount) => {
    const order = await prisma.order.findUnique({ where: { id: order_id } });
    if (!order || !order.razorpay_payment_id || order.payment_status !== 'success') {
        return { success: false, error: 'No captured payment to refund' };
    }
    if (!isRazorpayConfigured()) {
        await prisma.order.update({
            where: { id: order_id },
            data: {
                refund_status: 'refund_failed',
                refund_failure_reason: 'Razorpay credentials not configured',
            },
        });
        return { success: false, error: 'Razorpay credentials not configured' };
    }
    const amountToRefund = refundAmount || Math.round(Number(order.total_amount) * 100);
    try {
        let reversalId = null;
        let reversalStatus = null;
        // Use manual reversal ONLY for partial refunds where reverse_all cannot be used
        if (isPartialRefund && order.razorpay_transfer_id) {
            try {
                const reversalRes = await axios.post(`https://api.razorpay.com/v1/transfers/${order.razorpay_transfer_id}/reversals`, { amount: amountToRefund }, { headers: { Authorization: getRazorpayAuthHeader() } });
                reversalId = reversalRes.data.id;
                reversalStatus = 'success';
                console.log(`[Refund] Manual transfer reversal successful for order ${order_id}`);
            }
            catch (reversalErr) {
                reversalStatus = 'failed';
                console.error(`[Refund] Manual transfer reversal failed (continuing with refund):`, reversalErr?.response?.data || reversalErr.message);
            }
        }
        const refundPayload = {
            amount: amountToRefund,
            notes: { order_id, reason }
        };
        if (!isPartialRefund) {
            // Automatic Razorpay native reverse_all for full refunds (safe and atomic)
            refundPayload.reverse_all = 1;
        }
        const refund = await razorpay.payments.refund(order.razorpay_payment_id, refundPayload);
        const refundId = refund.id;
        if (!isPartialRefund) {
            reversalStatus = 'success';
        }
        await prisma.order.update({
            where: { id: order_id },
            data: {
                payment_status: 'refunded',
                razorpay_refund_id: refundId,
                refund_status: 'refunded',
                razorpay_reversal_id: reversalId,
                reversal_status: reversalStatus
            }
        });
        return { success: true, refundId };
    }
    catch (error) {
        const errorMsg = error?.error?.description || error.message;
        console.error(`[Refund Error] order ${order_id}:`, errorMsg);
        await prisma.order.update({
            where: { id: order_id },
            data: {
                refund_status: 'refund_failed',
                refund_failure_reason: errorMsg
            }
        });
        return { success: false, error: errorMsg };
    }
};
// Triggering TS rebuild
//# sourceMappingURL=payment.controller.js.map