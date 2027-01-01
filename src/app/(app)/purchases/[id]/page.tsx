import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyRow, Field, PageHeader, StatCard } from '@/components/ui';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import {
  addAttachment, deleteAttachment, deletePurchase, paySupplier, receivePurchase, returnToSupplier, savePurchase, unreceivePurchase, voidPayment, voidReturn,
} from '@/features/purchases/actions';
import { AttachmentUpload } from '@/features/purchases/components/AttachmentUpload';
import { PaymentsTable } from '@/features/purchases/components/PaymentsTable';
import { PurchaseForm } from '@/features/purchases/components/PurchaseForm';
import { VoidButton } from '@/features/purchases/components/VoidButton';
import { PURCHASE_PAY_METHODS, payState } from '@/features/purchases/constants';
import { getPurchaseOptions } from '@/features/purchases/data';
import { allowed } from '@/lib/auth';
import { fmtDate, money, num, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const productName = (p: any) => [p?.product_name, p?.variant_name].filter(Boolean).join(' - ') || 'منتج';

export default async function PurchasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ warn?: string }> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const [{ id }, { warn }] = await Promise.all([params, searchParams]);
  const db = await createClient();
  const [totals, head, itemRows, payments, returns, attachments] = await Promise.all([
    db.from('v_purchase_totals').select('*').eq('id', id).maybeSingle(),
    db.from('purchases').select('notes,received_at,created_by_name').eq('id', id).maybeSingle(),
    db.from('purchase_items').select('id,product_id,quantity_received,quantity_defective,quantity_returned,unit_cost,units_per_carton,line_notes,landed_unit_cost,cost_before,cost_after,products(product_name,variant_name,sku)').eq('purchase_id', id).order('position'),
    db.from('supplier_payments').select('*').eq('purchase_id', id).order('created_at'),
    db.from('purchase_returns').select('*').eq('purchase_id', id).order('created_at'),
    db.from('purchase_attachments').select('id,file_name,mime,size_bytes,created_by_name,created_at').eq('purchase_id', id).order('created_at'),
  ]);
  const p = totals.data as any;
  if (!p) notFound();
  const h = head.data as any;
  const items = (itemRows.data ?? []) as any[];
  const received = p.status === 'received';
  const canDelete = await allowed('delete');
  const remaining = Number(p.remaining);
  const state = received ? payState(Number(p.net_total), Number(p.paid)) : { label: 'مسودة (لم تُستلم)', color: '#E7E5E4' };
  const returnable = items.filter((i) => Number(i.quantity_received) - Number(i.quantity_returned) > 0);
  const options = received ? null : await getPurchaseOptions({ supplier: p.supplier_id, products: items.map((i) => i.product_id) });
  const itemName = new Map(items.map((i) => [i.id, productName(i.products)]));

  return (
    <>
      <PageHeader
        title={`فاتورة شراء ${p.ref_number}`}
        subtitle={[p.supplier_name, fmtDate(p.purchase_date), p.invoice_number ? `فاتورة المورد ${p.invoice_number}` : null, h?.created_by_name ? `سجلها ${h.created_by_name}` : null].filter(Boolean).join(' · ')}
        actions={
          <>
            <span className="badge" style={{ background: state.color }}>{state.label}</span>
            <Link href={`/purchases/${id}/print`} className="btn hover:no-underline">طباعة / PDF</Link>
            {!received && <ConfirmButton action={receivePurchase.bind(null, id)} label="استلام البضاعة للمخزن" className="btn btn-primary" confirmText="البضاعة وصلت؟ الكميات هتتضاف للمخزون." />}
            {received && <ConfirmButton action={unreceivePurchase.bind(null, id)} label="إلغاء الاستلام" className="btn" confirmText="إلغاء الاستلام؟ الكميات هتتخصم من المخزون وتقدر تعدل الأصناف." />}
            {!received && canDelete && <ConfirmButton action={deletePurchase.bind(null, id)} label="حذف المسودة" confirmText="حذف الفاتورة نهائيًا؟" />}
          </>
        }
      />
      {warn && <p className="alert-warn mb-4" role="alert">الفاتورة اتحفظت، لكن: {warn}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatCard label="إجمالي الفاتورة" value={money(p.supplier_total)} />
        <StatCard label="مرتجع للمورد" value={money(p.returns_value)} />
        <StatCard label="المدفوع" value={money(p.paid)} tone="good" />
        <StatCard label={remaining < 0 ? 'رصيد ليك عند المورد' : 'المتبقي'} value={money(Math.abs(remaining))} tone={remaining > 0 ? 'bad' : 'good'} />
      </div>

      {!received && options ? (
        <PurchaseForm
          action={savePurchase.bind(null, id)}
          suppliers={options.suppliers}
          products={options.products}
          today={today()}
          draft={{
            supplier_id: p.supplier_id,
            purchase_date: p.purchase_date,
            invoice_number: p.invoice_number,
            payment_method: p.payment_method,
            discount_amount: Number(p.discount_amount),
            extra_costs: Number(p.extra_costs),
            extra_to_supplier: p.extra_to_supplier,
            notes: h?.notes ?? null,
            lines: items.map((i) => ({
              product_id: i.product_id,
              quantity_received: Number(i.quantity_received),
              quantity_defective: Number(i.quantity_defective),
              unit_cost: Number(i.unit_cost),
              units_per_carton: i.units_per_carton === null ? null : Number(i.units_per_carton),
              line_notes: i.line_notes,
            })),
          }}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>المنتج</th><th>الكمية</th><th>تالف</th><th>مرتجع</th><th>سعر القطعة</th><th>الإجمالي</th><th>التكلفة بعد الخصم والمصاريف</th><th>تكلفة المنتج</th></tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id}>
                    <td><Link href={`/products/${i.product_id}`}>{productName(i.products)}</Link><span className="block text-xs text-muted" dir="ltr">{i.products?.sku}</span></td>
                    <td>{num(i.quantity_received)}</td>
                    <td>{Number(i.quantity_defective) ? num(i.quantity_defective) : '—'}</td>
                    <td>{Number(i.quantity_returned) ? num(i.quantity_returned) : '—'}</td>
                    <td>{money(i.unit_cost)}</td>
                    <td>{money(Number(i.quantity_received) * Number(i.unit_cost))}</td>
                    <td>{i.landed_unit_cost === null ? '—' : money(i.landed_unit_cost)}</td>
                    <td className="whitespace-nowrap">{i.cost_after === null ? '—' : <>{money(i.cost_before)} ← <strong>{money(i.cost_after)}</strong></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-stone-500">
            خصم {money(p.discount_amount)} · تكاليف إضافية {money(p.extra_costs)}{Number(p.extra_costs) > 0 && !p.extra_to_supplier ? ' (مدفوعة لجهة تانية)' : ''}
            {h?.received_at ? ` · اتستلمت ${fmtDate(h.received_at)}` : ''}
          </p>

          <div className="card mt-4">
            <h2 className="card-title mb-3">بيانات الورقة</h2>
            <ActionForm action={savePurchase.bind(null, id)} submitLabel="حفظ البيانات">
              <input type="hidden" name="items" value="[]" />
              <div className="grid gap-3 sm:grid-cols-4">
                <Field label="تاريخ الشراء"><input type="date" name="purchase_date" required defaultValue={p.purchase_date} className="input" /></Field>
                <Field label="رقم فاتورة المورد"><input name="invoice_number" defaultValue={p.invoice_number ?? ''} className="input" /></Field>
                <Field label="طريقة الدفع">
                  <select name="payment_method" defaultValue={p.payment_method ?? ''} className="input">
                    <option value="">—</option>
                    {PURCHASE_PAY_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </Field>
                <Field label="ملاحظات"><input name="notes" defaultValue={h?.notes ?? ''} className="input" /></Field>
              </div>
            </ActionForm>
          </div>

          <h2 className="mb-2 mt-8 font-bold text-brand">مرتجع للمورد</h2>
          {returnable.length > 0 && (
            <div className="card mb-3">
              <ActionForm action={returnToSupplier.bind(null, id)} submitLabel="تسجيل المرتجع" resetOnSuccess>
                <div className="grid gap-3 sm:grid-cols-4">
                  <Field label="الصنف المرتجع">
                    <select name="item_id" required className="input">
                      {returnable.map((i) => (
                        <option key={i.id} value={i.id}>{productName(i.products)} (لحد {Number(i.quantity_received) - Number(i.quantity_returned)})</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="الكمية"><input type="number" name="quantity" min={1} step="1" required className="input" /></Field>
                  <Field label="تاريخ المرتجع"><input type="date" name="returned_on" required defaultValue={today()} className="input" /></Field>
                  <Field label="السبب"><input name="reason" className="input" /></Field>
                </div>
              </ActionForm>
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>التاريخ</th><th>الصنف</th><th>الكمية</th><th>القيمة</th><th>السبب</th><th>سجله</th><th /></tr></thead>
              <tbody>
                {(returns.data ?? []).length === 0 && <EmptyRow cols={7} text="مفيش مرتجعات" />}
                {((returns.data ?? []) as any[]).map((r) => (
                  <tr key={r.id} className={r.voided_at ? 'opacity-60' : ''}>
                    <td>{fmtDate(r.returned_on)}</td>
                    <td>{itemName.get(r.purchase_item_id) ?? '—'}</td>
                    <td>{num(r.quantity)}</td>
                    <td>{money(Number(r.quantity) * Number(r.unit_value))}</td>
                    <td>{r.reason ?? '—'}{r.voided_at && <span className="block text-xs">ملغي: {r.void_reason} ({r.voided_by_name})</span>}</td>
                    <td>{r.user_name ?? '—'}</td>
                    <td>{!r.voided_at && canDelete && <VoidButton action={voidReturn.bind(null, id, r.id)} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h2 className="mb-2 mt-8 font-bold text-brand">الدفعات</h2>
      {p.supplier_id && remaining !== 0 && (
        <div className="card mb-3">
          <ActionForm key={remaining} action={paySupplier.bind(null, p.supplier_id, id)} submitLabel={remaining > 0 ? 'تسجيل الدفعة' : 'تسجيل استرداد من المورد'} resetOnSuccess>
            <input type="hidden" name="kind" value={remaining > 0 ? 'payment' : 'refund'} />
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="المبلغ"><input type="number" name="amount" min={0.01} max={Math.abs(remaining)} step="0.01" required defaultValue={Math.abs(remaining)} className="input" /></Field>
              <Field label="التاريخ"><input type="date" name="paid_on" required defaultValue={today()} className="input" /></Field>
              <Field label="طريقة الدفع">
                <select name="method" className="input">
                  {PURCHASE_PAY_METHODS.filter((m) => m !== 'آجل').map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </Field>
              <Field label="ملاحظة"><input name="note" className="input" /></Field>
            </div>
          </ActionForm>
        </div>
      )}
      <PaymentsTable rows={(payments.data ?? []) as any[]} canVoid={canDelete} voidAction={voidPayment} />

      <h2 className="mb-2 mt-8 font-bold text-brand">صورة فاتورة المورد ومستنداتها</h2>
      <div className="card">
        <ul className="mb-3 space-y-2">
          {(attachments.data ?? []).length === 0 && <li className="text-sm text-stone-400">مفيش مرفقات</li>}
          {((attachments.data ?? []) as any[]).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 text-sm">
              <a href={`/api/purchases/attachments/${a.id}`} target="_blank" rel="noreferrer" className="font-semibold" dir="auto">{a.file_name}</a>
              <span className="text-xs text-stone-500">{Math.max(1, Math.round(a.size_bytes / 1024))} ك.ب · {fmtDate(a.created_at)}</span>
              {canDelete && <ConfirmButton action={deleteAttachment.bind(null, id, a.id)} label="حذف" className="btn btn-sm" confirmText="حذف المرفق؟" />}
            </li>
          ))}
        </ul>
        <AttachmentUpload action={addAttachment.bind(null, id)} />
      </div>
    </>
  );
}
