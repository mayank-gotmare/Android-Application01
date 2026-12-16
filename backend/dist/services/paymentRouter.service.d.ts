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
    verifySignature(params: {
        orderId: string;
        paymentId: string;
        signature: string;
    }): boolean;
    fetchOrderPaymentStatus(gatewayOrderId: string): Promise<GatewayPaymentStatus>;
}
export declare class PaymentRouterService {
    private primary;
    private secondary;
    private breakers;
    registerAdapters(primary: PaymentGatewayAdapter, secondary?: PaymentGatewayAdapter): void;
    isAnyGatewayConfigured(): boolean;
    createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
    fetchOrderPaymentStatus(gatewayOrderId: string, gatewayName?: string | null): Promise<GatewayPaymentStatus>;
    getHealth(): Record<string, {
        configured: boolean;
        circuit: {
            open: boolean;
            total: number;
            failures: number;
        };
    }>;
}
export declare const paymentRouter: PaymentRouterService;
//# sourceMappingURL=paymentRouter.service.d.ts.map