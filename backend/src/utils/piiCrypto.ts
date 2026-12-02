import crypto from 'node:crypto';
import { getJwtSecret } from './jwt.js';

const ENC_PREFIX = 'enc:v1:';

function deriveKey(): Buffer {
  const material = process.env.PII_ENCRYPTION_KEY || getJwtSecret();
  return crypto.createHash('sha256').update(`${material}|tastifyy-pii-v1`).digest();
}

/**
 * Encrypts sensitive PII fields (bank account numbers, PAN, UPI) at rest using AES-256-GCM.
 * Idempotent: already-encrypted values (`enc:v1:...`) are returned untouched.
 */
export function encryptPii(value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined) return value;
  const trimmed = String(value).trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith(ENC_PREFIX)) return trimmed;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(), iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypts AES-256-GCM PII values (`enc:v1:...`) and cleanly passes through legacy plaintext values.
 */
export function decryptPii(value: string | null | undefined): string | null | undefined {
  if (value === null || value === undefined || typeof value !== 'string') return value;
  if (!value.startsWith(ENC_PREFIX)) return value;

  try {
    const rest = value.slice(ENC_PREFIX.length);
    const [ivHex, tagHex, cipherHex] = rest.split(':');
    if (!ivHex || !tagHex || !cipherHex) return value;

    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      deriveKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return value;
  }
}

export function maskAccountNumber(value: string | null | undefined): string | null {
  const plain = decryptPii(value);
  if (!plain) return null;
  const str = String(plain).trim();
  if (str.length <= 4) return '•'.repeat(str.length);
  return `${'•'.repeat(Math.max(4, str.length - 4))}${str.slice(-4)}`;
}

export function maskPan(value: string | null | undefined): string | null {
  const plain = decryptPii(value);
  if (!plain) return null;
  const str = String(plain).trim();
  if (str.length < 5) return '•••••';
  return `${str.slice(0, 2)}${'•'.repeat(str.length - 5)}${str.slice(-3)}`;
}

export function maskUpi(value: string | null | undefined): string | null {
  const plain = decryptPii(value);
  if (!plain) return null;
  const str = String(plain).trim();
  const atIndex = str.indexOf('@');
  if (atIndex <= 1) return '***';
  const prefix = str.slice(0, Math.min(2, atIndex));
  const domain = str.slice(atIndex);
  return `${prefix}•••${domain}`;
}
