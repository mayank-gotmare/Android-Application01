/**
 * Formats a Date into an ISO-like calendar date key (YYYY-MM-DD) in Asia/Kolkata (IST).
 */
export declare function indiaDateKey(date?: Date): string;
/**
 * Returns the UTC Date representing 00:00:00.000 IST for the calendar day containing `date`.
 */
export declare function getIndiaDayStart(date?: Date): Date;
/**
 * Returns the UTC Date representing 23:59:59.999 IST for the calendar day containing `date`.
 */
export declare function getIndiaDayEnd(date?: Date): Date;
/**
 * Shifts a Date by whole days (safe for IST because Asia/Kolkata does not observe DST).
 */
export declare function shiftIndiaDays(date: Date, deltaDays: number): Date;
//# sourceMappingURL=timezone.d.ts.map