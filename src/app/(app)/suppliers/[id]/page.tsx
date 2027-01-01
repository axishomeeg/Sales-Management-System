import Link from 'next/link';
import { notFound } from 'next/navigation';
import { EmptyRow, Field, PageHeader, StatCard } from '@/components/ui';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { deleteSupplier, paySupplier, saveSupplier, setSupplierActive, voidPayment } from '@/features/purchases/actions';
import { PaymentsTable } from '@/features/purchases/components/PaymentsTable';
import { SupplierFields } from '@/features/purchases/components/SupplierFields';
import { PURCHASE_PAY_METHODS, payState } from '@/features/purchases/constants';
import { allowed } from '@/lib/auth';
import { fetchAll } from '@/lib/fetch-all';
import { fmtDate, money, num, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const { id } = await params;
  const db = await createClient();
  const { data } = await db.from('v_supplier_balances').select('*').eq('id', id).maybeSingle();
  const s = data as any;
  if (!s) notFound();
  const [invoices, payments, bought] = await Promise.all([
    fetchAll<any>((a, b) => db.from('v_purchase_totals').select('*').eq('supplier_id', id).order('purchase_date', { ascending: false }).order('id').range(a, b)),
    fetchAll<any>((a, b) => db.from('supplier_payments').select('*').eq('supplier_id', id).order('paid_on', { ascending: false }).order('id').range(a, b)),
    db.from('purchase_items')
      .select('id,quantity_received,unit_cost,products(id,product_name,variant_name),purchases!inner(id,ref_number,purchase_date,status,supplier_id)')
      .eq('purchases.supplier_id', id)
      .eq('purchases.status', 'received')
      .limit(1000),
  ]);
  const lines = ((bought.data ?? []) as any[]).sort((a, b) => b.purchases.purchase_date.localeCompare(a.purchases.purchase_date));
  const canDelete = await allowed('delete');
  const due = Number(s.due);
  const unused = invoices.length === 0 && payments.length === 0;

  return (
    <>
      <PageHeader
        title={s.name}
        subtitle={[s.phone, s.address, s.active ? null : 'موقوف'].filter(Boolean).join(' · ') || undefined}
        actions={
          <>
            {s.active && <Link href={`/purchases/new?supplier=${id}`} className="btn btn-primary">+ فاتورة شراء</Link>}
            <ConfirmButton action={setSupplierActive.bind(null, id, !s.active)} label={s.active ? 'إيقاف المورد' : 'تفعيل المورد'} className="btn" confirmText={s.active ? 'المورد الموقوف مش هيظهر في الفواتير الجديدة. متأكد؟' : 'تفعيل المورد؟'} />
            {unused && canDelete && <ConfirmButton action={deleteSupplier.bind(null, id)} label="حذف" confirmText="حذف المورد نهائيًا؟" />}
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatCard label="الفواتير المستلمة" value={s.invoices} />
        <StatCard label="إجمالي التعاملات" value={money(s.purchases_total)} />
        <StatCard label="المدفوع" value={money(s.paid)} tone="good" />
        <StatCard label={due < 0 ? 'رصيد ليك عنده' : 'المستحق له'} value={money(Math.abs(due))} tone={due > 0 ? 'bad' : 'good'} />
      </div>

      <details className="card mb-4">
        <summary className="cursor-pointer font-bold text-brand">بيانات المورد والملاحظات</summary>
        <ActionForm key={JSON.stringify([s.name, s.phone, s.email, s.address, s.notes])} action={saveSupplier.bind(null, id)} className="mt-3">
          <SupplierFields supplier={s} />
        </ActionForm>
      </details>

      <h2 className="mb-2 mt-8 font-bold text-brand">دفعة على الحساب</h2>
      <p className="mb-2 text-sm text-stone-500">لدفعة على فاتورة معينة افتح الفاتورة وسجلها من هناك، عشان المتبقي عليها يتحدث.</p>
      <div className="card mb-3">
        <ActionForm key={due} action={paySupplier.bind(null, id, null)} submitLabel="تسجيل الحركة" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-5">
            <Field label="النوع">
              <select name="kind" className="input">
                <option value="payment">دفعة للمورد</option>
                <option value="refund">استرداد من المورد</option>
              </select>
            </Field>
            <Field label="المبلغ"><input type="number" name="amount" min={0.01} step="0.01" required className="input" /></Field>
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
      <PaymentsTable rows={payments} canVoid={canDelete} voidAction={voidPayment} invoices={new Map(invoices.map((i) => [i.id, i.ref_number]))} />

      <h2 className="mb-2 mt-8 font-bold text-brand">فواتير المورد</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>المرجع</th><th>التاريخ</th><th>فاتورة المورد</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th></tr></thead>
          <tbody>
            {invoices.length === 0 && <EmptyRow cols={7} text="لا توجد فواتير" />}
            {invoices.map((r) => {
              const state = r.status === 'draft' ? { label: 'مسودة', color: '#E7E5E4' } : payState(Number(r.net_total), Number(r.paid));
              return (
                <tr key={r.id}>
                  <td dir="ltr"><Link href={`/purchases/${r.id}`}>{r.ref_number}</Link></td>
                  <td>{fmtDate(r.purchase_date)}</td>
                  <td>{r.invoice_number ?? '—'}</td>
                  <td>{money(r.net_total)}</td>
                  <td>{money(r.paid)}</td>
                  <td>{money(r.remaining)}</td>
                  <td><span className="badge" style={{ background: state.color }}>{state.label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2 className="mb-2 mt-8 font-bold text-brand">اللي اشتريناه منه</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>التاريخ</th><th>المنتج</th><th>الكمية</th><th>سعر القطعة</th><th>الفاتورة</th></tr></thead>
          <tbody>
            {lines.length === 0 && <EmptyRow cols={5} text="لا توجد مشتريات مستلمة" />}
            {lines.map((l) => (
              <tr key={l.id}>
                <td>{fmtDate(l.purchases.purchase_date)}</td>
                <td><Link href={`/products/${l.products?.id}`}>{[l.products?.product_name, l.products?.variant_name].filter(Boolean).join(' - ')}</Link></td>
                <td>{num(l.quantity_received)}</td>
                <td>{money(l.unit_cost)}</td>
                <td dir="ltr"><Link href={`/purchases/${l.purchases.id}`}>{l.purchases.ref_number}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
