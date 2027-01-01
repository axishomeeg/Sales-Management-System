// Turns what a connection sends into InboundEvent[]. Pure functions: no database, no network.
// Unknown things are skipped or marked "other"; nothing here invents a message text.
import { normalizePhone } from '@/lib/phone';
import type { InboundEvent, Provider } from './types';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 4000): string | undefined => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s ? s.slice(0, max) : undefined;
};
const phoneOf = (v: unknown) => normalizePhone(text(v, 30) ?? '');
/** Unix seconds (Meta) or an ISO time. */
const timeOf = (v: unknown): string | undefined => {
  const s = text(v, 40);
  if (!s) return undefined;
  const d = new Date(/^\d{9,11}$/.test(s) ? Number(s) * 1000 : s);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const DELIVERY = new Set(['sent', 'delivered', 'read', 'failed']);
const MEDIA = new Set(['image', 'document', 'audio', 'video', 'sticker']);
const KINDS = new Set(['text', 'template', 'image', 'document', 'audio', 'video', 'sticker', 'location', 'contact', 'button', 'other']);

function metaMessage(raw: unknown, direction: 'in' | 'out', phone: string, name?: string): InboundEvent | null {
  const m = obj(raw);
  const type = text(m.type, 30) ?? 'other';
  if (!phone || type === 'reaction') return null;
  const base = { type: 'message' as const, direction, phone, name, ref: text(m.id, 200), at: timeOf(m.timestamp), source: direction === 'out' ? 'business_app' : 'whatsapp' };
  if (type === 'text') return { ...base, kind: 'text', body: text(obj(m.text).body) };
  if (MEDIA.has(type)) {
    const media = obj(m[type]);
    return { ...base, kind: type, body: text(media.caption), media_id: text(media.id, 200), media_mime: text(media.mime_type, 100), media_name: text(media.filename, 200) };
  }
  if (type === 'location') {
    const l = obj(m.location);
    return { ...base, kind: 'location', body: [text(l.name, 200), text(l.address, 300), `${text(l.latitude, 20) ?? ''},${text(l.longitude, 20) ?? ''}`].filter(Boolean).join(' — ') };
  }
  if (type === 'button') return { ...base, kind: 'button', body: text(obj(m.button).text, 200) };
  if (type === 'interactive') {
    const i = obj(m.interactive);
    return { ...base, kind: 'button', body: text(obj(i.button_reply).title, 200) ?? text(obj(i.list_reply).title, 200) };
  }
  if (type === 'contacts') return { ...base, kind: 'contact' };
  return { ...base, kind: 'other' };
}

/** Meta WhatsApp Cloud API webhooks; providers that forward the same JSON work too. */
export function parseMeta(body: unknown): InboundEvent[] {
  const out: InboundEvent[] = [];
  for (const entry of list(obj(body).entry)) {
    for (const change of list(obj(entry).changes)) {
      const value = obj(obj(change).value);
      const names = new Map(list(value.contacts).map((c) => [phoneOf(obj(c).wa_id), text(obj(obj(c).profile).name, 120)]));
      for (const raw of list(value.messages)) {
        const phone = phoneOf(obj(raw).from);
        const e = metaMessage(raw, 'in', phone, names.get(phone));
        if (e) out.push(e);
      }
      // Messages typed on the company's phone (only when the number is shared between the app and the API).
      for (const raw of list(value.message_echoes)) {
        const e = metaMessage(raw, 'out', phoneOf(obj(raw).to));
        if (e) out.push(e);
      }
      for (const raw of list(value.statuses)) {
        const s = obj(raw);
        const status = text(s.status, 20) ?? '';
        const phone = phoneOf(s.recipient_id);
        if (!DELIVERY.has(status) || !phone) continue;
        const err = obj(list(s.errors)[0]);
        out.push({ type: 'status', ref: text(s.id, 200), phone, status, at: timeOf(s.timestamp), error: text(err.title, 300) ?? text(err.message, 300) });
      }
    }
  }
  return out;
}

/**
 * EasyConfirm webhooks. Their events carry no message text: `message.status` covers template messages
 * sent through their API, the `order.*` events describe the order and the customer's button.
 */
export function parseEasyConfirm(body: unknown): InboundEvent[] {
  const root = obj(body);
  const event = text(root.event, 40) ?? '';
  const data = obj(root.data);
  if (event === 'message.status') {
    const status = text(data.status, 20) ?? '';
    const phone = phoneOf(data.phone);
    const ref = text(data.wamid, 200);
    const external = text(data.messageId, 200);
    if (!DELIVERY.has(status) || !phone || (!ref && !external)) return [];
    return [{ type: 'status', ref, external_ref: external, phone, status, at: timeOf(data.statusAt) ?? timeOf(root.timestamp), error: text(obj(data.error).title, 300), template_name: text(data.template, 120), template_language: text(data.language, 12) }];
  }
  if (!['order.created', 'order.confirmed', 'order.canceled', 'order.failed'].includes(event)) return [];
  const phone = phoneOf(data.customerPhone);
  if (!phone) return [];
  // The button answer is read only on the events it belongs to; later events may still carry an old one.
  const answer = (text(data.customerAction, 40) ?? '').toLowerCase();
  const action =
    event === 'order.confirmed' && /^(approv|confirm)/.test(answer) ? 'approved'
    : event === 'order.canceled' && /^cancel/.test(answer) ? 'canceled'
    : undefined;
  return [{ type: 'order', event, order_ref: text(data.externalOrderId, 100) ?? '', order_id_external: text(data.id, 100), phone, name: text(data.customerName, 120), action, reason: text(data.failureReason, 200), at: timeOf(root.timestamp) }];
}

/**
 * A plain format for any other provider or middleware (documented in the README):
 * { "events": [ {type:"message", direction, phone, text, kind, id, time, ...}, {type:"status", id, phone, status, time, error} ] }
 * A provider that forwards Meta's JSON is understood as such.
 */
export function parseGeneric(body: unknown): InboundEvent[] {
  if (obj(body).object === 'whatsapp_business_account') return parseMeta(body);
  const out: InboundEvent[] = [];
  for (const raw of list(obj(body).events)) {
    const e = obj(raw);
    const phone = phoneOf(e.phone);
    if (!phone) continue;
    if (e.type === 'status') {
      const status = text(e.status, 20) ?? '';
      if (DELIVERY.has(status)) out.push({ type: 'status', ref: text(e.id, 200), external_ref: text(e.ref, 200), phone, status, at: timeOf(e.time), error: text(e.error, 300), template_name: text(e.template, 120), template_language: text(e.language, 12) });
    } else if (e.type === 'message') {
      const media = obj(e.media);
      const kind = text(e.kind, 20) ?? (e.template ? 'template' : 'text');
      const variables = Object.fromEntries(Object.entries(obj(e.variables)).slice(0, 30).map(([k, v]) => [k.slice(0, 60), text(v, 500) ?? '']));
      out.push({
        type: 'message', direction: e.direction === 'out' ? 'out' : 'in', phone, name: text(e.name, 120), kind: KINDS.has(kind) ? kind : 'other', body: text(e.text),
        ref: text(e.id, 200), external_ref: text(e.ref, 200), at: timeOf(e.time), order_ref: text(e.order, 100),
        template_name: text(e.template, 120), template_language: text(e.language, 12), variables: Object.keys(variables).length ? variables : undefined,
        media_id: text(media.id, 200), media_mime: text(media.mime, 100), media_name: text(media.name, 200),
      });
    }
  }
  return out;
}

export function parseWebhook(provider: Provider, body: unknown): InboundEvent[] {
  if (provider === 'easyconfirm') return parseEasyConfirm(body);
  return provider === 'whatsapp' ? parseMeta(body) : parseGeneric(body);
}
