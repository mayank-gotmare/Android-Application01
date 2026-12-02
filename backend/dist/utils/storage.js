import { supabase } from './supabase.js';
const DEFAULT_PRIVATE_BUCKET = 'documents';
const DEFAULT_SIGNED_URL_TTL_SECONDS = 3600;
/**
 * Extracts a clean relative object path from either a raw path or an existing Supabase storage URL.
 */
export function extractStorageObjectPath(storedValue, bucket = DEFAULT_PRIVATE_BUCKET) {
    const trimmed = String(storedValue || '').trim();
    if (!trimmed.startsWith('http'))
        return trimmed;
    for (const marker of [`/object/public/${bucket}/`, `/object/sign/${bucket}/`, `/${bucket}/`]) {
        const idx = trimmed.indexOf(marker);
        if (idx !== -1) {
            return trimmed.slice(idx + marker.length).split('?')[0] || trimmed;
        }
    }
    return trimmed;
}
/**
 * Uploads a private KYC file to Supabase Storage and returns its relative object path
 * (never a permanent world-readable public URL).
 */
export const uploadFile = async (buffer, bucket, path, mimeType) => {
    const { error } = await supabase
        .storage
        .from(bucket)
        .upload(path, buffer, {
        contentType: mimeType,
        upsert: true,
    });
    if (error) {
        console.error('Supabase upload error:', error);
        throw new Error(`Failed to upload file to Supabase: ${error.message}`);
    }
    return path;
};
/**
 * Generates a short-lived signed URL for private KYC documents stored in the `documents` bucket.
 */
export async function getSignedDocumentUrl(storedValue, bucket = DEFAULT_PRIVATE_BUCKET, expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS) {
    if (!storedValue)
        return null;
    const objectPath = extractStorageObjectPath(storedValue, bucket);
    if (objectPath.startsWith('http')) {
        return objectPath;
    }
    try {
        const { data, error } = await supabase
            .storage
            .from(bucket)
            .createSignedUrl(objectPath, expiresInSeconds);
        if (!error && data?.signedUrl) {
            return data.signedUrl;
        }
    }
    catch (err) {
        console.warn('[Storage] createSignedUrl failed, returning object path reference:', err);
    }
    return objectPath;
}
//# sourceMappingURL=storage.js.map