import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { Fragment } from 'react';
import Link from 'next/link';
import { EmptyRow, PageHeader, Pagination } from '@/components/ui';
import { money, num, safeLike } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; filter?: string; page?: string }> }) {
  if (!(await allowed('products.view'))) return <NoAccess />;
  const sp = await searchParams;
  const supabase = await createClient();
  const finance = await allowed('finance');
  const canCreate = finance && (await allowed('products.edit'));
  const page = Math.max(1, Number(sp.page) || 1);
  const q = safeLike(sp.q ?? '');
  const filter = sp.filter ?? '';

  if (filter === 'low') {
    // Low stock list comes from the balances view.
    const { data } = await supabase.from('v_inventory_balances').select('*').eq('low_stock', true).order('current_stock');
    const rows = (data ?? []) as any[];
    return (
      <>
        <Header canCreate={canCreate} />
        <Filters q={sp.q} filter={filter} />
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>المنتج</th>
                <th>الفاريانت</th>
                <th>الرصيد</th>
                <th>الحد الأدنى</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && <EmptyRow cols={5} text="لا توجد منتجات منخفضة الرصيد" />}
              {rows.map((r) => (
                <tr key={r.product_id}>
                  <td dir="ltr">
                    <Link href={`/products/${r.product_id}`}>{r.sku}</Link>
                  </td>
                  <td>{r.product_name}</td>
                  <td>{r.variant_name}</td>
                  <td className="font-bold text-red-700">{num(r.current_stock)}</td>
                  <td>{num(r.minimum_stock)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>
    );
  }

  let query = supabase
    .from('products')
    .select('id,sku,product_name,variant_name,base_sale_price,discounted_sale_price,minimum_stock,active', { count: 'exact' })
    .order('product_name')
    .order('variant_name')
    .order('sku')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) query = query.or(`sku.ilike.%${q}%,product_name.ilike.%${q}%,variant_name.ilike.%${q}%,color.ilike.%${q}%`);
  if (filter === 'inactive') query = query.eq('active', false);
  const { data, count } = await query;
  const rows = (data ?? []) as any[];
  const stock = new Map<string, number>();
  if (rows.length) {
    const { data: bal } = await supabase.from('v_inventory_balances').select('product_id,current_stock').in('product_id', rows.map((r) => r.id));
    (bal ?? []).forEach((b: any) => stock.set(b.product_id, Number(b.current_stock)));
  }

  const cost = new Map<string, number>();
  if (finance && rows.length) {
    const { data: costs } = await supabase.from('v_product_costs').select('product_id,purchase_cost').in('product_id', rows.map((r) => r.id));
    (costs ?? []).forEach((c: any) => cost.set(c.product_id, Number(c.purchase_cost)));
  }

  return (
    <>
      <Header canCreate={canCreate} />
      <Filters q={sp.q} filter={filter} />
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>الموديل / اللون</th>
              {finance && <th>التكلفة</th>}
              <th>سعر البيع</th>
              <th>الرصيد الحالي</th>
              <th>الحد الأدنى</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={finance ? 7 : 6} />}
            {rows.map((p, i) => {
              const st = stock.get(p.id) ?? 0;
              const first = i === 0 || rows[i - 1].product_name !== p.product_name;
              return (
                <Fragment key={p.id}>
                  {first && (
                    <tr className="bg-brand-light">
                      <td colSpan={finance ? 6 : 5} className="font-bold text-brand">
                        {p.product_name}
                      </td>
                      <td>
                        {canCreate && (
                          <Link href={`/products/new?from=${p.id}`} className="whitespace-nowrap text-xs">
                            + موديل / لون
                          </Link>
                        )}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td dir="ltr">
                      <Link href={`/products/${p.id}`}>{p.sku}</Link>
                    </td>
                    <td>{p.variant_name || '—'}</td>
                    {finance && <td>{money(cost.get(p.id))}</td>}
                    <td>{money(p.discounted_sale_price ?? p.base_sale_price)}</td>
                    <td className={st <= Number(p.minimum_stock) ? 'font-bold text-red-700' : ''}>{num(st)}</td>
                    <td>{num(p.minimum_stock)}</td>
                    <td>{p.active ? 'نشط' : 'موقوف'}</td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/products" params={{ q: sp.q, filter }} />
    </>
  );
}

function Header({ canCreate }: { canCreate: boolean }) {
  return (
    <PageHeader
      title="المنتجات والمخزون"
      subtitle="كل موديل أو لون له SKU وتكلفة وسعر ومخزون لوحده. الرصيد = رصيد أول المدة + حركات المخزون."
      actions={
        canCreate && (
          <Link href="/products/new" className="btn btn-primary hover:no-underline">
            + منتج جديد
          </Link>
        )
      }
    />
  );
}

function Filters({ q, filter }: { q?: string; filter: string }) {
  return (
    <form className="card mb-4 grid gap-3 sm:grid-cols-4">
      <input name="q" defaultValue={q ?? ''} placeholder="بحث بالكود أو الاسم" className="input sm:col-span-2" />
      <select name="filter" defaultValue={filter} className="input">
        <option value="">كل المنتجات</option>
        <option value="low">منخفضة الرصيد</option>
        <option value="inactive">الموقوفة</option>
      </select>
      <button className="btn btn-primary">بحث</button>
    </form>
  );
}
