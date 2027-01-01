import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseEasyConfirm, parseGeneric, parseMeta, parseWebhook } from '@/features/messaging/adapters';
import { deliver } from '@/features/messaging/send';
import { fillTemplate, orderVariables, waLink, type TemplateOrder } from '@/features/messaging/templates';
import { verifyWebhook } from '@/features/messaging/verify';

// All numbers, names and ids below are made up.
const meta = (value: object) => ({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value }] }] });

describe('WhatsApp (Meta format)', () => {
  it('reads an incoming text with the sender name', () => {
    const [e] = parseMeta(meta({ contacts: [{ wa_id: '201000000001', profile: { name: 'Test' } }], messages: [{ from: '201000000001', id: 'wamid.1', timestamp: '1750000000', type: 'text', text: { body: 'مرحبا' } }] }));
    expect(e).toMatchObject({ type: 'message', direction: 'in', phone: '01000000001', name: 'Test', kind: 'text', body: 'مرحبا', ref: 'wamid.1' });
    expect(e && 'at' in e && e.at).toBe(new Date(1750000000 * 1000).toISOString());
  });

  it('keeps media details, captions and button answers', () => {
    const events = parseMeta(meta({ messages: [
      { from: '201000000001', id: 'a', type: 'image', image: { id: 'm1', mime_type: 'image/jpeg', caption: 'الإيصال' } },
      { from: '201000000001', id: 'b', type: 'audio', audio: { id: 'm2', mime_type: 'audio/ogg' } },
      { from: '201000000001', id: 'c', type: 'interactive', interactive: { button_reply: { title: 'تأكيد' } } },
      { from: '201000000001', id: 'd', type: 'reaction', reaction: { emoji: '👍' } },
      { from: '201000000001', id: 'e', type: 'something_new' },
    ] }));
    expect(events.map((e) => (e.type === 'message' ? e.kind : ''))).toEqual(['image', 'audio', 'button', 'other']);
    expect(events[0]).toMatchObject({ body: 'الإيصال', media_id: 'm1', media_mime: 'image/jpeg' });
    expect(events[1]).not.toHaveProperty('body', expect.anything());
  });

  it('reads delivery reports and the phone app copies', () => {
    const body = { object: 'whatsapp_business_account', entry: [{ changes: [
      { field: 'messages', value: { statuses: [{ id: 'w1', status: 'failed', timestamp: '1750000000', recipient_id: '201000000002', errors: [{ code: 1, title: 'blocked' }] }, { id: 'w2', status: 'weird', recipient_id: '201000000002' }] } },
      { field: 'smb_message_echoes', value: { message_echoes: [{ from: '2010', to: '201000000002', id: 'w3', type: 'text', text: { body: 'من الموبايل' } }] } },
    ] }] };
    const events = parseMeta(body);
    expect(events).toContainEqual(expect.objectContaining({ type: 'status', ref: 'w1', status: 'failed', error: 'blocked', phone: '01000000002' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'message', direction: 'out', phone: '01000000002', body: 'من الموبايل', source: 'business_app' }));
    expect(events).toHaveLength(2);
  });

  it('survives junk', () => {
    for (const junk of [null, 1, 'x', [], {}, { entry: 'x' }, { entry: [null] }]) expect(parseMeta(junk)).toEqual([]);
  });
});

describe('EasyConfirm', () => {
  it('a delivery status has ids and template name but no text', () => {
    const [e] = parseEasyConfirm({ event: 'message.status', timestamp: '2026-01-01T10:00:00Z', data: { messageId: 'ec1', wamid: 'wamid.9', phone: '+201000000003', template: 'order_update', language: 'ar', status: 'delivered', statusAt: '2026-01-01T10:00:05Z', error: null } });
    expect(e).toEqual({ type: 'status', ref: 'wamid.9', external_ref: 'ec1', phone: '01000000003', status: 'delivered', at: '2026-01-01T10:00:05.000Z', error: undefined, template_name: 'order_update', template_language: 'ar' });
  });

  it("reads the customer's button only on the matching event", () => {
    const order = (event: string, customerAction: string | null) => parseEasyConfirm({ event, data: { id: 'o1', externalOrderId: 'AX-00001', customerPhone: '201000000003', customerName: 'Test', customerAction } })[0];
    expect(order('order.confirmed', 'approved')).toMatchObject({ type: 'order', action: 'approved', order_ref: 'AX-00001', order_id_external: 'o1' });
    expect(order('order.canceled', 'canceled')).toMatchObject({ action: 'canceled' });
    expect(order('order.canceled', 'approved')).not.toHaveProperty('action', 'approved');
    expect(order('order.created', 'approved')).not.toHaveProperty('action', 'approved');
    expect(parseEasyConfirm({ event: 'order.unknown', data: { customerPhone: '201000000003' } })).toEqual([]);
  });
});

describe('generic format', () => {
  it('reads messages and statuses, and Meta JSON when a provider forwards it', () => {
    const events = parseGeneric({ events: [
      { type: 'message', direction: 'out', phone: '01000000004', text: 'أهلا', id: 'g1', template: 't', variables: { a: 1 }, order: 'AX-00002' },
      { type: 'status', id: 'g1', phone: '01000000004', status: 'read' },
      { type: 'message', phone: '', text: 'no phone' },
    ] });
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ direction: 'out', kind: 'template', body: 'أهلا', variables: { a: '1' }, order_ref: 'AX-00002' });
    expect(parseWebhook('generic', meta({ messages: [{ from: '201000000004', id: 'x', type: 'text', text: { body: 'b' } }] }))).toHaveLength(1);
  });
});

describe('signatures', () => {
  const raw = '{"a":1}';
  const hex = createHmac('sha256', 'the-secret').update(raw).digest('hex');
  it('accepts only the right signature in the right header', () => {
    expect(verifyWebhook('whatsapp', new Headers({ 'x-hub-signature-256': `sha256=${hex}` }), raw, 'the-secret')).toBe(true);
    expect(verifyWebhook('easyconfirm', new Headers({ 'x-easyconfirm-signature': `sha256=${hex}` }), raw, 'the-secret')).toBe(true);
    expect(verifyWebhook('easyconfirm', new Headers({ 'x-hub-signature-256': `sha256=${hex}` }), raw, 'the-secret')).toBe(false);
    expect(verifyWebhook('whatsapp', new Headers({ 'x-hub-signature-256': `sha256=${hex}` }), `${raw} `, 'the-secret')).toBe(false);
    expect(verifyWebhook('generic', new Headers({ 'x-webhook-secret': 'the-secret' }), raw, 'the-secret')).toBe(true);
    expect(verifyWebhook('generic', new Headers(), raw, 'the-secret')).toBe(false);
    expect(verifyWebhook('generic', new Headers({ 'x-webhook-secret': '' }), raw, '')).toBe(false);
  });
});

describe('templates', () => {
  const order: TemplateOrder = { order_number: 'AX-00009', order_type: 'normal', shipping_offer_type: 'cod', customer_total_amount: '1250', deposit_amount: '200', deposit_required: '500', shipping_customer_paid_amount: '0', bosta_tracking: null, items: [{ name: 'منتج', quantity: 2 }] };

  it('fills from the order and lists what is still empty', () => {
    const r = fillTemplate('أهلًا {اسم_العميل} طلبك {رقم_الطلب}: {المنتجات}، {الإجمالي}، باقي {المتبقي}، عربون {العربون_الناقص}، تتبع {رقم_التتبع}', orderVariables('أحمد', order));
    expect(r.text).toContain('أهلًا أحمد طلبك AX-00009: منتج × 2، 1,250، باقي 1,050، عربون 300');
    expect(r.missing).toEqual(['رقم_التتبع']);
    expect(r.used['رقم_الطلب']).toBe('AX-00009');
  });

  it('never writes a zero deposit', () => {
    expect(fillTemplate('{العربون_الناقص}', orderVariables('a', { ...order, deposit_required: 0, deposit_amount: 0 })).missing).toEqual(['العربون_الناقص']);
  });

  it('makes a WhatsApp link with the Egyptian code', () => {
    expect(waLink('01000000005', 'a b')).toBe('https://wa.me/201000000005?text=a%20b');
    expect(waLink('971500000000')).toBe('https://wa.me/971500000000');
  });
});

describe('sending through a connected service (none yet; a stand-in here)', () => {
  const records = () => {
    const calls: unknown[] = [];
    return { calls, queue: async () => (calls.push('queue'), 'id1'), result: async (id: string, a: object) => void calls.push({ id, ...a }) };
  };
  const msg = { phone: '01000000006', text: 'نص' };

  it('records the text before sending, then the ids', async () => {
    const r = records();
    expect(await deliver({ name: 'x', send: async () => (r.calls.push('send'), { ref: 'r1', wamid: 'w1' }) }, r, msg)).toEqual({ id: 'id1' });
    expect(r.calls).toEqual(['queue', 'send', { id: 'id1', ref: 'r1', wamid: 'w1', error: null }]);
  });

  it('records a failure, also when the service does not answer', async () => {
    const r = records();
    expect((await deliver({ name: 'x', send: async () => { throw new Error('down'); } }, r, msg)).error).toBeTruthy();
    expect(r.calls[1]).toMatchObject({ id: 'id1', ref: null });
  });
});
