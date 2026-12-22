import { Worker } from '../utils/memoryQueue.js';
/**
 * Atomically cancels a timed-out order, refunds online captures, restores stock,
 * cancels open rider assignments, and records a nullable-admin system audit entry.
 */
export declare function cancelTimedOutOrder(orderId: string, allowedStatuses?: string[]): Promise<boolean>;
export declare const orderTimeoutWorker: Worker;
export declare const payoutWorker: Worker;
export declare const smsWorker: Worker;
export declare const notificationWorker: Worker;
export declare const whatsappWorker: Worker;
export declare const assignmentWorker: Worker;
export declare const refundWorker: Worker;
export declare const menuImportWorker: Worker;
export declare const transactionalNotificationWorker: Worker;
export declare const marketingNotificationWorker: Worker;
//# sourceMappingURL=workers.d.ts.map