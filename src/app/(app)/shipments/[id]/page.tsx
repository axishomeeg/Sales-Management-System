import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { Field, PageHeader, ShipmentStatusBadge } from '@/components/ui';
import { SHIPMENT_STATUSES, SHIPMENT_TYPES } from '@/lib/constants';
import { cairoDate, money } from '@/lib/format';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import type { Shipment } from '@/lib/types';
import { deleteShipment, recalcShipment, updateShipment } from '@/features/shipments/actions';

export const dynamic = 'force-dynamic';

const d = (ts: string | null) => (ts ? cairoDate(ts) : '');

export default async function ShipmentPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('shipments.view'))) return <NoAccess />;
  const { id } = await params;
  const supabase = await createClient();
  const finance = await allowed('finance');
  const canEdit = await allowed('shipments.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const { data } = await supabase.from('shipments').select('*, orders(id,order_number,order_status,order_type,order_date,shipping_customer_charge,flex_paid,flex_paid_amount,customers(full_name,primary_phone))').eq('id', id).maybeSingle();
  if (!data) notFound();
  const [carriers, governorates] = await Promise.all([getCarriers(), getGovernorates()]);
  const s = data as Shipment & { orders: any };
  const total = Number(s.actual_delivery_cost) + Number(s.actual_return_cost) + Number(s.actual_exchange_cost) + Number(s.actual_pickup_cost);

  return (
    <>
      <PageHeader
        title={`شحنة الطلب ${s.orders?.order_number}`}
        subtitle={`${s.orders?.customers?.full_name ?? ''} ${s.orders?.customers?.primary_phone ?? ''}`}
        actions={
          <>
            <ShipmentStatusBadge status={s.shipment_status} />
            <Link href={`/orders/${s.order_id}`} className="btn btn-sm hover:no-underline">
              فتح الطلب
            </Link>
            {canEdit && <ConfirmButton action={recalcShipment.bind(null, s.id)} label="إعادة حساب من أسعار الشحن" confirmText="سيتم استبدال التكاليف الحالية بأسعار جدول الشحن في تاريخ الطلب. متابعة؟" className="btn btn-sm" />}
          </>
        }
      />
      <div className="alert-ok mb-4">
        على العميل {money(s.customer_shipping_charge)}
        {finance && <> — إجمالي تكلفة الشركة {money(total)} — دعم الشحن {money(s.business_shipping_support)}</>}
      </div>
      <ActionForm action={updateShipment.bind(null, s.id)} submitLabel="حفظ الشحنة" className="card" readOnly={!canEdit}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="شركة الشحن">
            <select name="carrier_id" defaultValue={s.carrier_id ?? ''} className="input">
              <option value="">—</option>
              {carriers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="المحافظة">
            <select name="governorate_id" defaultValue={s.governorate_id ?? ''} className="input">
              <option value="">—</option>
              {governorates.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="نوع الشحنة">
            <select name="shipment_type" defaultValue={s.shipment_type} className="input">
              {SHIPMENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="حالة الشحنة">
            <select name="shipment_status" defaultValue={s.shipment_status} className="input">
              {SHIPMENT_STATUSES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          {s.orders?.order_type === 'normal' && s.shipment_type !== 'return_to_sender' && (
            <>
              <Field label="العميل دفع رسوم فليكس شيب؟" hint="مطلوب لو الحالة «مرتجع»">
                <select name="flex_paid" defaultValue={s.orders.flex_paid == null ? '' : s.orders.flex_paid ? 'yes' : 'no'} className="input">
                  <option value="">— لسه —</option>
                  <option value="yes">أيوه دفع</option>
                  <option value="no">لأ مدفعش</option>
                </select>
              </Field>
              <Field label="المبلغ اللي دخل لك" hint="لو دفع">
                <input
                  name="flex_paid_amount"
                  type="number"
                  min={0}
                  step="0.01"
                  defaultValue={s.orders.flex_paid ? Number(s.orders.flex_paid_amount) : Number(s.orders.shipping_customer_charge) || ''}
                  className="input"
                />
              </Field>
            </>
          )}
          <Field label="رقم التتبع">
            <input name="tracking_number" defaultValue={s.tracking_number ?? ''} className="input" dir="ltr" />
          </Field>
          <Field label="تاريخ الشحن">
            <input type="date" name="shipped_at" defaultValue={d(s.shipped_at)} className="input" />
          </Field>
          <Field label="تاريخ التسليم">
            <input type="date" name="delivered_at" defaultValue={d(s.delivered_at)} className="input" />
          </Field>
          <Field label="تاريخ الارتجاع">
            <input type="date" name="returned_at" defaultValue={d(s.returned_at)} className="input" />
          </Field>
          {finance && (
            <>
          <Field label="تكلفة التوصيل (شاملة)">
            <input type="number" step="0.01" min={0} name="actual_delivery_cost" defaultValue={s.actual_delivery_cost} className="input" />
          </Field>
          <Field label="تكلفة الاستبدال (شاملة)">
            <input type="number" step="0.01" min={0} name="actual_exchange_cost" defaultValue={s.actual_exchange_cost} className="input" />
          </Field>
          <Field label="تكلفة استلام الاسترجاع (شاملة)">
            <input type="number" step="0.01" min={0} name="actual_pickup_cost" defaultValue={s.actual_pickup_cost} className="input" />
          </Field>
          <Field label="تكلفة المرتجع للمرسل (شاملة)">
            <input type="number" step="0.01" min={0} name="actual_return_cost" defaultValue={s.actual_return_cost} className="input" />
          </Field>
          <Field label="تكلفة استثنائية للشحنة" hint="تحل محل سعر الجدول (مثل تسعير خاص من الشركة)">
            <input type="number" step="0.01" min={0} name="exceptional_shipping_cost" defaultValue={s.exceptional_shipping_cost ?? ''} className="input" />
          </Field>
            </>
          )}
          <Field label="مصاريف الشحن على العميل">
            <input type="number" step="0.01" min={0} name="customer_shipping_charge" defaultValue={s.customer_shipping_charge} className="input" />
          </Field>
          <Field label="ملاحظات" className="sm:col-span-2">
            <input name="notes" defaultValue={s.notes ?? ''} className="input" />
          </Field>
        </div>
      </ActionForm>
      <div className="mt-6">
        {canDelete && <ConfirmButton action={deleteShipment.bind(null, s.id)} label="حذف الشحنة" confirmText="حذف الشحنة؟" />}
      </div>
    </>
  );
}
