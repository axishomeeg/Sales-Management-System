'use client';
// New product with several models / colours at once. Each row is saved as its own SKU.
import { useState, useTransition } from 'react';
import { createVariants } from '@/features/products/actions';

type Row = {
  key: number;
  sku: string;
  model: string;
  color: string;
  size: string;
  purchase_cost: string;
  base_sale_price: string;
  discounted_sale_price: string;
  opening_stock: string;
  minimum_stock: string;
  image_url: string;
};

const emptyRow = (key: number): Row => ({ key, sku: '', model: '', color: '', size: '', purchase_cost: '', base_sale_price: '', discounted_sale_price: '', opening_stock: '0', minimum_stock: '0', image_url: '' });

const FIELDS: { name: Exclude<keyof Row, 'key'>; label: string; number?: boolean; ltr?: boolean }[] = [
  { name: 'sku', label: 'كود SKU *', ltr: true },
  { name: 'model', label: 'الموديل' },
  { name: 'color', label: 'اللون' },
  { name: 'size', label: 'المقاس' },
  { name: 'purchase_cost', label: 'تكلفة الشراء', number: true },
  { name: 'base_sale_price', label: 'سعر البيع', number: true },
  { name: 'discounted_sale_price', label: 'بعد الخصم', number: true },
  { name: 'opening_stock', label: 'رصيد أول المدة', number: true },
  { name: 'minimum_stock', label: 'حد إعادة الطلب', number: true },
  { name: 'image_url', label: 'رابط الصورة (https)', ltr: true },
];

export function VariantsForm({ name = '', description = '', deduct = true, adding = false }: { name?: string; description?: string; deduct?: boolean; adding?: boolean }) {
  const [productName, setProductName] = useState(name);
  const [desc, setDesc] = useState(description);
  const [deductStock, setDeduct] = useState(deduct);
  const [rows, setRows] = useState<Row[]>([emptyRow(1)]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const update = (key: number, field: keyof Row, value: string) => setRows((all) => all.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  // A new row starts from the last one: usually only the SKU and the colour change.
  const addRow = () =>
    setRows((all) => {
      const last = all[all.length - 1]!;
      return [...all, { ...last, key: Math.max(...all.map((r) => r.key)) + 1, sku: '', color: '', opening_stock: '0', image_url: '' }];
    });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = (v: string) => (v.trim() === '' ? 0 : Number(v));
    start(async () => {
      const res = await createVariants({
        product_name: productName,
        description: desc,
        deduct_stock_on_fulfillment: deductStock,
        variants: rows.map((r) => ({
          sku: r.sku,
          model: r.model,
          color: r.color,
          size: r.size,
          purchase_cost: n(r.purchase_cost),
          base_sale_price: n(r.base_sale_price),
          discounted_sale_price: r.discounted_sale_price.trim() === '' ? null : Number(r.discounted_sale_price),
          opening_stock: n(r.opening_stock),
          minimum_stock: n(r.minimum_stock),
          image_url: r.image_url.trim(),
        })),
      });
      if (res?.error) setError(res.error);
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="card grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">اسم المنتج *</span>
          <input value={productName} onChange={(e) => setProductName(e.target.value)} required readOnly={adding} className="input" />
        </label>
        <label className="block">
          <span className="label">وصف</span>
          <input value={desc} onChange={(e) => setDesc(e.target.value)} className="input" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={deductStock} onChange={(e) => setDeduct(e.target.checked)} /> يخصم من المخزون عند الشحن
        </label>
      </div>

      {rows.map((r, i) => (
        <fieldset key={r.key} className="card">
          <legend className="px-1 text-sm font-bold text-brand">موديل / لون رقم {i + 1}</legend>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {FIELDS.map((f) => (
              <label key={f.name} className="block">
                <span className="label">{f.label}</span>
                <input
                  value={r[f.name]}
                  onChange={(e) => update(r.key, f.name, e.target.value)}
                  type={f.number ? 'number' : 'text'}
                  step={f.name.endsWith('stock') ? 1 : f.number ? '0.01' : undefined}
                  min={f.number && f.name !== 'opening_stock' ? 0 : undefined}
                  required={f.name === 'sku'}
                  dir={f.ltr ? 'ltr' : undefined}
                  className="input"
                />
              </label>
            ))}
            {rows.length > 1 && (
              <div className="flex items-end">
                <button type="button" className="btn btn-sm btn-danger" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>
                  حذف السطر
                </button>
              </div>
            )}
          </div>
        </fieldset>
      ))}

      {error && (
        <p className="alert-error" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" className="btn" onClick={addRow}>
          + موديل / لون تاني
        </button>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'جارٍ الحفظ…' : rows.length > 1 ? `حفظ ${rows.length} موديلات` : 'حفظ المنتج'}
        </button>
      </div>
    </form>
  );
}
