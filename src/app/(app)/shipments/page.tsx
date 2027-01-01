import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { EmptyRow, PageHeader, Pagination, ShipmentStatusBadge, StatCard } from '@/components/ui';
import { SHIPMENT_STATUSES, SHIPMENT_TYPES, labelOf } from '@/lib/constants';
import { fmtDate, money, safeLike } from '@/lib/format';
import { getCarriers } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 100;

export default async function ShipmentsPage({ searchParams }: { searchParams: Promise<{ status?: string; carrier?: string; type?: string; q?: string; page?: string }> }) {
  if (!(await allowed('shipments.view'))) return <NoAccess />;
  const sp = await searchParams;
  const finance = await allowed('finance');
  const supabase = await createClient();
  const page = Math.max(1, Number(sp.page) || 1);
  const q = safeLike(sp.q ?? '');
  const carriers = await getCarriers();

  let query = supabase
    .from('shipments')
    .select(
      'id,order_id,shipment_type,shipment_status,tracking_number,shipped_at,delivered_at,returned_at,actual_delivery_cost,actual_return_cost,actual_exchange_cost,actual_pickup_cost,customer_shipping_charge,business_shipping_support,shipping_carriers(name),governorates(name),orders(order_number,order_date,order_status,customers(full_name,primary_phone))',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (sp.status) query = query.eq('shipment_status', sp.status);
  if (sp.carrier) query = query.eq('carrier_id', sp.carrier);
  if (sp.type) query = query.eq('shipment_type', sp.type);
  if (q) {
    const { data: os } = await supabase.from('orders').select('id').ilike('order_number', `%${q}%`).limit(200);
    const ids = (os ?? []).map((o: any) => o.id);
    query = query.or([`tracking_number.ilike.%${q}%`, ...(ids.length ? [`order_id.in.(${ids.join(',')})`] : [])].join(','));
  }
  const { data, count, error } = await query;
  const rows = (data ?? []) as any[];

  const counts = await Promise.all(SHIPMENT_STATUSES.map((s) => supabase.from('shipments').select('id', { count: 'exact', head: true }).eq('shipment_status', s.value)));
  const totalCost = rows.reduce((a, r) => a + Number(r.actual_delivery_cost) + Number(r.actual_return_cost) + Number(r.actual_exchange_cost) + Number(r.actual_pickup_cost), 0);
  const totalCharge = rows.reduce((a, r) => a + Number(r.customer_shipping_charge), 0);

  return (
    <>
      <PageHeader title="الشحنات" subtitle="تُنشأ الشحنة تلقائيًا عند حفظ الطلب بشركة شحن، وتتزامن حالتها مع حالة الطلب." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {SHIPMENT_STATUSES.map((s, i) => (
          <Link key={s.value} href={`/shipments?status=${s.value}`} className="hover:no-underline">
            <StatCard label={s.label} value={counts[i].count ?? 0} />
          </Link>
        ))}
      </div>
      <form className="card mb-4 grid gap-3 sm:grid-cols-5">
        <select name="status" defaultValue={sp.status ?? ''} className="input">
          <option value="">كل الحالات</option>
          {SHIPMENT_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select name="carrier" defaultValue={sp.carrier ?? ''} className="input">
          <option value="">كل الشركات</option>
          {carriers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="type" defaultValue={sp.type ?? ''} className="input">
          <option value="">كل الأنواع</option>
          {SHIPMENT_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <input name="q" defaultValue={sp.q ?? ''} placeholder="رقم التتبع / رقم الطلب" className="input" />
        <button className="btn btn-primary">بحث</button>
      </form>
      {error && <p className="alert-error mb-3">{error.message}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>رقم الطلب</th>
              <th>العميل</th>
              <th>الشركة</th>
              <th>المحافظة</th>
              <th>النوع</th>
              <th>رقم التتبع</th>
              <th>الحالة</th>
              <th>تاريخ الشحن</th>
              {finance && <th>تكلفة الشركة</th>}
              <th>على العميل</th>
              {finance && <th>الدعم</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={finance ? 12 : 10} text="لا توجد شحنات" />}
            {rows.map((s) => {
              const cost = Number(s.actual_delivery_cost) + Number(s.actual_return_cost) + Number(s.actual_exchange_cost) + Number(s.actual_pickup_cost);
              return (
                <tr key={s.id}>
                  <td>
                    <Link href={`/orders/${s.order_id}`}>{s.orders?.order_number}</Link>
                  </td>
                  <td>
                    <div>{s.orders?.customers?.full_name ?? '—'}</div>
                    <div dir="ltr" className="text-end text-xs text-stone-500">
                      {s.orders?.customers?.primary_phone}
                    </div>
                  </td>
                  <td>{s.shipping_carriers?.name ?? '—'}</td>
                  <td>{s.governorates?.name ?? '—'}</td>
                  <td>{labelOf(SHIPMENT_TYPES, s.shipment_type)}</td>
                  <td dir="ltr" className="text-end">
                    {s.tracking_number ?? '—'}
                  </td>
                  <td>
                    <ShipmentStatusBadge status={s.shipment_status} />
                  </td>
                  <td>{fmtDate(s.shipped_at)}</td>
                  {finance && <td>{money(cost)}</td>}
                  <td>{money(s.customer_shipping_charge)}</td>
                  {finance && <td>{money(s.business_shipping_support)}</td>}
                  <td>
                    <Link href={`/shipments/${s.id}`} className="btn btn-sm hover:no-underline">
                      فتح
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="bg-stone-100 font-bold">
                <td colSpan={8}>إجمالي الصفحة</td>
                {finance && <td>{money(totalCost)}</td>}
                <td>{money(totalCharge)}</td>
                {finance && <td>{money(totalCost - totalCharge)}</td>}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/shipments" params={{ status: sp.status, carrier: sp.carrier, type: sp.type, q: sp.q }} />
    </>
  );
}
