'use client';
import { useState } from 'react';
import { AreaPicker } from '@/components/ui/AreaPicker';
import { ActionForm } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import { RATINGS } from '@/lib/constants';
import type { FormState } from '@/lib/form';
import type { Customer, Governorate } from '@/lib/types';

export function CustomerForm({
  customer,
  governorates,
  action,
  readOnly,
}: {
  readOnly?: boolean;
  customer?: Customer | null;
  governorates: Governorate[];
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
}) {
  const [governorate, setGovernorate] = useState(customer?.governorate_id ? String(customer.governorate_id) : '');
  const [address, setAddress] = useState(customer?.address ?? '');
  const [area, setArea] = useState(customer?.area ?? '');
  const [district, setDistrict] = useState(customer?.bosta_district_id ?? '');
  return (
    <ActionForm action={action} submitLabel={customer ? 'حفظ التعديلات' : 'إضافة العميل'} className="card" readOnly={readOnly}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="الاسم">
          <input name="full_name" defaultValue={customer?.full_name ?? ''} className="input" />
        </Field>
        <Field label="رقم الهاتف الأساسي *" hint="يُعتمد عليه لاكتشاف العميل المتكرر (يقبل +20 والأرقام العربية)">
          <input name="primary_phone" required defaultValue={customer?.primary_phone ?? ''} className="input" dir="ltr" />
        </Field>
        <Field label="رقم هاتف ثانٍ">
          <input name="secondary_phone" defaultValue={customer?.secondary_phone ?? ''} className="input" dir="ltr" />
        </Field>
        <Field label="المحافظة">
          <select
            name="governorate_id"
            value={governorate}
            onChange={(e) => {
              setGovernorate(e.target.value);
              setDistrict('');
            }}
            className="input"
          >
            <option value="">— اختر —</option>
            {governorates.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="العنوان بالتفصيل" className="sm:col-span-2">
          <input name="address" value={address} onChange={(e) => setAddress(e.target.value)} className="input" />
        </Field>
        <div>
          <span className="label">منطقة بوسطة</span>
          <input type="hidden" name="bosta_district_id" value={district} />
          <AreaPicker
            governorateId={governorate}
            address={address}
            value={district}
            disabled={readOnly}
            onChange={(id, name) => {
              setDistrict(id);
              if (name) setArea(name);
            }}
          />
        </div>
        <Field label="المنطقة (كتابة حرة)">
          <input name="area" value={area} onChange={(e) => setArea(e.target.value)} className="input" />
        </Field>
        <Field label="تقييم التسليم (يدوي)">
          <select name="delivery_rating" defaultValue={customer?.delivery_rating ?? ''} className="input">
            <option value="">— بدون —</option>
            {RATINGS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="نسبة احتمال الاستلام من شركة الشحن %" hint="من سجل رقم العميل عند شركة الشحن">
          <input name="carrier_delivery_probability" type="number" min={0} max={100} step="0.01" defaultValue={customer?.carrier_delivery_probability ?? ''} className="input" />
        </Field>
        <Field label="ملاحظات عامة" className="sm:col-span-2 lg:col-span-3">
          <textarea name="general_notes" rows={2} defaultValue={customer?.general_notes ?? ''} className="input" />
        </Field>
      </div>
    </ActionForm>
  );
}
