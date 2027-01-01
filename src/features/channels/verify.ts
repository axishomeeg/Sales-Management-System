// Proof that a message really comes from the store. Server code only.
import { createHmac, createHash, timingSafeEqual } from 'node:crypto';
import type { ChannelProvider } from './types';

const same = (a: string, b: string) => {
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
};

/**
 * Shopify signs the body (X-Shopify-Hmac-SHA256). EasyOrders sends the webhook's secret itself in a
 * `secret` header.
 */
export function verifyStore(provider: ChannelProvider, headers: Headers, rawBody: string, secret: string): boolean {
  if (!secret) return false;
  if (provider === 'shopify') {
    const signature = headers.get('x-shopify-hmac-sha256') ?? '';
    return signature !== '' && same(signature, createHmac('sha256', secret).update(rawBody, 'utf8').digest('base64'));
  }
  const sent = headers.get('secret') ?? '';
  return sent !== '' && same(sent, secret);
}

export const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex');
