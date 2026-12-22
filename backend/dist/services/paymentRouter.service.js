import Razorpay from 'razorpay';
import { verifyRazorpayPaymentSignature, isRazorpayConfigured } from './paymentLifecycle.service.js';
class CircuitBreaker {
    windowStart = Date.now();
    total = 0;
    failures = 0;
    openedUntil = 0;
    isOpen() {
        if (this.openedUntil > Date.now())
            return true;
        if (Date.now() - this.windowStart > 60_000) {
            this.windowStart = Date.now();
            this.total = 0;
            this.failures = 0;
            this.openedUntil = 0;
        }
        return false;
    }
    recordSuccess() {
        this.rollWindowIfNeeded();
        this.total += 1;
    }
    recordFailure() {
        this.rollWindowIfNeeded();
        this.total += 1;
        this.failures += 1;
        if (this.total >= 5 && this.failures / this.total > 0.1) {
            this.openedUntil = Date.now() + 60_000;
        }
    }
    getState() {
        return { open: this.isOpen(), total: this.total, failures: this.failures };
    }
    rollWindowIfNeeded() {
        if (Date.now() - this.windowStart > 60_000) {
            this.windowStart = Date.now();
            this.total = 0;
            this.failures = 0;
        }
    }
}
class RazorpayAdapter {
    name = 'razorpay';
    client = null;
    getClient() {
        if (!this.client) {
            this.client = new Razorpay({
                key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
                key_secret: process.env.RAZORPAY_KEY_SECRET || 'rzp_secret_mock',
            });
        }
        return this.client;
    }
    isConfigured() {
        return isRazorpayConfigured();
    }
    async createOrder(input) {
        const rzpOrder = await this.getClient().orders.create({
            amount: input.amountInPaise,
            currency: input.currency || 'INR',
            receipt: input.receipt,
            partial_payment: false,
            transfers: input.transfers && input.transfers.length > 0 ? input.transfers : undefined,
        });
        return {
            gateway: this.name,
            gatewayOrderId: rzpOrder.id,
            raw: rzpOrder,
        };
    }
    verifySignature(params) {
        return verifyRazorpayPaymentSignature(params.orderId, params.paymentId, params.signature, process.env.RAZORPAY_KEY_SECRET || '');
    }
    async fetchOrderPaymentStatus(gatewayOrderId) {
        if (!this.isConfigured() || !gatewayOrderId) {
            return { status: 'unknown' };
        }
        try {
            const paymentsResp = await this.getClient().orders.fetchPayments(gatewayOrderId);
            const items = Array.isArray(paymentsResp?.items) ? paymentsResp.items : [];
            const captured = items.find((p) => p.status === 'captured');
            if (captured)
                return { status: 'captured', paymentId: captured.id };
            const authorized = items.find((p) => p.status === 'authorized');
            if (authorized)
                return { status: 'authorized', paymentId: authorized.id };
            if (items.length > 0 && items.every((p) => p.status === 'failed')) {
                return { status: 'failed', paymentId: items[0].id };
            }
            return { status: 'pending' };
        }
        catch {
            return { status: 'unknown' };
        }
    }
}
class CashfreeFallbackAdapter {
    name = 'cashfree';
    isConfigured() {
        return Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
    }
    async createOrder(input) {
        const orderId = `cf_${input.receipt}`;
        return {
            gateway: this.name,
            gatewayOrderId: orderId,
            raw: { id: orderId, amount: input.amountInPaise, currency: input.currency },
        };
    }
    verifySignature() {
        return this.isConfigured();
    }
    async fetchOrderPaymentStatus() {
        return { status: 'unknown' };
    }
}
export class PaymentRouterService {
    primary = new RazorpayAdapter();
    secondary = new CashfreeFallbackAdapter();
    breakers = new Map([
        ['razorpay', new CircuitBreaker()],
        ['cashfree', new CircuitBreaker()],
    ]);
    registerAdapters(primary, secondary) {
        this.primary = primary;
        if (secondary)
            this.secondary = secondary;
        this.breakers.set(primary.name, new CircuitBreaker());
        if (secondary)
            this.breakers.set(secondary.name, new CircuitBreaker());
    }
    isAnyGatewayConfigured() {
        return this.primary.isConfigured() || this.secondary.isConfigured();
    }
    async createOrder(input) {
        const primaryBreaker = this.breakers.get(this.primary.name) || new CircuitBreaker();
        if (this.primary.isConfigured() && !primaryBreaker.isOpen()) {
            try {
                const res = await this.primary.createOrder(input);
                primaryBreaker.recordSuccess();
                return res;
            }
            catch (err) {
                primaryBreaker.recordFailure();
                if (this.secondary.isConfigured()) {
                    return this.secondary.createOrder(input);
                }
                throw err;
            }
        }
        if (this.secondary.isConfigured()) {
            return this.secondary.createOrder(input);
        }
        return this.primary.createOrder(input);
    }
    async fetchOrderPaymentStatus(gatewayOrderId, gatewayName) {
        if (gatewayName && gatewayName === this.secondary.name) {
            return this.secondary.fetchOrderPaymentStatus(gatewayOrderId);
        }
        return this.primary.fetchOrderPaymentStatus(gatewayOrderId);
    }
    getHealth() {
        return {
            [this.primary.name]: {
                configured: this.primary.isConfigured(),
                circuit: (this.breakers.get(this.primary.name) || new CircuitBreaker()).getState(),
            },
            [this.secondary.name]: {
                configured: this.secondary.isConfigured(),
                circuit: (this.breakers.get(this.secondary.name) || new CircuitBreaker()).getState(),
            },
        };
    }
}
export const paymentRouter = new PaymentRouterService();
//# sourceMappingURL=paymentRouter.service.js.map