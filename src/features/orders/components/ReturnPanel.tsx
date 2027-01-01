'use client';
// Exchange / return: where it stands, what comes back from the customer, and every AWB linked to it.
import Link from 'next/link';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { addAwb, receiveReturnItems, removeAwb } from '@/features/orders/flow-actions';
import { fmtDate, fmtTime, cairoDate } from '@/lib/format';
import { returnStage } from '@/lib/order-flow';
import type { OrderStatus, OrderType } from '@/lib/constants';

export type ReturnItem = { id: string; name: string; quantity: number; received_at: string | null; condition: string | null; received_by_name: string | null };
export type Awb = { id: string | null; number: string; label: string };

export function ReturnPanel({
  order,
  original,
  items,
  awbs,
  canEdit,
}: {
  order: { id: string; order_type: OrderType; order_status: OrderStatus };
  original: { id: string; order_number: string } | null;
  items: ReturnItem[];
  awbs: Awb[];
  canEdit: boolean;
}) {
  const pending = items.filter((i) => !i.received_at).length;
  const canReceive = canEdit && order.order_type === 'exchange' && pending > 0 && ['shipped', 'delivered'].includes(order.order_status);
  return (
    <section className="card mt-4">
      <h2 className="mb-2 font-bold text-brand">{order.order_type === 'exchange' ? 'متابعة الاستبدال' : 'متابعة الاسترجاع'}</h2>
      <p className="mb-3 text-sm">
        المرحلة: <b>{returnStage(order, { pending, received: items.length - pending })}</b>
        {original && <> — الطلب الأصلي <Link href={`/orders/${original.id}`} dir="ltr">{original.order_number}</Link></>}
      </p>

      {order.order_type === 'exchange' && items.length > 0 && (
        <div className="mb-3">
          <h3 className="mb-1 text-sm font-bold">القطع الراجعة من العميل</h3>
          <ul className="space-y-1 text-sm">
            {items.map((i) => (
              <li key={i.id}>
                {i.name} × {i.quantity} —{' '}
                {i.received_at ? (
                  <span className="text-emerald-700">وصلت {fmtDate(cairoDate(i.received_at))} {fmtTime(i.received_at)} ({i.condition === 'good' ? 'سليمة، رجعت للمخزون' : 'تالفة'}){i.received_by_name && ` — ${i.received_by_name}`}</span>
                ) : (
                  <span className="text-amber-700">لسه ما وصلتش</span>
                )}
              </li>
            ))}
          </ul>
          {canReceive && (
            <div className="mt-2 flex flex-wrap gap-2">
              <ConfirmButton className="btn btn-sm" label="وصلت سليمة" confirmText="القطعة وصلت المخزن سليمة؟ هتتضاف للمخزون." action={receiveReturnItems.bind(null, order.id, 'good')} />
              <ConfirmButton className="btn btn-sm" label="وصلت تالفة" confirmText="القطعة وصلت تالفة؟ مش هتتضاف للمخزون." action={receiveReturnItems.bind(null, order.id, 'damaged')} />
              <span className="self-center text-xs text-stone-500">أو امسح بوليصتها من «استلام المرتجعات».</span>
            </div>
          )}
        </div>
      )}

      <h3 className="mb-1 text-sm font-bold">بوالص العملية</h3>
      {awbs.length === 0 ? (
        <p className="text-sm text-stone-500">لسه مفيش رقم تتبع.</p>
      ) : (
        <ul className="space-y-1 text-sm">
          {awbs.map((a) => (
            <li key={`${a.number}-${a.label}`} className="flex flex-wrap items-center gap-2">
              <b dir="ltr">{a.number}</b> <span className="text-stone-600">{a.label}</span>
              {a.id && canEdit && <ConfirmButton className="btn btn-sm" label="حذف" confirmText={`تشيل البوليصة ${a.number} من الطلب؟`} action={removeAwb.bind(null, order.id, a.id)} />}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <ActionForm action={addAwb.bind(null, order.id)} submitLabel="إضافة بوليصة" resetOnSuccess successText="اتضافت" className="mt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="رقم بوليصة إضافية" hint="مثلًا بوليصة منفصلة لاستلام القطعة القديمة">
              <input name="tracking_number" required minLength={5} maxLength={40} className="input" dir="ltr" />
            </Field>
            <Field label="اتجاهها">
              <select name="leg" className="input" defaultValue="pickup">
                <option value="pickup">استلام من العميل</option>
                <option value="send">إرسال للعميل</option>
              </select>
            </Field>
          </div>
        </ActionForm>
      )}
    </section>
  );
}
