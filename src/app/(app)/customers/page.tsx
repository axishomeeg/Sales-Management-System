import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { PageHeader, Pagination, RatingBadge, RateCell, EmptyRow } from '@/components/ui';
import { RATINGS } from '@/lib/constants';
import { fmtDate, safeLike } from '@/lib/format';
import { digitsOnly } from '@/lib/phone';
import { getGovernorates } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; gov?: string; rating?: string; page?: string }> }) {
  if (!(await allowed('customers.view'))) return <NoAccess />;
  const sp = await searchParams;
  const canEdit = await allowed('customers.edit');
  const supabase = await createClient();
  const page = Math.max(1, Number(sp.page) || 1);
  const q = safeLike(sp.q ?? '');
  const governorates = await getGovernorates();

  let query = supabase
    .from('customers')
    .select('id,customer_code,full_name,primary_phone,secondary_phone,delivery_rating,carrier_delivery_probability,internal_delivery_rate,customer_type,last_order_at,governorates(name)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (q) {
    const d = digitsOnly(q);
    const parts = [`full_name.ilike.%${q}%`, `customer_code.ilike.%${q}%`];
    if (d) parts.push(`primary_phone.ilike.%${d}%`, `secondary_phone.ilike.%${d}%`);
    query = query.or(parts.join(','));
  }
  if (sp.gov) query = query.eq('governorate_id', Number(sp.gov));
  if (sp.rating) query = query.eq('delivery_rating', sp.rating);
  const { data, count, error } = await query;
  const rows = (data ?? []) as any[];

  const ids = rows.map((r) => r.id);
  const summaries = new Map<string, any>();
  if (ids.length) {
    const { data: s } = await supabase.from('v_customer_summary').select('*').in('customer_id', ids);
    (s ?? []).forEach((x: any) => summaries.set(x.customer_id, x));
  }

  return (
    <>
      <PageHeader
        title="العملاء"
        subtitle={`${count ?? 0} عميل — الاعتماد على رقم الهاتف الأساسي`}
        actions={
          canEdit && (
            <Link href="/customers/new" className="btn btn-primary hover:no-underline">
              + عميل جديد
            </Link>
          )
        }
      />
      <form className="card mb-4 grid gap-3 sm:grid-cols-4">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="بحث بالاسم أو الهاتف أو الكود" className="input sm:col-span-2" />
        <select name="gov" defaultValue={sp.gov ?? ''} className="input">
          <option value="">كل المحافظات</option>
          {governorates.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
        <select name="rating" defaultValue={sp.rating ?? ''} className="input">
          <option value="">كل التقييمات</option>
          {RATINGS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
        <button className="btn btn-primary sm:col-span-4 sm:w-40">بحث</button>
      </form>
      {error && <p className="alert-error mb-3">{error.message}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>الكود</th>
              <th>الاسم</th>
              <th>الهاتف</th>
              <th>المحافظة</th>
              <th>التقييم</th>
              <th>احتمال الاستلام (الشحن)</th>
              <th>نسبة استلامه من سجلاتنا</th>
              <th>الطلبات</th>
              <th>مكتملة</th>
              <th>ملغاة</th>
              <th>مرتجعة</th>
              <th>آخر طلب</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={12} />}
            {rows.map((c) => {
              const s = summaries.get(c.id);
              return (
                <tr key={c.id}>
                  <td className="text-stone-400">{c.customer_code}</td>
                  <td>
                    <Link href={`/customers/${c.id}`}>{c.full_name || '— بدون اسم —'}</Link>
                    {c.customer_type === 'returning' && <span className="badge ms-2 bg-amber-100">متكرر</span>}
                  </td>
                  <td dir="ltr" className="text-end">
                    {c.primary_phone}
                  </td>
                  <td>{c.governorates?.name ?? '—'}</td>
                  <td>
                    <RatingBadge rating={c.delivery_rating} />
                  </td>
                  <td>
                    <RateCell value={c.carrier_delivery_probability} />
                  </td>
                  <td>
                    <RateCell value={c.internal_delivery_rate} />
                  </td>
                  <td>{s?.normal_orders_count ?? 0}</td>
                  <td>{s?.completed_orders_count ?? 0}</td>
                  <td>{s?.cancelled_orders_count ?? 0}</td>
                  <td>{s?.returned_orders_count ?? 0}</td>
                  <td>{fmtDate(c.last_order_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/customers" params={{ q: sp.q, gov: sp.gov, rating: sp.rating }} />
    </>
  );
}
