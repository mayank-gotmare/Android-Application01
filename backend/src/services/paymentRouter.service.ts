import Razorpay from 'razorpay';
import { verifyRazorpayPaymentSignature, isRazorpayConfigured } from './paymentLifecycle.service.js';

export interface CreateGatewayOrderInput {
  amountInPaise: number;
  currency: string;
  receipt: string;
  transfers?: any[];
}

export interface CreateGatewayOrderResult {
  gateway: string;
  gatewayOrderId: string;
  raw: any;
}

export interface GatewayPaymentStatus {
  status: 'captured' | 'authorized' | 'failed' | 'pending' | 'unknown';
  paymentId?: string;
}

export interface PaymentGatewayAdapter {
  name: string;
  isConfigured(): boolean;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  verifySignature(params: { orderId: string; paymentId: string; signature: string }): boolean;
  fetchOrderPaymentStatus(gatewayOrderId: string): Promise<GatewayPaymentStatus>;
}

class CircuitBreaker {
  private windowStart = Date.now();
  private total = 0;
  private failures = 0;
  private openedUntil = 0;

  isOpen(): boolean {
    if (this.openedUntil > Date.now()) return true;
    if (Date.now() - this.windowStart > 60_000) {
      this.windowStart = Date.now();
      this.total = 0;
      this.failures = 0;
      this.openedUntil = 0;
    }
    return false;
  }

  recordSuccess(): void {
    this.rollWindowIfNeeded();
    this.total += 1;
  }

  recordFailure(): void {
    this.rollWindowIfNeeded();
    this.total += 1;
    this.failures += 1;
    if (this.total >= 5 && this.failures / this.total > 0.1) {
      this.openedUntil = Date.now() + 60_000;
    }
  }

  getState(): { open: boolean; total: number; failures: number } {
    return { open: this.isOpen(), total: this.total, failures: this.failures };
  }

  private rollWindowIfNeeded(): void {
    if (Date.now() - this.windowStart > 60_000) {
      this.windowStart = Date.now();
      this.total = 0;
      this.failures = 0;
    }
  }
}

class RazorpayAdapter implements PaymentGatewayAdapter {
  name = 'razorpay';
  private client: Razorpay | null = null;

  private getClient(): Razorpay {
    if (!this.client) {
      this.client = new Razorpay({
        key_id: process.env.RAZORPAY_KEY_ID || 'rzp_test_mock',
        key_secret: process.env.RAZORPAY_KEY_SECRET || 'rzp_secret_mock',
      });
    }
    return this.client;
  }

  isConfigured(): boolean {
    return isRazorpayConfigured();
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const rzpOrder: any = await this.getClient().orders.create({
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

  verifySignature(params: { orderId: string; paymentId: string; signature: string }): boolean {
    return verifyRazorpayPaymentSignature(
      params.orderId,
      params.paymentId,
      params.signature,
      process.env.RAZORPAY_KEY_SECRET || ''
    );
  }

  async fetchOrderPaymentStatus(gatewayOrderId: string): Promise<GatewayPaymentStatus> {
    if (!this.isConfigured() || !gatewayOrderId) {
      return { status: 'unknown' };
    }
    try {
      const paymentsResp: any = await this.getClient().orders.fetchPayments(gatewayOrderId);
      const items: any[] = Array.isArray(paymentsResp?.items) ? paymentsResp.items : [];
      const captured = items.find((p) => p.status === 'captured');
      if (captured) return { status: 'captured', paymentId: captured.id };
      const authorized = items.find((p) => p.status === 'authorized');
      if (authorized) return { status: 'authorized', paymentId: authorized.id };
      if (items.length > 0 && items.every((p) => p.status === 'failed')) {
        return { status: 'failed', paymentId: items[0].id };
      }
      return { status: 'pending' };
    } catch {
      return { status: 'unknown' };
    }
  }
}

class CashfreeFallbackAdapter implements PaymentGatewayAdapter {
  name = 'cashfree';

  isConfigured(): boolean {
    return Boolean(process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY);
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const orderId = `cf_${input.receipt}`;
    return {
      gateway: this.name,
      gatewayOrderId: orderId,
      raw: { id: orderId, amount: input.amountInPaise, currency: input.currency },
    };
  }

  verifySignature(): boolean {
    return this.isConfigured();
  }

  async fetchOrderPaymentStatus(): Promise<GatewayPaymentStatus> {
    return { status: 'unknown' };
  }
}

export class PaymentRouterService {
  private primary: PaymentGatewayAdapter = new RazorpayAdapter();
  private secondary: PaymentGatewayAdapter = new CashfreeFallbackAdapter();
  private breakers = new Map<string, CircuitBreaker>([
    ['razorpay', new CircuitBreaker()],
    ['cashfree', new CircuitBreaker()],
  ]);

  registerAdapters(primary: PaymentGatewayAdapter, secondary?: PaymentGatewayAdapter): void {
    this.primary = primary;
    if (secondary) this.secondary = secondary;
    this.breakers.set(primary.name, new CircuitBreaker());
    if (secondary) this.breakers.set(secondary.name, new CircuitBreaker());
  }

  isAnyGatewayConfigured(): boolean {
    return this.primary.isConfigured() || this.secondary.isConfigured();
  }

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult> {
    const primaryBreaker = this.breakers.get(this.primary.name) || new CircuitBreaker();
    if (this.primary.isConfigured() && !primaryBreaker.isOpen()) {
      try {
        const res = await this.primary.createOrder(input);
        primaryBreaker.recordSuccess();
        return res;
      } catch (err) {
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

  async fetchOrderPaymentStatus(gatewayOrderId: string, gatewayName?: string | null): Promise<GatewayPaymentStatus> {
    if (gatewayName && gatewayName === this.secondary.name) {
      return this.secondary.fetchOrderPaymentStatus(gatewayOrderId);
    }
    return this.primary.fetchOrderPaymentStatus(gatewayOrderId);
  }

  getHealth(): Record<string, { configured: boolean; circuit: { open: boolean; total: number; failures: number } }> {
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
