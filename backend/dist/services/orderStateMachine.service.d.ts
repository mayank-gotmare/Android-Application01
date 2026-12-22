export declare class OrderTransitionError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string);
}
export declare const ALLOWED_ORDER_TRANSITIONS: Record<string, string[]>;
export declare function getAllowedActorsForStatus(targetStatus: string): string[];
export interface TransitionOrderInput {
    order: any;
    toStatus: string;
    actorId?: string | null;
    actorRole: string;
    reason?: string | null;
    expectedVersion?: number;
    extraData?: Record<string, any>;
}
/**
 * Centralised optimistic-locked order state machine.
 * Enforces transition matrix, role guards, `WHERE id = ? AND version = ?` locking,
 * append-only `order_status_history`, and atomic `order.status_changed` outbox event.
 */
export declare function transitionOrderStatus(input: TransitionOrderInput): Promise<any>;
//# sourceMappingURL=orderStateMachine.service.d.ts.map