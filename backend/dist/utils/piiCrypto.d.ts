/**
 * Encrypts sensitive PII fields (bank account numbers, PAN, UPI) at rest using AES-256-GCM.
 * Idempotent: already-encrypted values (`enc:v1:...`) are returned untouched.
 */
export declare function encryptPii(value: string | null | undefined): string | null | undefined;
/**
 * Decrypts AES-256-GCM PII values (`enc:v1:...`) and cleanly passes through legacy plaintext values.
 */
export declare function decryptPii(value: string | null | undefined): string | null | undefined;
export declare function maskAccountNumber(value: string | null | undefined): string | null;
export declare function maskPan(value: string | null | undefined): string | null;
export declare function maskUpi(value: string | null | undefined): string | null;
//# sourceMappingURL=piiCrypto.d.ts.map