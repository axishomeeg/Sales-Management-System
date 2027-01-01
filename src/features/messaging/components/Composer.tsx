'use client';
// Writing a reply (or recording a message / a note). The text stays in the records in every case.
import { useState, useTransition } from 'react';
import { Field } from '@/components/ui';
import { sendReply, type ReplyInput } from '@/features/messaging/actions';
import type { ChatOrder } from '@/features/messaging/data';
import { fillTemplate, orderVariables, waLink } from '@/features/messaging/templates';
import type { Template } from '@/features/messaging/types';

type Props = {
  phones: string[];
  customerName: string | null;
  orders: ChatOrder[];
  templates: Template[];
  defaultOrderId?: string | null;
  /** True only when a sending service is connected. */
  canSend: boolean;
  /** Numbers that wrote in the last 24 hours: free text may be sent to them. */
  openPhones: string[];
};

const TABS = [
  { key: 'out', label: 'رد على العميل' },
  { key: 'in', label: 'تسجيل رسالة وصلت' },
  { key: 'internal', label: 'ملاحظة داخلية' },
] as const;

export function Composer({ phones, customerName, orders, templates, defaultOrderId, canSend, openPhones }: Props) {
  const [tab, setTab] = useState<ReplyInput['direction']>('out');
  const [phone, setPhone] = useState(phones[0] ?? '');
  const [orderId, setOrderId] = useState(defaultOrderId ?? orders[0]?.id ?? '');
  const [templateId, setTemplateId] = useState('');
  const [text, setText] = useState('');
  const [used, setUsed] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();
  const missing = templateId ? fillTemplate(text, {}).missing : [];

  const apply = (template: string, order: string) => {
    const t = templates.find((x) => x.id === template);
    if (!t) return;
    const filled = fillTemplate(t.body, orderVariables(customerName, orders.find((o) => o.id === order) ?? null));
    setText(filled.text);
    setUsed(filled.used);
  };

  const save = (mode: ReplyInput['mode']) => {
    setResult({});
    const input: ReplyInput = { phone, text, direction: tab, mode, orderId: orderId || null, templateId: tab === 'out' && templateId ? templateId : null, variables: used };
    start(async () => {
      const res = await sendReply(input);
      if (res && 'error' in res && res.error) return setResult({ error: res.error });
      setText('');
      setTemplateId('');
      setUsed({});
      setResult({ ok: mode === 'send' ? 'اتبعتت' : mode === 'whatsapp' ? 'اتسجلت. كمّل الإرسال من واتساب.' : 'اتسجلت' });
    });
  };
  const blocked = !text.trim() || missing.length > 0;

  return (
    <div className="card space-y-3" id="composer">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="نوع الرسالة">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={`btn btn-sm ${tab === t.key ? 'btn-primary' : ''}`} onClick={() => { setTab(t.key); setResult({}); }}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="الطلب">
          <select className="input" value={orderId} onChange={(e) => { setOrderId(e.target.value); if (templateId) apply(templateId, e.target.value); }}>
            <option value="">— من غير طلب —</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.order_number}</option>)}
          </select>
        </Field>
        {tab === 'out' && (
          <Field label="قالب جاهز">
            <select className="input" value={templateId} onChange={(e) => { setTemplateId(e.target.value); apply(e.target.value, orderId); }}>
              <option value="">— من غير قالب —</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            </select>
          </Field>
        )}
        {phones.length > 1 && (
          <Field label="الرقم">
            <select className="input" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)}>
              {phones.map((p) => <option key={p}>{p}</option>)}
            </select>
          </Field>
        )}
      </div>
      <Field label={tab === 'out' ? 'نص الرد' : tab === 'in' ? 'نص رسالة العميل' : 'الملاحظة (مش بتتبعت للعميل)'}>
        <textarea className="input min-h-24" maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} dir="auto" />
      </Field>
      {canSend && tab === 'out' && !openPhones.includes(phone) && (
        <p className="text-xs text-muted">العميل ما بعتش حاجة في آخر 24 ساعة: «إرسال» بيشتغل بقالب معتمد بس، من غير تعديل نصه.</p>
      )}
      {missing.length > 0 && <p className="alert-warn">خانات ناقصة في القالب: {missing.join('، ')}. اكتبها مكان الأقواس أو اختار طلب تاني.</p>}
      <div className="flex flex-wrap items-center gap-2">
        {tab === 'out' ? (
          <>
            {canSend && <button type="button" className="btn btn-primary" disabled={pending || blocked} onClick={() => save('send')}>إرسال</button>}
            <a
              className={`btn hover:no-underline ${canSend ? '' : 'btn-primary'} ${blocked || pending ? 'pointer-events-none opacity-50' : ''}`}
              aria-disabled={blocked || pending}
              href={blocked ? undefined : waLink(phone, text.trim())}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => { if (!blocked && !pending) save('whatsapp'); }}
            >
              افتح في واتساب وسجّلها
            </a>
            <button type="button" className="btn" disabled={pending || !text.trim()} onClick={() => save('record')}>تسجيل بس (اتبعتت قبل كده)</button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" disabled={pending || !text.trim()} onClick={() => save('record')}>{tab === 'in' ? 'سجّل الرسالة' : 'احفظ الملاحظة'}</button>
        )}
        {result.error && <p className="alert-error" role="alert">{result.error}</p>}
        {result.ok && <p className="alert-ok" role="status">{result.ok}</p>}
      </div>
    </div>
  );
}
