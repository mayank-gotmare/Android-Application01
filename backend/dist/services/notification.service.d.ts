/**
 * Parses `FIREBASE_SERVICE_ACCOUNT_KEY` from raw JSON or base64-encoded JSON
 * and normalizes escaped newlines in `private_key`.
 */
export declare function parseFirebaseServiceAccount(raw?: string): Record<string, any> | null;
export declare function isFirebaseAdminConfigured(): boolean;
export declare function sendPushNotification(userId: string, title: string, body: string, data?: Record<string, string>): Promise<boolean>;
export declare function createNotification(recipientId: string, recipientType: 'customer' | 'restaurant_partner' | 'delivery_partner' | 'admin', type: string, title: string, body: string, data?: any): Promise<{
    type: string;
    id: string;
    created_at: Date;
    data: import("@prisma/client/runtime/client").JsonValue | null;
    recipient_type: import("@prisma/client").$Enums.RecipientType;
    recipient_id: string;
    title: string;
    body: string;
    is_read: boolean;
}>;
/**
 * Checks whether `now` (in HH:MM 24h format) falls inside `[startHHMM, endHHMM]`,
 * supporting overnight ranges like `22:00` to `07:00`.
 */
export declare function isWithinQuietHours(startHHMM?: string | null, endHHMM?: string | null, now?: Date): boolean;
export declare function claimNotificationChannel(eventId: string | undefined, channel: string): Promise<boolean>;
export interface MultiChannelDispatchInput {
    userId: string;
    userRole: 'customer' | 'restaurant_partner' | 'delivery_partner' | 'admin';
    eventId?: string;
    priority?: 'transactional' | 'marketing';
    title: string;
    body: string;
    data?: Record<string, any>;
    smsFallback?: (phone: string, text: string) => Promise<boolean>;
}
/**
 * Dispatches notifications with priority separation, user preference & quiet-hour checks,
 * Redis event deduplication, and automatic Push -> SMS fallback on transactional alerts.
 */
export declare function dispatchNotificationWithFallback(input: MultiChannelDispatchInput): Promise<{
    delivered: boolean;
    channel: string;
    skippedReason?: string;
}>;
//# sourceMappingURL=notification.service.d.ts.map