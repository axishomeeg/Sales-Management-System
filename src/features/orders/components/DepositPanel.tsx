'use client';
// العربون: what is asked, what was received, and what happens to it when the order does not go through.
import { useState, useTransition } from 'react';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { logDepositRequest, receiveDeposit, settleDeposit, voidDeposit } from '@/features/orders/flow-actions';
import { PAYMENT_METHODS, labelOf } from '@/lib/constants';
import { fmtDate, money } from '@/lib/format';
import { DEPOSIT_KINDS, DEPOSIT_REASONS, depositDue, needsSettlement, settlement, DEAD_STATUSES, type DepositReason } from '@/lib/order-flow';
import type { OrderStatus } from '@/lib/constants';

export type DepositTx = {
  id: string;
  kind: string;
  amount: number;
  happened_on: string;
  method: string | null;
  reason: string | null;
  note: string | null;
  user_name: string | null;
  voided_at: string | null;
  void_reason: string | null;
};

type Props = {
  order: { id: string; order_number: string; order_status: OrderStatus; deposit_required: number; deposit_amount: number; shipped_at: string | null; phone: string };
  transactions: DepositTx[];
  canEdit: boolean;
  canVoid: boolean;
  today: string;
};

const num = (s: string) => (Number.isFinite(Number(s)) ? Number(s) : 0);

function Methods({ name = 'method' }: { name?: string }) {
  return (
    <select name={name} className="input" defaultValue="">
      <option value="">—</option>
      {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
    </select>
  );
}

function Settle({ order, today }: { order: Props['order']; today: string }) {
  const balance = Number(order.deposit_amount);
  const [reason, setReason] = useState<DepositReason | ''>('');
  const [shipping, setShipping] = useState('');
  const [back, setBack] = useState('');
  const [deduction, setDeduction] = useState('');
  const [refund, setRefund] = useState('');
  const canDeduct = reason === 'customer_after_ship' && Boolean(order.shipped_at);
  const suggest = (r: DepositReason | '', ship: string, ret: string) => {
    if (!r) return;
    const s = settlement(balance, r, num(ship), num(ret));
    setDeduction(s.deduction ? String(s.deduction) : '');
    setRefund(s.refund ? String(s.refund) : '');
  };
  return (
    <ActionForm action={settleDeposit.bind(null, order.id)} submitLabel="سجّل التسوية" successText="اتسجلت">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="السبب *" className="sm:col-span-2">
          <select name="reason" required className="input" value={reason} onChange={(e) => { const r = e.target.value as DepositReason | ''; setReason(r); suggest(r, shipping, back); }}>
            <option value="">— اختر —</option>
            {DEPOSIT_REASONS.filter((r) => !r.deduct || order.shipped_at).map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </Field>
        {canDeduct && (
          <>
            <Field label="مصاريف الشحن المتفق عليها">
              <input type="number" min={0} step="0.01" className="input" value={shipping} onChange={(e) => { setShipping(e.target.value); suggest(reason, e.target.value, back); }} />
            </Field>
            <Field label="مصاريف الرجوع المتفق عليها">
              <input type="number" min={0} step="0.01" className="input" value={back} onChange={(e) => { setBack(e.target.value); suggest(reason, shipping, e.target.value); }} />
            </Field>
            <Field label="يتخصم من العربون">
              <input name="deduction" type="number" min={0} step="0.01" className="input" value={deduction} onChange={(e) => setDeduction(e.target.value)} />
            </Field>
          </>
        )}
        <Field label="يترد للعميل" hint={`المتاح: ${money(balance)}`}>
          <input name="refund" type="number" min={0} step="0.01" className="input" value={refund} onChange={(e) => setRefund(e.target.value)} />
        </Field>
        <Field label="طريقة الرد"><Methods /></Field>
        <Field label="تاريخ العملية"><input name="date" type="date" required max={today} defaultValue={today} className="input" /></Field>
        <Field label="ملاحظة" className="sm:col-span-2"><input name="note" maxLength={300} className="input" /></Field>
      </div>
    </ActionForm>
  );
}

export function DepositPanel({ order, transactions, canEdit, canVoid, today }: Props) {
  const due = depositDue(order);
  const held = Number(order.deposit_amount);
  const dead = DEAD_STATUSES.includes(order.order_status);
  const settle = needsSettlement(order);
  const delivered = order.order_status === 'delivered';
  const [open, setOpen] = useState<'receive' | 'refund' | null>(due > 0 && !dead ? 'receive' : null);
  const [, start] = useTransition();
  const message = `أهلًا بحضرتك، لتأكيد طلبك ${order.order_number} من Axis Home مطلوب عربون ${due} جنيه. بعد التحويل ابعتلنا صورة الإيصال من فضلك.`;
  return (
    <section className="card mt-4" id="deposit">
      <h2 className="mb-3 font-bold text-brand">العربون</h2>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span>المطلوب: <b>{money(order.deposit_required)}</b></span>
        <span>{dead ? 'لسه عندنا' : 'المستلم'}: <b className="text-emerald-700">{money(held)}</b></span>
        {due > 0 && !dead && <span>الناقص: <b className="text-red-700">{money(due)}</b></span>}
      </div>

      {due > 0 && !dead && !delivered && (
        <div className="alert-warn mb-3">
          مستني العربون: الطلب مش هيتبعت لبوسطة ولا هتتطبع له بوليصة لحد ما تسجل الاستلام.
          {canEdit && order.phone && (
            <a className="btn btn-sm ms-2 hover:no-underline" target="_blank" rel="noopener noreferrer"
              href={`https://wa.me/2${order.phone}?text=${encodeURIComponent(message)}`}
              onClick={() => start(async () => { const r = await logDepositRequest(order.id, message); if (r?.error) window.alert(r.error); })}>
              اطلب العربون على واتساب
            </a>
          )}
        </div>
      )}
      {settle && <p className="alert-error mb-3">الطلب مش هيكمل وعليه {money(held)} عربون: سجّل الرد أو الخصم.</p>}
      {delivered && held > 0 && <p className="mb-3 text-sm text-stone-600">الطلب اتسلم، والعربون اتخصم من إجمالي المطلوب.</p>}

      {canEdit && settle && <Settle order={order} today={today} />}

      {canEdit && !settle && !delivered && (
        <div className="mb-3 flex flex-wrap gap-2">
          {!dead && <button type="button" className="btn btn-sm" onClick={() => setOpen(open === 'receive' ? null : 'receive')}>تسجيل استلام</button>}
          {held > 0 && <button type="button" className="btn btn-sm" onClick={() => setOpen(open === 'refund' ? null : 'refund')}>رد عربون</button>}
        </div>
      )}
      {canEdit && !settle && !delivered && open === 'receive' && !dead && (
        <ActionForm key={`${held}-${due}`} action={receiveDeposit.bind(null, order.id)} submitLabel="سجّل الاستلام" successText="اتسجل">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="المبلغ المستلم *"><input name="amount" type="number" min={0.01} step="0.01" required defaultValue={due || ''} className="input" /></Field>
            <Field label="تاريخ الاستلام *"><input name="date" type="date" required max={today} defaultValue={today} className="input" /></Field>
            <Field label="طريقة الدفع"><Methods /></Field>
            <Field label="ملاحظة"><input name="note" maxLength={300} className="input" /></Field>
          </div>
        </ActionForm>
      )}
      {canEdit && !settle && !delivered && open === 'refund' && held > 0 && <Settle order={order} today={today} />}

      {transactions.length > 0 && (
        <div className="table-wrap mt-3">
          <table className="table">
            <thead><tr><th>التاريخ</th><th>الحركة</th><th>المبلغ</th><th>التفاصيل</th><th>سجّلها</th><th></th></tr></thead>
            <tbody>
              {transactions.map((t) => (
                <tr key={t.id} className={t.voided_at ? 'opacity-50' : ''}>
                  <td className="whitespace-nowrap">{fmtDate(t.happened_on)}</td>
                  <td className={t.voided_at ? 'line-through' : 'font-semibold'}>{labelOf(DEPOSIT_KINDS, t.kind)}</td>
                  <td className="tabular-nums">{money(t.amount)}</td>
                  <td className="min-w-[11rem] text-xs">{[t.reason && labelOf(DEPOSIT_REASONS, t.reason), t.method, t.note, t.voided_at && `ملغية: ${t.void_reason}`].filter(Boolean).join(' — ') || '—'}</td>
                  <td className="text-xs">{t.user_name ?? '—'}</td>
                  <td>
                    {canVoid && !t.voided_at && (
                      <ConfirmButton
                        className="btn btn-sm"
                        label="إلغاء الحركة"
                        confirmText="إلغاء حركة اتسجلت غلط؟ هتفضل ظاهرة في السجل كملغية."
                        action={async () => {
                          const reason = window.prompt('سبب الإلغاء؟');
                          if (!reason?.trim()) return;
                          return voidDeposit(order.id, t.id, reason);
                        }}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
