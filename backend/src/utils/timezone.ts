const INDIA_TIMEZONE = 'Asia/Kolkata';

/**
 * Formats a Date into an ISO-like calendar date key (YYYY-MM-DD) in Asia/Kolkata (IST).
 */
export function indiaDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: INDIA_TIMEZONE }).format(date);
}

/**
 * Returns the UTC Date representing 00:00:00.000 IST for the calendar day containing `date`.
 */
export function getIndiaDayStart(date: Date = new Date()): Date {
  return new Date(`${indiaDateKey(date)}T00:00:00.000+05:30`);
}

/**
 * Returns the UTC Date representing 23:59:59.999 IST for the calendar day containing `date`.
 */
export function getIndiaDayEnd(date: Date = new Date()): Date {
  return new Date(`${indiaDateKey(date)}T23:59:59.999+05:30`);
}

/**
 * Shifts a Date by whole days (safe for IST because Asia/Kolkata does not observe DST).
 */
export function shiftIndiaDays(date: Date, deltaDays: number): Date {
  return new Date(date.getTime() + deltaDays * 24 * 60 * 60 * 1000);
}
