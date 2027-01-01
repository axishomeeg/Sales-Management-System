'use client';
import { useState } from 'react';
import { ActionForm } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { money } from '@/lib/format';
import type { FormState } from '@/lib/form';
import { rateCosts } from '@/lib/pricing';
import type { Carrier, Governorate, ShippingRate } from '@/lib/types';

export function RateForm({
  rate,
  carriers,
  governorates,
  defaultCarrierId,
  action,
}: {
  rate?: ShippingRate | null;
  carriers: Carrier[];
  governorates: Governorate[];
  defaultCarrierId?: string;
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  const [v, setV] = useState({
    delivery: String(rate?.delivery_base_cost ?? 0),
    fee: String(rate?.opening_fee ?? 0),
    tax: String(rate ? Number(rate.tax_rate) * 100 : 14),
    cust: String(rate?.customer_shipping_price ?? 0),
    ret: String(rate?.return_base_cost ?? 0),
    exch: String(rate?.exchange_base_cost ?? 0),
    pick: String(rate?.pickup_base_cost ?? 0),
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  const costs = rateCosts({
    carrier_id: '',
    governorate_id: 0,
    effective_from: null,
    delivery_base_cost: Number(v.delivery) || 0,
    opening_fee: Number(v.fee) || 0,
    tax_rate: (Number(v.tax) || 0) / 100,
    customer_shipping_price: Number(v.cust) || 0,
    return_base_cost: Number(v.ret) || 0,
    exchange_base_cost: Number(v.exch) || 0,
    pickup_base_cost: Number(v.pick) || 0,
  });
  return (
    <ActionForm action={action} submitLabel={rate ? 'حفظ السعر' : 'إضافة السعر'} className="card">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="شركة الشحن *">
          <select name="carrier_id" required defaultValue={rate?.carrier_id ?? defaultCarrierId ?? ''} className="input">
            <option value="">— اختر —</option>
            {carriers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="المحافظة *">
          <select name="governorate_id" required defaultValue={rate?.governorate_id ?? ''} className="input">
            <option value="">— اختر —</option>
            {governorates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="يسري من تاريخ" hint="يُستخدم السعر الأحدث الذي لا يتجاوز تاريخ الطلب">
          <input type="date" name="effective_from" defaultValue={rate?.effective_from ?? ''} className="input" />
        </Field>
        <Field label="نسبة الضريبة %">
          <input type="number" name="tax_percent" step="0.01" min={0} max={100} value={v.tax} onChange={set('tax')} className="input" />
        </Field>
        <Field label="سعر التوصيل (قبل الضريبة والرسوم)">
          <input type="number" name="delivery_base_cost" step="0.01" min={0} value={v.delivery} onChange={set('delivery')} className="input" />
        </Field>
        <Field label="رسوم فتح الشحنة" hint="تُضاف على التوصيل والاستبدال فقط">
          <input type="number" name="opening_fee" step="0.01" min={0} value={v.fee} onChange={set('fee')} className="input" />
        </Field>
        <Field label="سعر الشحن الذي يتحمله العميل" hint="لو 0 يُحسب على العميل تكلفة الشركة">
          <input type="number" name="customer_shipping_price" step="0.01" min={0} value={v.cust} onChange={set('cust')} className="input" />
        </Field>
        <Field label="سعر المرتجع (قبل الضريبة)">
          <input type="number" name="return_base_cost" step="0.01" min={0} value={v.ret} onChange={set('ret')} className="input" />
        </Field>
        <Field label="سعر الاستبدال (قبل الضريبة والرسوم)">
          <input type="number" name="exchange_base_cost" step="0.01" min={0} value={v.exch} onChange={set('exch')} className="input" />
        </Field>
        <Field label="سعر استلام الاسترجاع من العميل (قبل الضريبة)">
          <input type="number" name="pickup_base_cost" step="0.01" min={0} value={v.pick} onChange={set('pick')} className="input" />
        </Field>
        <Field label="ملاحظات" className="sm:col-span-2">
          <input name="notes" defaultValue={rate?.notes ?? ''} className="input" />
        </Field>
      </div>
      <div className="mt-4 grid gap-2 rounded-md bg-brand-light p-3 text-sm sm:grid-cols-5">
        <div>إجمالي التوصيل: <b>{money(costs.delivery)}</b></div>
        <div>إجمالي المرتجع: <b>{money(costs.returnToSender)}</b></div>
        <div>إجمالي الاستبدال: <b>{money(costs.exchange)}</b></div>
        <div>إجمالي استلام الاسترجاع: <b>{money(costs.pickup)}</b></div>
        <div>دعم الشحن لكل طلب توصيل: <b>{money(costs.delivery - (costs.customerPrice || costs.delivery))}</b></div>
      </div>
    </ActionForm>
  );
}
