// The WhatsApp Business API: Meta's Cloud API, or 360dialog, which takes the same messages at its own
// address with its own key. Server code only. Nothing here runs until the manager saves a key.
import type { Outbound, SendAnswer } from './send';
import type { WaVendor } from './types';

export type WaConfig = { vendor: WaVendor; phoneNumberId: string | null; token: string };
type Fetch = typeof fetch;

const GRAPH = 'https://graph.facebook.com/v26.0';
const D360 = 'https://waba-v2.360dialog.io';
const TIMEOUT = 15_000;

const baseOf = (c: WaConfig) => (c.vendor === 'meta' ? GRAPH : D360);
const authOf = (c: WaConfig): Record<string, string> => (c.vendor === 'meta' ? { Authorization: `Bearer ${c.token}` } : { 'D360-API-KEY': c.token });

/** Numbers are stored as 01XXXXXXXXX; the API wants the country code. */
export const internationalPhone = (phone: string) => `+${phone.startsWith('0') ? `2${phone}` : phone}`;

export function sendRequest(c: WaConfig, m: Outbound): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const content = m.template
    ? {
        type: 'template',
        template: {
          name: m.template.name,
          language: { code: m.template.language },
          ...(m.template.parameters.length ? { components: [{ type: 'body', parameters: m.template.parameters.map((text) => ({ type: 'text', text })) }] } : {}),
        },
      }
    : { type: 'text', text: { preview_url: true, body: m.text } };
  return {
    url: c.vendor === 'meta' ? `${GRAPH}/${encodeURIComponent(c.phoneNumberId ?? '')}/messages` : `${D360}/messages`,
    headers: { ...authOf(c), 'Content-Type': 'application/json' },
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: internationalPhone(m.phone), ...content },
  };
}

/** The refusals a person can do something about, in words; the rest as WhatsApp said them. */
export function whatsappError(status: number, data: unknown): string {
  const e = (data as { error?: { code?: number; message?: string; error_data?: { details?: string } } } | null)?.error;
  if (status === 401 || e?.code === 190) return 'مفتاح واتساب API غير صحيح أو انتهى: حدّثه من الإعدادات';
  if (e?.code === 131047) return 'عدّى أكتر من 24 ساعة على آخر رسالة من العميل: ابعت قالب معتمد';
  if (e?.code === 132000) return 'عدد خانات القالب هنا مختلف عن القالب المعتمد في واتساب';
  if (e?.code === 132001) return 'القالب مش موجود عند واتساب بالاسم أو اللغة دي';
  const detail = e?.error_data?.details || e?.message;
  return `واتساب رفض الرسالة${detail ? `: ${detail}` : ''} (${e?.code ?? status})`;
}

export async function sendMessage(c: WaConfig, m: Outbound, http: Fetch = fetch): Promise<SendAnswer> {
  const request = sendRequest(c, m);
  const res = await http(request.url, { method: 'POST', headers: request.headers, body: JSON.stringify(request.body), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) return { error: whatsappError(res.status, data) };
  const wamid = (data as { messages?: { id?: string }[] } | null)?.messages?.[0]?.id;
  // "Accepted" only: delivery and reading arrive later on the webhook, by this id.
  return wamid ? { wamid } : { error: 'رد غير متوقع من واتساب: اتأكد من الموبايل قبل ما تعيد الإرسال' };
}

/** A read-only call that fails when the key (or Meta's phone number ID) is wrong. Sends nothing. */
export async function testConnection(c: WaConfig, http: Fetch = fetch): Promise<{ ok: true } | { error: string }> {
  const url = c.vendor === 'meta' ? `${GRAPH}/${encodeURIComponent(c.phoneNumberId ?? '')}?fields=display_phone_number` : `${D360}/v1/configs/webhook`;
  try {
    const res = await http(url, { headers: authOf(c), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
    if (res.ok) return { ok: true };
    return { error: whatsappError(res.status, await res.json().catch(() => null)).replace('رفض الرسالة', 'رفض الاتصال') };
  } catch {
    return { error: 'واتساب مش بيرد، حاول تاني' };
  }
}

/** 360dialog only: tells it where to deliver, with the shared secret in a header. */
export async function register360Webhook(c: WaConfig, address: string, secret: string, http: Fetch = fetch): Promise<{ ok: true } | { error: string }> {
  try {
    const res = await http(`${D360}/v1/configs/webhook`, {
      method: 'POST',
      headers: { ...authOf(c), 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: address, headers: { 'X-Webhook-Secret': secret } }),
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT),
    });
    return res.ok ? { ok: true } : { error: `360dialog رفض العنوان (${res.status})` };
  } catch {
    return { error: '360dialog مش بيرد، حاول تاني' };
  }
}

/** Where to download a file from. Only Meta's own file host is accepted, so the key never goes elsewhere. */
export function mediaDownloadUrl(vendor: WaVendor, link: string): string | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.fbsbx.com')) return null;
  return vendor === '360dialog' ? `${D360}${url.pathname}${url.search}` : url.href;
}

/** An attachment of a received message. WhatsApp keeps files for a limited time only. */
export async function fetchMedia(c: WaConfig, mediaId: string, range: string | null, http: Fetch = fetch): Promise<Response | null> {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(mediaId)) return null;
  const info = await http(`${baseOf(c)}/${mediaId}`, { headers: authOf(c), cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT) });
  if (!info.ok) return null;
  const link = ((await info.json().catch(() => null)) as { url?: string } | null)?.url;
  const url = link ? mediaDownloadUrl(c.vendor, link) : null;
  if (!url) return null;
  // Audio and video players ask for parts of the file.
  const headers = { ...authOf(c), ...(range && /^bytes=\d*-\d*$/.test(range) ? { Range: range } : {}) };
  const file = await http(url, { headers, cache: 'no-store' });
  return file.ok ? file : null;
}

const INLINE = new Set(['image/jpeg', 'image/png', 'image/webp', 'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/amr', 'video/mp4', 'video/3gpp']);

/** Only pictures, sound and video open in the page; everything else is downloaded as a file. */
export function mediaHeaders(mime: string | null, name: string | null): Record<string, string> {
  const type = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  const inline = INLINE.has(type);
  const file = (name ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 120) || 'attachment';
  return {
    'Content-Type': inline || type === 'application/pdf' ? type : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=3600',
  };
}
