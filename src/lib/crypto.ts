// Integration keys are encrypted before they are stored, with a secret that exists only on the web server
// (SETTINGS_ENCRYPTION_KEY). Whoever reads the database sees ciphertext only. Server code only.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

function masterKey(): Buffer {
  const secret = process.env.SETTINGS_ENCRYPTION_KEY ?? '';
  if (secret.length < 32) throw new Error('SETTINGS_ENCRYPTION_KEY_MISSING');
  return createHash('sha256').update(secret).digest();
}

export function hasMasterKey(): boolean {
  return (process.env.SETTINGS_ENCRYPTION_KEY ?? '').length >= 32;
}

/** A second secret made from the master key, for one purpose. */
export function deriveKey(purpose: string): string {
  return createHmac('sha256', masterKey()).update(purpose).digest('hex');
}

/** `context` (the provider name) is authenticated, so one stored key cannot be swapped for another. */
export function encryptSecret(plain: string, context: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

export function decryptSecret(stored: string, context: string): string {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== 'v1' || !iv || !tag || data === undefined) throw new Error('BAD_SECRET');
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
