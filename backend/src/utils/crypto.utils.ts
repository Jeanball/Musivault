/**
 * Encryption for secrets stored in the database (currently users' Discogs tokens).
 * AES-256-GCM with a key derived from the `ENCRYPTION_KEY` environment variable.
 * It is deliberately separate from `JWT_SECRET`: rotating that one must not
 * silently invalidate every stored token.
 */

import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
// Fixed salt: the key only needs to be stretched from the env value, and
// a per-value salt would make the derived key differ from one token to the next.
const KEY_SALT = 'musivault-encryption-key';

let cachedKey: { source: string; key: Buffer } | null = null;

/** Whether `ENCRYPTION_KEY` is set and not empty, i.e. whether secrets can be stored. */
export function hasEncryptionKey(): boolean {
    return !!process.env.ENCRYPTION_KEY;
}

function getKey(): Buffer {
    const source = process.env.ENCRYPTION_KEY;
    if (!source) {
        throw new Error('ENCRYPTION_KEY not configured');
    }
    if (!cachedKey || cachedKey.source !== source) {
        cachedKey = { source, key: crypto.scryptSync(source, KEY_SALT, 32) };
    }
    return cachedKey.key;
}

/**
 * Encrypt a string into `iv:authTag:ciphertext` (base64 parts). A fresh random IV is used
 * every time, so encrypting the same text twice gives different values. Any string is fine,
 * including an empty one. The key is read from `ENCRYPTION_KEY` on each call, so changing it
 * takes effect immediately.
 * @throws Error if `ENCRYPTION_KEY` is not configured
 */
export function encryptSecret(plaintext: string): string {
    const iv = crypto.randomBytes(IV_BYTES);
    const cipher = crypto.createCipheriv(ALGORITHM, getKey(), iv, { authTagLength: AUTH_TAG_BYTES });
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), encrypted].map(b => b.toString('base64')).join(':');
}

/**
 * Decrypt a value produced by `encryptSecret`.
 * @throws Error `Malformed encrypted value` if it doesn't have the three parts or the auth tag is not 16 bytes; any other Error
 * if the key is missing or differs from the one used to encrypt, or the value was tampered with
 */
export function decryptSecret(payload: string): string {
    const [iv, authTag, encrypted] = payload.split(':').map(p => Buffer.from(p, 'base64'));
    if (!iv || !authTag || !encrypted) {
        throw new Error('Malformed encrypted value');
    }
    // Node accepts GCM tags of 4 to 16 bytes unless told otherwise, so a truncated tag would
    // verify with far fewer bits of forgery resistance. Insist on the full length we write.
    if (authTag.length !== AUTH_TAG_BYTES) {
        throw new Error('Malformed encrypted value');
    }
    const decipher = crypto.createDecipheriv(ALGORITHM, getKey(), iv, { authTagLength: AUTH_TAG_BYTES });
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
