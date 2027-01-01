import { describe, expect, it } from 'vitest';
import { planOutbound, windowOpen } from '@/features/messaging/send';
import { templateParameters } from '@/features/messaging/templates';
import { verifyWebhook } from '@/features/messaging/verify';
import { fetchMedia, mediaDownloadUrl, mediaHeaders, sendMessage, sendRequest, testConnection, type WaConfig } from '@/features/messaging/whatsapp';

const meta: WaConfig = { vendor: 'meta', phoneNumberId: '1234567890', token: 'EAAG-token' };
const d360: WaConfig = { vendor: '360dialog', phoneNumberId: null, token: 'd360-key' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const http = (answers: Response[], seen: { url: string; init?: RequestInit }[] = []) =>
  (async (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    return answers.shift()!;
  }) as unknown as typeof fetch;

describe('sending', () => {
  it('builds a text message for each service with its own address and key', () => {
    const a = sendRequest(meta, { phone: '01000000001', text: 'أهلًا' });
    expect(a.url).toBe('https://graph.facebook.com/v26.0/1234567890/messages');
    expect(a.headers.Authorization).toBe('Bearer EAAG-token');
    expect(a.body).toEqual({ messaging_product: 'whatsapp', recipient_type: 'individual', to: '+201000000001', type: 'text', text: { preview_url: true, body: 'أهلًا' } });
    const b = sendRequest(d360, { phone: '966500000000', text: 'hi' });
    expect(b.url).toBe('https://waba-v2.360dialog.io/messages');
    expect(b.headers['D360-API-KEY']).toBe('d360-key');
    expect(b.headers.Authorization).toBeUndefined();
    expect(b.body.to).toBe('+966500000000');
  });

  it('builds an approved template with its values in order', () => {
    const r = sendRequest(meta, { phone: '01000000001', text: '', template: { name: 'deposit', language: 'ar', parameters: ['منى', '200'] } });
    expect(r.body).toMatchObject({ type: 'template', template: { name: 'deposit', language: { code: 'ar' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'منى' }, { type: 'text', text: '200' }] }] } });
    expect(templateParameters('{أ} ثم {ب} ثم {أ}', { أ: 'واحد', ب: 'سطر\nتاني' })).toEqual(['واحد', 'سطر تاني', 'واحد']);
  });

  it('gives the message id, or says why not', async () => {
    const m = { phone: '01000000001', text: 'x' };
    expect(await sendMessage(meta, m, http([json({ messages: [{ id: 'wamid.1' }] })]))).toEqual({ wamid: 'wamid.1' });
    expect(await sendMessage(meta, m, http([json({ error: { code: 131047 } }, 400)]))).toEqual({ error: expect.stringContaining('24 ساعة') });
    expect(await sendMessage(meta, m, http([json({ error: { code: 190 } }, 401)]))).toEqual({ error: expect.stringContaining('مفتاح') });
    expect(await sendMessage(meta, m, http([json({})]))).toEqual({ error: expect.stringContaining('اتأكد') });
  });

  it('tests a key without sending anything', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    expect(await testConnection(meta, http([json({})], seen))).toEqual({ ok: true });
    expect(seen[0]!.init?.method).toBeUndefined();
    expect(await testConnection(d360, http([json({}, 401)]))).toEqual({ error: expect.any(String) });
  });

  const template = { body: 'أهلًا {اسم_العميل}', provider_name: 'hello', language: 'ar' };
  const now = Date.parse('2027-01-01T12:00:00Z');
  const base = { phone: '01000000001', text: 'أهلًا منى', variables: { اسم_العميل: 'منى' }, now };

  it('allows free text only for 24 hours after the customer wrote', () => {
    expect(windowOpen('2027-01-01T11:00:00Z', now)).toBe(true);
    expect(windowOpen('2026-12-31T11:00:00Z', now)).toBe(false);
    expect(windowOpen(null, now)).toBe(false);
    expect(planOutbound({ ...base, text: 'أي كلام', template: null, lastInboundAt: '2027-01-01T11:00:00Z' })).toEqual({ message: { phone: base.phone, text: 'أي كلام' } });
    expect(planOutbound({ ...base, template: null, lastInboundAt: null })).toHaveProperty('error');
    expect(planOutbound({ ...base, template: { ...template, provider_name: null }, lastInboundAt: null })).toHaveProperty('error');
  });

  it('outside the window sends the approved template, unedited and complete', () => {
    expect(planOutbound({ ...base, template, lastInboundAt: null })).toMatchObject({ message: { template: { name: 'hello', parameters: ['منى'] } } });
    expect(planOutbound({ ...base, text: 'أهلًا منى!', template, lastInboundAt: null })).toHaveProperty('error');
    expect(planOutbound({ ...base, variables: {}, template, lastInboundAt: null })).toHaveProperty('error');
  });
});

describe('attachments', () => {
  it('sends the key only to the file host WhatsApp uses', () => {
    const link = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1&hash=a';
    expect(mediaDownloadUrl('meta', link)).toBe(link);
    expect(mediaDownloadUrl('360dialog', link)).toBe('https://waba-v2.360dialog.io/whatsapp_business/attachments/?mid=1&hash=a');
    for (const bad of ['http://lookaside.fbsbx.com/a', 'https://example.com/a', 'https://fbsbx.com.example.com/a', 'nonsense']) expect(mediaDownloadUrl('meta', bad)).toBeNull();
  });

  it('asks for the address then the file, passing a player’s range', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const res = await fetchMedia(meta, '998877', 'bytes=0-1', http([json({ url: 'https://lookaside.fbsbx.com/f' }), new Response('ab', { status: 206 })], seen));
    expect(res?.status).toBe(206);
    expect(seen.map((s) => s.url)).toEqual(['https://graph.facebook.com/v26.0/998877', 'https://lookaside.fbsbx.com/f']);
    expect(seen[1]!.init?.headers).toMatchObject({ Range: 'bytes=0-1', Authorization: 'Bearer EAAG-token' });
    expect(await fetchMedia(meta, '../me', null, http([]))).toBeNull();
  });

  it('opens only pictures, sound and video in the page', () => {
    expect(mediaHeaders('audio/ogg; codecs=opus', null)['Content-Disposition']).toMatch(/^inline/);
    expect(mediaHeaders('text/html', 'x.html')['Content-Type']).toBe('application/octet-stream');
    expect(mediaHeaders('image/svg+xml', 'x.svg')['Content-Disposition']).toMatch(/^attachment/);
    expect(mediaHeaders('application/pdf', 'a"\r\nb.pdf')['Content-Disposition']).not.toMatch(/[\r\n"]/);
  });
});

describe('the WhatsApp webhook', () => {
  it('takes Meta’s signature, or the shared secret 360dialog sends back', () => {
    expect(verifyWebhook('whatsapp', new Headers({ 'x-webhook-secret': 'the-secret' }), '{}', 'the-secret')).toBe(true);
    expect(verifyWebhook('whatsapp', new Headers({ 'x-webhook-secret': 'other' }), '{}', 'the-secret')).toBe(false);
    expect(verifyWebhook('whatsapp', new Headers(), '{}', 'the-secret')).toBe(false);
    // A wrong signature is not rescued by the header.
    expect(verifyWebhook('whatsapp', new Headers({ 'x-hub-signature-256': 'sha256=00', 'x-webhook-secret': 'the-secret' }), '{}', 'the-secret')).toBe(false);
  });
});
