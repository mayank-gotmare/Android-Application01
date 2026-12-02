/**
 * Extracts a clean relative object path from either a raw path or an existing Supabase storage URL.
 */
export declare function extractStorageObjectPath(storedValue: string, bucket?: string): string;
/**
 * Uploads a private KYC file to Supabase Storage and returns its relative object path
 * (never a permanent world-readable public URL).
 */
export declare const uploadFile: (buffer: Buffer, bucket: string, path: string, mimeType: string) => Promise<string>;
/**
 * Generates a short-lived signed URL for private KYC documents stored in the `documents` bucket.
 */
export declare function getSignedDocumentUrl(storedValue: string | null | undefined, bucket?: string, expiresInSeconds?: number): Promise<string | null>;
//# sourceMappingURL=storage.d.ts.map