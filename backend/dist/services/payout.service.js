import axios from 'axios';
import { prisma } from '../utils/prisma.js';
import { getRazorpayAuthHeader, isRazorpayConfigured } from './paymentLifecycle.service.js';
import { decryptPii } from '../utils/piiCrypto.js';
function buildPayoutIdempotencyKey(assignmentId, priorStatus, retryTag) {
    if (priorStatus === 'failed' || priorStatus === 'reversed' || retryTag !== undefined) {
        const compactId = assignmentId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 20);
        const tag = String(retryTag ?? Date.now().toString(36)).slice(-8);
        return `pay_${compactId}_r${tag}`.substring(0, 36);
    }
    return `payout_assignment_${assignmentId}`.substring(0, 36);
}
/**
 * Executes a RazorpayX payout for a completed DeliveryAssignment with atomic locking
 * (including NULL payout_status rows) and deterministic idempotency keys.
 */
export async function triggerPayoutForAssignment(assignmentId, options) {
    if (!assignmentId) {
        return { ok: false, status: 400, code: 'VALIDATION_ERROR', message: 'Delivery assignment_id is required' };
    }
    const assignment = await prisma.deliveryAssignment.findUnique({
        where: { id: assignmentId },
        include: { partner: true },
    });
    if (!assignment) {
        return { ok: false, status: 404, code: 'NOT_FOUND', message: 'Delivery assignment not found' };
    }
    if (assignment.payout_status === 'success' || assignment.payout_status === 'processing') {
        return { ok: false, status: 409, code: 'PAYOUT_CONFLICT', message: 'Payout already processed or in progress' };
    }
    if (!assignment.partner?.bank_account_number || !assignment.partner?.ifsc_code) {
        return { ok: false, status: 400, code: 'MISSING_BANK_DETAILS', message: 'Delivery partner bank details missing' };
    }
    const updateCount = await prisma.deliveryAssignment.updateMany({
        where: {
            id: assignmentId,
            OR: [
                { payout_status: null },
                { payout_status: { notIn: ['success', 'processing'] } },
            ],
        },
        data: { payout_status: 'processing' },
    });
    if (updateCount.count === 0) {
        return { ok: false, status: 409, code: 'PAYOUT_CONFLICT', message: 'Payout already initiated concurrently' };
    }
    const deliveryPartner = assignment.partner;
    const amount = Number(assignment.earning_amount) || 0;
    if (amount <= 0) {
        await prisma.deliveryAssignment.update({
            where: { id: assignmentId },
            data: { payout_status: 'failed', payout_failure_reason: 'Invalid payout amount' },
        });
        return { ok: false, status: 400, code: 'INVALID_AMOUNT', message: 'Invalid payout amount' };
    }
    if (!process.env.RAZORPAYX_ACCOUNT_NUMBER) {
        await prisma.deliveryAssignment.update({
            where: { id: assignmentId },
            data: { payout_status: 'failed', payout_failure_reason: 'RAZORPAYX_ACCOUNT_NUMBER is not configured.' },
        });
        return { ok: false, status: 400, code: 'RAZORPAYX_NOT_CONFIGURED', message: 'RAZORPAYX_ACCOUNT_NUMBER is not configured.' };
    }
    if (!isRazorpayConfigured()) {
        await prisma.deliveryAssignment.update({
            where: { id: assignmentId },
            data: { payout_status: 'failed', payout_failure_reason: 'Razorpay credentials not configured.' },
        });
        return { ok: false, status: 503, code: 'RAZORPAY_NOT_CONFIGURED', message: 'Razorpay credentials not configured.' };
    }
    const idempotencyKey = buildPayoutIdempotencyKey(assignmentId, assignment.payout_status, options?.retryTag);
    const authHeader = getRazorpayAuthHeader();
    try {
        let contactId = deliveryPartner.razorpay_contact_id;
        if (!contactId) {
            const contactRes = await axios.post('https://api.razorpay.com/v1/contacts', {
                name: deliveryPartner.bank_beneficiary_name || deliveryPartner.name,
                contact: deliveryPartner.phone,
                type: 'employee',
                reference_id: deliveryPartner.id,
            }, { headers: { Authorization: authHeader } });
            contactId = contactRes.data.id;
            await prisma.deliveryPartner.update({
                where: { id: deliveryPartner.id },
                data: { razorpay_contact_id: contactId },
            });
        }
        // Reuse fund_account_id if already stored (decrypt bank account before RazorpayX request)
        let fundAccountId = deliveryPartner.razorpay_fund_account_id;
        const plainBankAccount = decryptPii(deliveryPartner.bank_account_number);
        if (!fundAccountId) {
            const fundAccRes = await axios.post('https://api.razorpay.com/v1/fund_accounts', {
                contact_id: contactId,
                account_type: 'bank_account',
                bank_account: {
                    name: deliveryPartner.bank_beneficiary_name || deliveryPartner.name,
                    ifsc: deliveryPartner.ifsc_code,
                    account_number: plainBankAccount,
                },
            }, { headers: { Authorization: authHeader } });
            fundAccountId = fundAccRes.data.id;
            await prisma.deliveryPartner.update({
                where: { id: deliveryPartner.id },
                data: { razorpay_fund_account_id: fundAccountId },
            });
        }
        const payoutRes = await axios.post('https://api.razorpay.com/v1/payouts', {
            account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
            fund_account_id: fundAccountId,
            amount: Math.round(amount * 100),
            currency: 'INR',
            mode: 'IMPS',
            purpose: 'payout',
            queue_if_low_balance: true,
            reference_id: idempotencyKey,
            narration: 'Tastifyy Delivery Payout',
        }, {
            headers: {
                Authorization: authHeader,
                'X-Payout-Idempotency': idempotencyKey,
            },
        });
        await prisma.deliveryAssignment.update({
            where: { id: assignmentId },
            data: {
                payout_status: 'processing',
                payout_reference_id: payoutRes.data.id,
                payout_idempotency_key: idempotencyKey,
                payout_failure_reason: null,
            },
        });
        return {
            ok: true,
            status: 200,
            message: 'Payout triggered. Awaiting webhook confirmation.',
            payout_id: payoutRes.data.id,
        };
    }
    catch (error) {
        const errorMsg = error?.response?.data?.error?.description || error.message;
        console.error('RazorpayX Payout Error:', error?.response?.data || error.message);
        await prisma.deliveryAssignment.updateMany({
            where: { id: assignmentId, payout_status: 'processing' },
            data: { payout_status: 'failed', payout_failure_reason: errorMsg },
        }).catch(console.error);
        return {
            ok: false,
            status: 500,
            code: 'PAYOUT_FAILED',
            message: 'Failed to trigger payout',
            details: error?.response?.data || error.message,
        };
    }
}
/**
 * Releases a Razorpay Route `on_hold` transfer once an order is delivered cleanly.
 */
export async function releaseOrderTransferIfHeld(orderId) {
    try {
        const order = await prisma.order.findUnique({
            where: { id: orderId },
            select: { id: true, razorpay_transfer_id: true, payment_status: true },
        });
        if (!order?.razorpay_transfer_id || order.payment_status !== 'success' || !isRazorpayConfigured()) {
            return { released: false, skipped: true };
        }
        await axios.patch(`https://api.razorpay.com/v1/transfers/${order.razorpay_transfer_id}`, { on_hold: 0 }, { headers: { Authorization: getRazorpayAuthHeader() } });
        console.log(`[Route Settlement] Released hold on transfer ${order.razorpay_transfer_id} for order ${orderId}`);
        return { released: true };
    }
    catch (error) {
        const msg = error?.response?.data?.error?.description || error?.message || 'Failed to release transfer hold';
        console.error(`[Route Settlement] Failed to release transfer hold for order ${orderId}:`, msg);
        return { released: false, error: msg };
    }
}
//# sourceMappingURL=payout.service.js.map