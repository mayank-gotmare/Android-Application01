import { Queue, Worker } from '../utils/memoryQueue.js';
export declare const orderDelayQueue: Queue;
/**
 * Schedules both the T+60s IVR unacknowledged-order check and the T+5m auto-cancel timeout.
 */
export declare function scheduleOrderAckAndTimeout(orderId: string, timeoutMins?: number): Promise<void>;
/**
 * Triggers an automated IVR voice call fallback if an order remains unacknowledged at T+60s.
 */
export declare function triggerIvrVoiceFallback(orderId: string): Promise<{
    triggered: boolean;
    reason?: string;
}>;
/**
 * Dispatches an HMAC-SHA256 signed webhook to a restaurant's configured `pos_webhook_url`.
 */
export declare function dispatchPosWebhook(restaurantId: string, event: string, payload: Record<string, any>): Promise<{
    sent: boolean;
    status?: number;
}>;
export declare const orderDelayWorker: Worker;
//# sourceMappingURL=delayQueue.d.ts.map