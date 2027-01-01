import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { ProductForm } from '@/features/products/components/ProductForm';
import { EmptyRow, Field, PageHeader, StatCard } from '@/components/ui';
import { MANUAL_MOVEMENTS } from '@/lib/constants';
import { fmtDate, money, num, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import type { PriceHistory, Product } from '@/lib/types';
import { addMovement, addPriceChange, deletePriceChange, deleteProduct, saveProduct } from '@/features/products/actions';

export const dynamic = 'force-dynamic';

const MOVEMENT_LABELS: Record<string, string> = {
  opening: 'رصيد افتتاحي',
  purchase_received: 'توريد',
  manual_in: 'وارد',
  manual_out: 'منصرف',
  damaged: 'تالف',
  adjustment: 'تسوية جرد',
  order_fulfillment: 'صرف لطلب',
  order_return: 'مرتجع',
  exchange_return: 'قطعة راجعة من استبدال',
  defective_return: 'مرتجع تالف',
  purchase_return: 'مرتجع للمورد',
};

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('products.view'))) return <NoAccess />;
  const { id } = await params;
  const supabase = await createClient();
  const finance = await allowed('finance');
  const canEdit = await allowed('products.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const canPrice = canEdit && finance;
  const { data: product } = await supabase
    .from('products')
    .select('id,sku,product_name,variant_name,color,model_size,base_sale_price,discounted_sale_price,opening_stock,minimum_stock,active,deduct_stock_on_fulfillment,description')
    .eq('id', id).maybeSingle();
  if (!product) notFound();
  const [balRes, histRes, movRes] = await Promise.all([
    supabase.from('v_inventory_balances').select('current_stock,low_stock').eq('product_id', id).maybeSingle(),
    supabase.from('product_price_history').select('id,product_id,effective_from,base_sale_price,discounted_sale_price,notes').eq('product_id', id).order('effective_from', { ascending: false }),
    supabase
      .from('inventory_transactions')
      .select('id,transaction_date,movement_type,quantity_change,notes,orders(order_number)')
      .eq('product_id', id)
      .order('created_at', { ascending: false })
      .limit(40),
  ]);
  // The other models / colours of the same product.
  const { data: siblingRows } = await supabase
    .from('products')
    .select('id,sku,variant_name,base_sale_price,discounted_sale_price,active')
    .eq('product_name', (product as Product).product_name)
    .order('variant_name')
    .order('sku');
  const siblings = (siblingRows ?? []) as Pick<Product, 'id' | 'sku' | 'variant_name' | 'base_sale_price' | 'discounted_sale_price' | 'active'>[];
  const ids = siblings.map((s) => s.id);
  const [sibStock, sibCost] = await Promise.all([
    supabase.from('v_inventory_balances').select('product_id,current_stock').in('product_id', ids),
    finance ? supabase.from('v_product_costs').select('product_id,purchase_cost').in('product_id', ids) : Promise.resolve({ data: [] }),
  ]);
  const stockOf = new Map(((sibStock.data ?? []) as any[]).map((b) => [b.product_id, Number(b.current_stock)]));
  const costOf = new Map(((sibCost.data ?? []) as any[]).map((c) => [c.product_id, Number(c.purchase_cost)]));
  const bal = balRes.data as { current_stock: number; low_stock: boolean } | null;
  const hist = (histRes.data ?? []) as PriceHistory[];
  const movs = (movRes.data ?? []) as any[];
  const p = product as Product;
  const bought = finance
    ? (((await supabase
        .from('purchase_items')
        .select('id,quantity_received,quantity_returned,unit_cost,landed_unit_cost,purchases!inner(id,ref_number,purchase_date,status,suppliers(name))')
        .eq('product_id', id)
        .eq('purchases.status', 'received')
        .limit(200)).data ?? []) as any[]).sort((a, b) => b.purchases.purchase_date.localeCompare(a.purchases.purchase_date))
    : [];
  const histCost = new Map<string, number>();
  if (finance) {
    const [own, past] = await Promise.all([
      supabase.from('v_product_costs').select('purchase_cost').eq('product_id', id).maybeSingle(),
      supabase.from('v_price_history_costs').select('id,purchase_cost').eq('product_id', id),
    ]);
    p.purchase_cost = Number(own.data?.purchase_cost ?? 0);
    (past.data ?? []).forEach((c: any) => histCost.set(c.id, Number(c.purchase_cost)));
  }

  return (
    <>
      <PageHeader
        title={`${p.product_name}${p.variant_name ? ' - ' + p.variant_name : ''}`}
        subtitle={`SKU: ${p.sku}`}
        actions={canDelete && <ConfirmButton action={deleteProduct.bind(null, id)} label="حذف المنتج" confirmText="حذف المنتج نهائيًا؟" />}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="الرصيد الحالي" value={num(bal?.current_stock ?? 0)} tone={bal?.low_stock ? 'bad' : 'good'} hint={bal?.low_stock ? 'تحت حد إعادة الطلب' : undefined} />
        {finance && <StatCard label="تكلفة الشراء الحالية" value={money(p.purchase_cost)} />}
        <StatCard label="سعر البيع الحالي" value={money(p.discounted_sale_price ?? p.base_sale_price)} />
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold text-brand">
          موديلات وألوان «{p.product_name}» ({siblings.length})
        </h2>
        {canPrice && (
          <Link href={`/products/new?from=${id}`} className="btn btn-sm hover:no-underline">
            + موديل / لون
          </Link>
        )}
      </div>
      <div className="table-wrap mb-6">
        <table className="table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>النسخة</th>
              {finance && <th>التكلفة</th>}
              <th>سعر البيع</th>
              <th>الرصيد</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {siblings.map((s) => (
              <tr key={s.id} className={s.id === id ? 'bg-brand-light font-semibold' : ''}>
                <td dir="ltr">{s.id === id ? s.sku : <Link href={`/products/${s.id}`}>{s.sku}</Link>}</td>
                <td>{s.variant_name ?? '—'}</td>
                {finance && <td>{money(costOf.get(s.id))}</td>}
                <td>{money(s.discounted_sale_price ?? s.base_sale_price)}</td>
                <td>{num(stockOf.get(s.id) ?? 0)}</td>
                <td>{s.active ? 'نشط' : 'موقوف'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* The form is rebuilt when moving between variants, so it never shows the previous one's values. */}
      <ProductForm key={id} product={p} action={saveProduct.bind(null, id)} readOnly={!canEdit} showCost={finance} hasSiblings={siblings.length > 1} />

      <h2 className="mb-2 mt-8 font-bold text-brand">سجل تغيّر الأسعار</h2>
      <p className="mb-2 text-sm text-stone-500">الطلبات القديمة تحتفظ بسعر وتكلفة يوم الطلب. أضف هنا سعرًا جديدًا بتاريخ سريانه.</p>
      {canPrice && (
      <div className="card mb-3">
        <ActionForm action={addPriceChange.bind(null, id)} submitLabel="إضافة سعر جديد">
          <div className="grid gap-3 sm:grid-cols-5">
            <Field label="يسري من">
              <input type="date" name="effective_from" required defaultValue={today()} className="input" />
            </Field>
            <Field label="تكلفة الشراء">
              <input type="number" step="0.01" min={0} name="purchase_cost" required defaultValue={p.purchase_cost} className="input" />
            </Field>
            <Field label="سعر البيع">
              <input type="number" step="0.01" min={0} name="base_sale_price" required defaultValue={p.base_sale_price} className="input" />
            </Field>
            <Field label="بعد الخصم">
              <input type="number" step="0.01" min={0} name="discounted_sale_price" defaultValue={p.discounted_sale_price ?? ''} className="input" />
            </Field>
            <Field label="ملاحظة">
              <input name="notes" className="input" />
            </Field>
          </div>
        </ActionForm>
      </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>يسري من</th>
              {finance && <th>التكلفة</th>}
              <th>سعر البيع</th>
              <th>بعد الخصم</th>
              <th>ملاحظة</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {hist.length === 0 && <EmptyRow cols={finance ? 6 : 5} text="لا توجد تغييرات أسعار (يُستخدم السعر الحالي للمنتج)" />}
            {hist.map((h) => (
              <tr key={h.id}>
                <td>{fmtDate(h.effective_from)}</td>
                {finance && <td>{money(histCost.get(h.id))}</td>}
                <td>{money(h.base_sale_price)}</td>
                <td>{h.discounted_sale_price != null ? money(h.discounted_sale_price) : '—'}</td>
                <td>{h.notes}</td>
                <td>
                  {canPrice && <ConfirmButton action={deletePriceChange.bind(null, id, h.id)} label="حذف" className="btn btn-sm" />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {finance && (
        <>
          <h2 className="mb-2 mt-8 font-bold text-brand">مشتريات المنتج</h2>
          <p className="mb-2 text-sm text-stone-500">
            إجمالي الكمية المشتراة: {num(bought.reduce((s, l) => s + Number(l.quantity_received) - Number(l.quantity_returned), 0))} قطعة
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>التاريخ</th><th>المورد</th><th>الكمية</th><th>مرتجع</th><th>سعر القطعة</th><th>بالمصاريف</th><th>الفاتورة</th></tr></thead>
              <tbody>
                {bought.length === 0 && <EmptyRow cols={7} text="لا توجد مشتريات مسجلة" />}
                {bought.map((l) => (
                  <tr key={l.id}>
                    <td>{fmtDate(l.purchases.purchase_date)}</td>
                    <td>{l.purchases.suppliers?.name ?? '—'}</td>
                    <td>{num(l.quantity_received)}</td>
                    <td>{Number(l.quantity_returned) ? num(l.quantity_returned) : '—'}</td>
                    <td>{money(l.unit_cost)}</td>
                    <td>{l.landed_unit_cost === null ? '—' : money(l.landed_unit_cost)}</td>
                    <td dir="ltr"><Link href={`/purchases/${l.purchases.id}`}>{l.purchases.ref_number}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="mb-2 mt-8 font-bold text-brand">حركات المخزون</h2>
      {canEdit && (
      <div className="card mb-3">
        <ActionForm action={addMovement.bind(null, id)} submitLabel="تسجيل الحركة" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="نوع الحركة">
              <select name="kind" required className="input">
                {MANUAL_MOVEMENTS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="الكمية">
              <input type="number" name="quantity" min={1} step="1" required className="input" />
            </Field>
            <Field label="التاريخ">
              <input type="date" name="transaction_date" defaultValue={today()} className="input" />
            </Field>
            <Field label="ملاحظة">
              <input name="notes" className="input" />
            </Field>
          </div>
        </ActionForm>
      </div>
      )}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>النوع</th>
              <th>الكمية</th>
              <th>الطلب</th>
              <th>ملاحظة</th>
            </tr>
          </thead>
          <tbody>
            {movs.length === 0 && <EmptyRow cols={5} text="لا توجد حركات" />}
            {movs.map((m) => (
              <tr key={m.id}>
                <td>{fmtDate(m.transaction_date)}</td>
                <td>{MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}</td>
                <td className={Number(m.quantity_change) < 0 ? 'text-red-700' : 'text-green-700'} dir="ltr">
                  {Number(m.quantity_change) > 0 ? '+' : ''}
                  {num(m.quantity_change)}
                </td>
                <td>{m.orders?.order_number ?? '—'}</td>
                <td>{m.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
