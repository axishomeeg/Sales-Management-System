'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Field } from '@/components/ui';
import { ActionForm } from '@/components/ui/forms';
import type { FormState } from '@/lib/form';
import { money } from '@/lib/format';
import { PURCHASE_PAY_METHODS } from '../constants';

export type ProductOption = { id: string; label: string; cost: number };
export type DraftLine = { product_id: string; quantity_received: number; quantity_defective: number; unit_cost: number; units_per_carton: number | null; line_notes: string | null };
export type Draft = {
  supplier_id: string | null;
  purchase_date: string;
  invoice_number: string | null;
  payment_method: string | null;
  discount_amount: number;
  extra_costs: number;
  extra_to_supplier: boolean;
  notes: string | null;
  lines: DraftLine[];
};

type Row = { product_id: string; qty: string; bad: string; cost: string; units_per_carton: number | null; line_notes: string };
const blank: Row = { product_id: '', qty: '1', bad: '', cost: '', units_per_carton: null, line_notes: '' };
const n = (v: string) => Number(v) || 0;
const round = (v: number) => Math.round(v * 100) / 100;

export function PurchaseForm({
  action,
  suppliers,
  products,
  draft,
  today,
  supplierId,
}: {
  action: (prev: FormState, fd: FormData) => Promise<FormState>;
  suppliers: { id: string; name: string }[];
  products: ProductOption[];
  /** An invoice being edited; absent for a new one. */
  draft?: Draft;
  today: string;
  supplierId?: string;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    draft?.lines.length
      ? draft.lines.map((l) => ({
          product_id: l.product_id,
          qty: String(l.quantity_received),
          bad: l.quantity_defective ? String(l.quantity_defective) : '',
          cost: String(l.unit_cost),
          units_per_carton: l.units_per_carton,
          line_notes: l.line_notes ?? '',
        }))
      : [{ ...blank }],
  );
  const [discount, setDiscount] = useState(draft?.discount_amount ? String(draft.discount_amount) : '');
  const [extra, setExtra] = useState(draft?.extra_costs ? String(draft.extra_costs) : '');
  const [extraToSupplier, setExtraToSupplier] = useState(draft?.extra_to_supplier ?? true);
  const [paid, setPaid] = useState('');

  const set = (i: number, patch: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const gross = round(rows.reduce((s, r) => s + round(n(r.qty) * n(r.cost)), 0));
  const total = round(gross - n(discount) + (extraToSupplier ? n(extra) : 0));
  const items = rows.map((r) => ({
    product_id: r.product_id,
    quantity_received: n(r.qty),
    quantity_defective: n(r.bad),
    unit_cost: r.cost === '' ? null : n(r.cost),
    units_per_carton: r.units_per_carton,
    line_notes: r.line_notes,
  }));

  return (
    <ActionForm action={action} submitLabel={draft ? 'حفظ التعديلات' : 'حفظ الفاتورة'} className="space-y-4">
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <section className="card grid gap-3 sm:grid-cols-4">
        <Field label="المورد" className="sm:col-span-2" hint={suppliers.length ? undefined : 'ضيف مورد الأول'}>
          <select name="supplier_id" required defaultValue={draft?.supplier_id ?? supplierId ?? ''} className="input">
            <option value="">— اختر المورد —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </Field>
        <Field label="تاريخ الشراء">
          <input type="date" name="purchase_date" required defaultValue={draft?.purchase_date ?? today} className="input" />
        </Field>
        <Field label="رقم فاتورة المورد">
          <input name="invoice_number" defaultValue={draft?.invoice_number ?? ''} className="input" />
        </Field>
        <p className="text-xs sm:col-span-4">
          <Link href="/suppliers">+ مورد جديد</Link>
        </p>
      </section>

      <section className="card">
        <h2 className="card-title mb-3">الأصناف</h2>
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="grid items-end gap-3 border-b border-line/60 pb-3 sm:grid-cols-12 sm:border-0 sm:pb-0">
              <Field label="المنتج" className="sm:col-span-4">
                <select
                  required
                  value={r.product_id}
                  onChange={(e) => {
                    const p = products.find((x) => x.id === e.target.value);
                    set(i, { product_id: e.target.value, cost: r.cost === '' && p && p.cost > 0 ? String(p.cost) : r.cost });
                  }}
                  className="input"
                >
                  <option value="">— اختر المنتج —</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </Field>
              <Field label="الكمية السليمة" className="sm:col-span-2">
                <input type="number" min={0} step="1" required value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} className="input" />
              </Field>
              <Field label="تالف عند الاستلام" className="sm:col-span-2">
                <input type="number" min={0} step="1" value={r.bad} onChange={(e) => set(i, { bad: e.target.value })} className="input" placeholder="0" />
              </Field>
              <Field label="سعر شراء القطعة" className="sm:col-span-2">
                <input type="number" min={0} step="0.01" required value={r.cost} onChange={(e) => set(i, { cost: e.target.value })} className="input" />
              </Field>
              <div className="flex items-center justify-between gap-2 pb-2 text-sm font-semibold sm:col-span-2">
                <span className="tabular-nums">{money(n(r.qty) * n(r.cost))}</span>
                <button type="button" className="btn btn-sm" disabled={rows.length === 1} onClick={() => setRows((list) => list.filter((_, j) => j !== i))}>
                  حذف
                </button>
              </div>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-sm mt-3" onClick={() => setRows((list) => [...list, { ...blank }])}>
          + إضافة صنف
        </button>
        <p className="mt-2 text-xs text-stone-500">التالف مش بيدخل المخزن ومش محسوب في إجمالي الفاتورة.</p>
      </section>

      <section className="card grid gap-3 sm:grid-cols-4">
        <Field label="خصم على الفاتورة">
          <input type="number" min={0} step="0.01" name="discount_amount" value={discount} onChange={(e) => setDiscount(e.target.value)} className="input" placeholder="0" />
        </Field>
        <Field label="تكاليف إضافية (نقل، جمارك…)">
          <input type="number" min={0} step="0.01" name="extra_costs" value={extra} onChange={(e) => setExtra(e.target.value)} className="input" placeholder="0" />
        </Field>
        <Field label="طريقة الدفع">
          <select name="payment_method" defaultValue={draft?.payment_method ?? ''} className="input">
            <option value="">—</option>
            {PURCHASE_PAY_METHODS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        </Field>
        <Field label="ملاحظات">
          <input name="notes" defaultValue={draft?.notes ?? ''} className="input" />
        </Field>
        {n(extra) > 0 && (
          <div className="text-sm sm:col-span-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="extra_to_supplier" checked={extraToSupplier} onChange={(e) => setExtraToSupplier(e.target.checked)} />
              التكاليف الإضافية على فاتورة المورد (هدفعها له)
            </label>
            <p className="mt-1 text-xs text-stone-500">
              في الحالتين بتتحمّل على تكلفة المنتج. لو دفعتها لحد تاني شيل العلامة، ومتسجلهاش في المصروفات عشان ماتتخصمش من الربح مرتين.
            </p>
          </div>
        )}
        {n(extra) <= 0 && <input type="hidden" name="extra_to_supplier" value="true" />}
        <dl className="grid gap-1 rounded-xl bg-soft p-3 text-sm sm:col-span-4 sm:grid-cols-3">
          <div className="flex justify-between gap-2 sm:block"><dt className="text-muted">قيمة الأصناف</dt><dd className="font-semibold tabular-nums">{money(gross)}</dd></div>
          <div className="flex justify-between gap-2 sm:block"><dt className="text-muted">إجمالي الفاتورة للمورد</dt><dd className="text-lg font-bold tabular-nums">{money(total)}</dd></div>
          {!draft && (
            <div className="flex justify-between gap-2 sm:block"><dt className="text-muted">المتبقي</dt><dd className="font-semibold tabular-nums">{money(total - n(paid))}</dd></div>
          )}
        </dl>
        {!draft && (
          <>
            <Field label="المدفوع دلوقتي" className="sm:col-span-2" hint="سيبه فاضي لو الفاتورة آجلة">
              <input type="number" min={0} step="0.01" name="paid_now" value={paid} onChange={(e) => setPaid(e.target.value)} className="input" placeholder="0" />
            </Field>
            <div className="flex items-center sm:col-span-2">
              <button type="button" className="btn btn-sm" onClick={() => setPaid(String(total))} disabled={total <= 0}>
                دفعت الإجمالي كله
              </button>
            </div>
            <label className="flex items-center gap-2 text-sm font-semibold sm:col-span-4">
              <input type="checkbox" name="receive_now" defaultChecked />
              البضاعة وصلت، ضيفها للمخزن دلوقتي
            </label>
          </>
        )}
      </section>
    </ActionForm>
  );
}
