// Proof that a webhook really comes from the provider. Server code only.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Provider } from './types';

const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/**
 * whatsapp: Meta signs the body with the app secret (X-Hub-Signature-256). 360dialog does not sign; it
 *   returns the header we registered with it, X-Webhook-Secret.
 * easyconfirm: signs the body with the webhook's secret (X-EasyConfirm-Signature).
 * generic: sends the shared secret itself in X-Webhook-Secret.
 */
export function verifyWebhook(provider: Provider, headers: Headers, rawBody: string, secret: string): boolean {
  if (!secret) return false;
  if (provider === 'generic' || (provider === 'whatsapp' && !headers.has('x-hub-signature-256'))) {
    const sent = headers.get('x-webhook-secret') ?? '';
    return sent !== '' && same(sent, secret);
  }
  const sent = headers.get(provider === 'whatsapp' ? 'x-hub-signature-256' : 'x-easyconfirm-signature') ?? '';
  return sent !== '' && same(sent, `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`);
}
