import Link from 'next/link';
import { EmptyRow, Field, PageHeader, StatCard } from '@/components/ui';
import { ActionForm } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { saveSupplier } from '@/features/purchases/actions';
import { SupplierFields } from '@/features/purchases/components/SupplierFields';
import { allowed } from '@/lib/auth';
import { fmtDate, money, safeLike } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const sp = await searchParams;
  const q = safeLike(sp.q ?? '');
  let query = (await createClient()).from('v_supplier_balances').select('*').order('active', { ascending: false }).order('name');
  if (q) query = query.or(`name.ilike.%${q}%,phone.ilike.%${q}%`);
  const rows = ((await query).data ?? []) as any[];
  const total = (k: string) => rows.reduce((s, r) => s + Number(r[k]), 0);

  return (
    <>
      <PageHeader title="الموردين" subtitle="بيانات كل مورد ومشترياته ودفعاته والمستحق ليه." actions={<Link href="/purchases" className="btn hover:no-underline">فواتير المشتريات</Link>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="إجمالي التعاملات" value={money(total('purchases_total'))} />
        <StatCard label="المدفوع" value={money(total('paid'))} tone="good" />
        <StatCard label="المستحق للموردين" value={money(rows.reduce((s, r) => s + Math.max(0, Number(r.due)), 0))} tone="bad" />
      </div>

      <details className="card mb-4">
        <summary className="cursor-pointer font-bold text-brand">+ مورد جديد</summary>
        <ActionForm action={saveSupplier.bind(null, null)} submitLabel="إضافة المورد" resetOnSuccess className="mt-3">
          <SupplierFields />
        </ActionForm>
      </details>

      <form className="card mb-4 flex flex-wrap items-end gap-3">
        <Field label="بحث" className="grow"><input name="q" defaultValue={sp.q ?? ''} placeholder="اسم المورد أو رقمه" className="input" /></Field>
        <button className="btn btn-primary">بحث</button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>المورد</th><th>الهاتف</th><th>الفواتير</th><th>إجمالي التعاملات</th><th>المدفوع</th><th>المستحق له</th><th>آخر شراء</th></tr></thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={7} text="لا يوجد موردين" />}
            {rows.map((r) => (
              <tr key={r.id} className={r.active ? '' : 'opacity-60'}>
                <td><Link href={`/suppliers/${r.id}`} className="font-semibold">{r.name}</Link>{!r.active && <span className="block text-xs text-muted">موقوف</span>}</td>
                <td dir="ltr" className="text-end">{r.phone ?? '—'}</td>
                <td>{r.invoices}</td>
                <td>{money(r.purchases_total)}</td>
                <td>{money(r.paid)}</td>
                <td className={`font-semibold ${Number(r.due) > 0 ? 'text-red-700' : ''}`}>{Number(r.due) < 0 ? `رصيد لك ${money(-r.due)}` : money(r.due)}</td>
                <td>{fmtDate(r.last_purchase)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
