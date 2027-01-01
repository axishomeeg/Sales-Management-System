import Link from 'next/link';
import { EmptyRow, PageHeader, Pagination, StatCard } from '@/components/ui';
import { ActionForm } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { saveCostMethod } from '@/features/purchases/actions';
import { COST_METHODS, payState } from '@/features/purchases/constants';
import { allowed } from '@/lib/auth';
import { fetchAll } from '@/lib/fetch-all';
import { fmtDate, money, safeLike } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;
type Search = { q?: string; supplier?: string; from?: string; to?: string; status?: string; pay?: string; page?: string };
const isDate = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const isId = (v?: string) => (v && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);

export default async function PurchasesPage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const db = await createClient();
  const q = safeLike(sp.q ?? '');
  const filtered = <T,>(query: T): T => {
    let x = query as any;
    if (q) x = x.or(`ref_number.ilike.%${q}%,invoice_number.ilike.%${q}%,supplier_name.ilike.%${q}%`);
    if (isId(sp.supplier)) x = x.eq('supplier_id', sp.supplier);
    if (isDate(sp.from)) x = x.gte('purchase_date', sp.from);
    if (isDate(sp.to)) x = x.lte('purchase_date', sp.to);
    if (sp.status === 'draft' || sp.status === 'received') x = x.eq('status', sp.status);
    if (sp.pay === 'due') x = x.gt('remaining', 0);
    if (sp.pay === 'paid') x = x.eq('remaining', 0);
    return x as T;
  };
  const [list, all, suppliers, balances, settings] = await Promise.all([
    filtered(db.from('v_purchase_totals').select('*', { count: 'exact' }))
      .order('purchase_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    fetchAll<any>((a, b) => filtered(db.from('v_purchase_totals').select('net_total,paid,remaining,status')).order('id').range(a, b)),
    db.from('suppliers').select('id,name').order('name'),
    db.from('v_supplier_balances').select('due'),
    db.from('purchase_settings').select('cost_method').maybeSingle(),
  ]);
  const rows = (list.data ?? []) as any[];
  const received = all.filter((r) => r.status === 'received');
  const sumOf = (k: string) => received.reduce((s, r) => s + Number(r[k]), 0);
  const dues = ((balances.data ?? []) as any[]).reduce((s, r) => s + Math.max(0, Number(r.due)), 0);
  const method = settings.data?.cost_method ?? 'weighted_average';

  return (
    <>
      <PageHeader
        title="فواتير المشتريات"
        subtitle="شراء البضاعة مش مصروف: بتفضل في المخزن، وتكلفتها بتتحسب لما تتباع."
        actions={
          <>
            <Link href="/suppliers" className="btn hover:no-underline">الموردين</Link>
            <Link href="/purchases/new" className="btn btn-primary">+ فاتورة شراء</Link>
          </>
        }
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatCard label="مشتريات (حسب البحث)" value={money(sumOf('net_total'))} hint="الفواتير المستلمة" />
        <StatCard label="المدفوع على الفواتير دي" value={money(sumOf('paid'))} tone="good" />
        <StatCard label="المتبقي على الفواتير دي" value={money(sumOf('remaining'))} tone="warn" />
        <StatCard label="مستحقات كل الموردين" value={money(dues)} tone="bad" />
      </div>

      <form className="card mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="رقم الفاتورة أو المورد" aria-label="بحث" className="input" />
        <select name="supplier" defaultValue={sp.supplier ?? ''} aria-label="المورد" className="input">
          <option value="">كل الموردين</option>
          {(suppliers.data ?? []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from ?? ''} aria-label="من تاريخ" className="input" />
        <input type="date" name="to" defaultValue={sp.to ?? ''} aria-label="إلى تاريخ" className="input" />
        <select name="pay" defaultValue={sp.pay ?? ''} aria-label="حالة الدفع" className="input">
          <option value="">كل حالات الدفع</option>
          <option value="due">عليها متبقي</option>
          <option value="paid">مدفوعة بالكامل</option>
        </select>
        <button className="btn btn-primary">بحث</button>
      </form>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>المرجع</th><th>التاريخ</th><th>المورد</th><th>فاتورة المورد</th><th>القطع</th><th>الإجمالي</th><th>المدفوع</th><th>المتبقي</th><th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={9} text="لا توجد فواتير" />}
            {rows.map((r) => {
              const state = r.status === 'draft' ? { label: 'مسودة (لم تُستلم)', color: '#E7E5E4' } : payState(Number(r.net_total), Number(r.paid));
              return (
                <tr key={r.id}>
                  <td dir="ltr" className="font-semibold"><Link href={`/purchases/${r.id}`}>{r.ref_number}</Link></td>
                  <td>{fmtDate(r.purchase_date)}</td>
                  <td>{r.supplier_name ?? '—'}</td>
                  <td>{r.invoice_number ?? '—'}</td>
                  <td>{Number(r.units)}</td>
                  <td>{money(r.net_total)}</td>
                  <td>{money(r.paid)}</td>
                  <td className="font-semibold">{money(r.remaining)}</td>
                  <td><span className="badge" style={{ background: state.color }}>{state.label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.count ?? 0} basePath="/purchases" params={{ q: sp.q, supplier: sp.supplier, from: sp.from, to: sp.to, status: sp.status, pay: sp.pay }} />

      <details className="card mt-6 max-w-2xl">
        <summary className="cursor-pointer font-bold text-brand">طريقة حساب تكلفة المنتج: {COST_METHODS.find((m) => m.value === method)?.label}</summary>
        <ActionForm action={saveCostMethod} className="mt-3">
          <div className="space-y-2">
            {COST_METHODS.map((m) => (
              <label key={m.value} className="flex items-start gap-2 text-sm">
                <input type="radio" name="cost_method" value={m.value} defaultChecked={m.value === method} className="mt-1" />
                <span><strong>{m.label}</strong><span className="block text-xs text-stone-500">{m.hint}</span></span>
              </label>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-500">بتتطبق على الفواتير اللي تستلمها بعد كده. الطلبات القديمة بتفضل بتكلفة يومها.</p>
        </ActionForm>
      </details>
    </>
  );
}
