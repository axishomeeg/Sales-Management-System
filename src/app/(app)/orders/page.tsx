import { needsFlexAnswer } from '@/lib/flex';
import { AreaInline } from '@/features/orders/components/AreaInline';
import { OrderSelection, RowCheck, SelectAll } from '@/features/orders/components/OrderSelection';
import { getCarriers } from '@/lib/data/refs';
import { NoAccess } from '@/components/ui/NoAccess';
import { OrderTabs } from '@/features/orders/components/OrderTabs';
import { fetchAll } from '@/lib/fetch-all';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { StatusSelect } from '@/features/orders/components/StatusSelect';
import { CallsCell, EmptyRow, PageHeader, Pagination, RateCell, RatingBadge, StatCard, StatusBadge, TypeBadge } from '@/components/ui';
import { ORDER_SOURCES, ORDER_STATUSES, ORDER_TYPES, labelOf, statusMeta, typeMeta } from '@/lib/constants';
import { currentMonth, fmtDate, money, monthRange, safeLike } from '@/lib/format';
import { digitsOnly } from '@/lib/phone';
import { remainingToCollect } from '@/lib/pricing';
import { depositDue, needsSettlement } from '@/lib/order-flow';
import { createClient } from '@/lib/supabase/server';
import { setOrderStatus } from '@/features/orders/actions';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 100;
// Server actions on this page (bulk changes, sending) may take a while.
export const maxDuration = 60;

/** Ready to be sent to Bosta. */
const sendableNow = (o: { bosta_state: string | null; order_status: string }) => !o.bosta_state && (o.order_status === 'confirmed' || o.order_status === 'preparing');

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; status?: string; type?: string; product?: string; q?: string; page?: string; source?: string }>;
}) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const finance = await allowed('finance');
  const canCreate = await allowed('orders.edit');
  const canStatus = canCreate || (await allowed('shipments.edit'));
  const canArea = canCreate || (await allowed('customers.edit'));
  const supabase = await createClient();
  const page = Math.max(1, Number(sp.page) || 1);
  const month = sp.month === undefined ? currentMonth() : sp.month;
  const q = safeLike(sp.q ?? '');
  const product = sp.product && /^[0-9a-f-]{36}$/i.test(sp.product) ? sp.product : '';
  const products = await fetchAll<{ id: string; product_name: string; variant_name: string | null }>((a, b) =>
    supabase.from('products').select('id,product_name,variant_name').order('product_name').order('id').range(a, b),
  );

  let query = supabase
    .from('orders')
    .select(
      `id,order_number,store_ref,order_date,source,order_type,order_status,follow_up_date,customer_id,confirmation_calls,internal_delivery_rating,carrier_delivery_probability,shipping_offer_type,shipping_customer_charge,flex_paid,shipping_customer_paid_amount,deposit_amount,deposit_required,customer_total_amount,customer_service_classification,customer_service_notes,customer_note,created_at,bosta_state,bosta_tracking,customers(full_name,primary_phone,secondary_phone,internal_delivery_rate,area,address,governorate_id,governorates(name),bosta_districts(name,name_ar,zone_name,zone_name_ar,bosta_cities(governorate_id)))${product ? ',picked:order_items!inner(product_id)' : ''}`,
      { count: 'exact' },
    )
    .order('order_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (/^\d{4}-\d{2}$/.test(month)) {
    const [from, to] = monthRange(month);
    query = query.gte('order_date', from).lt('order_date', to);
  }
  if (sp.status) query = query.eq('order_status', sp.status);
  if (product) query = query.eq('picked.product_id', product);
  if (sp.type) query = query.eq('order_type', sp.type);
  if (ORDER_SOURCES.some((x) => x.value === sp.source)) query = query.eq('source', sp.source!);
  if (q) {
    const d = digitsOnly(q);
    const custParts = [`full_name.ilike.%${q}%`];
    if (d) custParts.push(`primary_phone.ilike.%${d}%`, `secondary_phone.ilike.%${d}%`);
    const { data: cs } = await supabase.from('customers').select('id').or(custParts.join(',')).limit(200);
    const ids = (cs ?? []).map((c: any) => c.id);
    // The store's own number too: the short one customers quote, or the start of the full id.
    const storeParts = [`store_ref.ilike.%${q}%`, ...(q.length >= 6 ? [`store_order_id.ilike.${q}%`] : [])];
    query = query.or([`order_number.ilike.%${q}%`, ...storeParts, ...(ids.length ? [`customer_id.in.(${ids.join(',')})`] : [])].join(','));
  }
  const { data, count, error } = await query;
  const orders = (data ?? []) as any[];
  const ids = orders.map((o) => o.id);

  const [itemsRes, shipRes, finRes] = ids.length
    ? await Promise.all([
        supabase.from('order_items').select('order_id,quantity,products(product_name,variant_name)').in('order_id', ids),
        supabase.from('shipments').select('order_id,shipment_type,shipment_status,tracking_number,shipping_carriers(name),governorate_id,governorates(name)').in('order_id', ids),
        finance ? supabase.from('v_order_financials').select('order_id,actual_shipping_cost,business_shipping_support,estimated_order_profit').in('order_id', ids) : { data: [] },
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const itemsBy = new Map<string, string[]>();
  ((itemsRes.data ?? []) as any[]).forEach((it) => {
    const label = `${it.products?.product_name ?? ''}${it.products?.variant_name ? ' - ' + it.products.variant_name : ''} × ${Number(it.quantity)}`;
    itemsBy.set(it.order_id, [...(itemsBy.get(it.order_id) ?? []), label]);
  });
  const shipBy = new Map<string, any>();
  ((shipRes.data ?? []) as any[]).forEach((s) => {
    if (s.shipment_type !== 'return_to_sender' && !shipBy.has(s.order_id)) shipBy.set(s.order_id, s);
  });
  const finBy = new Map<string, any>(((finRes.data ?? []) as any[]).map((f) => [f.order_id, f]));

  // Repeat customer in the same month: every row after the customer's first order of that month is flagged.
  const seen = new Map<string, string>();
  const dupOf = new Map<string, string>();
  [...orders]
    .sort((a, b) => (a.order_date + a.created_at).localeCompare(b.order_date + b.created_at))
    .forEach((o) => {
      const key = `${o.customer_id}|${o.order_date.slice(0, 7)}`;
      const first = seen.get(key);
      if (first) dupOf.set(o.id, first);
      else seen.set(key, o.order_number);
    });

  const countBy = (st: string) => orders.filter((o) => o.order_status === st).length;
  const sendable = canStatus ? orders.filter(sendableNow).map((o) => o.id as string) : [];
  const carriers = canCreate ? await getCarriers(true) : [];
  const columns = (finance ? 21 : 18) + 1;

  return (
    <>
      <PageHeader
        title="الطلبات"
        subtitle={`${count ?? 0} طلب${month ? ' في الفترة المحددة' : ''}`}
        actions={
          canCreate && (
            <Link href="/orders/new" className="btn btn-primary hover:no-underline">
              + طلب جديد
            </Link>
          )
        }
      />
      <OrderTabs current="all" />
      <form className="card mb-4 grid gap-3 sm:grid-cols-4 xl:grid-cols-7">
        <input type="month" name="month" defaultValue={month} className="input" title="اتركه فارغًا لعرض كل الشهور" />
        <select name="status" defaultValue={sp.status ?? ''} className="input">
          <option value="">كل الحالات</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
        <select name="type" defaultValue={sp.type ?? ''} className="input">
          <option value="">كل الأنواع</option>
          {ORDER_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select name="source" defaultValue={sp.source ?? ''} className="input" aria-label="المصدر">
          <option value="">كل المصادر</option>
          {ORDER_SOURCES.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
        <select name="product" defaultValue={product} className="input">
          <option value="">كل المنتجات</option>
          {products.map((pr) => (
            <option key={pr.id} value={pr.id}>
              {pr.product_name}
              {pr.variant_name ? ` - ${pr.variant_name}` : ''}
            </option>
          ))}
        </select>
        <input name="q" defaultValue={sp.q ?? ''} placeholder="رقم الطلب أو رقم المتجر / اسم / هاتف" className="input" />
        <button className="btn btn-primary">عرض</button>
      </form>

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatCard label="طلبات في الصفحة" value={orders.length} />
        <StatCard label="في انتظار الدفع" value={countBy('awaiting_payment')} tone="warn" />
        <StatCard label="جديدة تحتاج تأكيد" value={countBy('new')} />
        <StatCard label="عملاء متكررون هذا الشهر" value={dupOf.size} tone="warn" hint="طلب جديد لرقم له طلب سابق في نفس الشهر" />
      </div>

      {error && <p className="alert-error mb-3">{error.message}</p>}
      <OrderSelection ids={ids} sendable={sendable} carriers={carriers.map((c) => ({ id: c.id, name: c.name }))} canEdit={canCreate} canStatus={canStatus}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>
                <SelectAll />
              </th>
              <th>رقم الطلب</th>
              <th>التاريخ</th>
              <th>العميل</th>
              <th>المكالمات</th>
              <th>التقييم</th>
              <th>احتمال الاستلام</th>
              <th>استلامه من سجلاتنا</th>
              <th>المحافظة</th>
              <th>المنطقة</th>
              <th>العنوان بالتفصيل</th>
              <th>المنتجات المطلوبة</th>
              <th>مصاريف الشحن على العميل</th>
              <th>إجمالي المطلوب تحصيله</th>
              <th>المتبقي عند الاستلام</th>
              <th>الشركة</th>
              <th>الحالة</th>
              <th>بوسطة</th>
              <th>تصنيف خدمة العملاء</th>
              <th>ملاحظات</th>
              {finance && (
                <>
                  <th>ربح الطلب</th>
                  <th>تكلفة الشحن</th>
                  <th>دعم الشحن</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 && <EmptyRow cols={columns} text="لا توجد طلبات" />}
            {orders.map((o) => {
              const st = statusMeta(o.order_status);
              const tp = typeMeta(o.order_type);
              const rowBg = o.order_type !== 'normal' && tp?.color ? tp.color : st?.color;
              const ship = shipBy.get(o.id);
              const fin = finBy.get(o.id);
              const remaining = remainingToCollect(o);
              const c = o.customers;
              const governorateId: number | null = ship?.governorate_id ?? c?.governorate_id ?? null;
              // The saved district counts only when it belongs to this order's governorate.
              const district = c?.bosta_districts?.bosta_cities?.governorate_id === governorateId ? c.bosta_districts : null;
              const dup = dupOf.get(o.id);
              return (
                <tr key={o.id} className={rowBg ? 'row-tint' : undefined} style={rowBg ? ({ '--row': rowBg } as React.CSSProperties) : undefined}>
                  <td>
                    <RowCheck id={o.id} label={o.order_number} />
                  </td>
                  <td className="whitespace-nowrap font-semibold" style={{ boxShadow: `inset -4px 0 0 ${rowBg ?? 'transparent'}` }}>
                    <Link href={`/orders/${o.id}`}>{o.order_number}</Link> <TypeBadge type={o.order_type} />
                      {o.store_ref && <span className="block text-xs font-normal text-muted">المتجر: <bdi dir="ltr">{o.store_ref}</bdi></span>}
                    {o.source && <span className="block text-[11px] font-normal text-muted">{labelOf(ORDER_SOURCES, o.source)}</span>}
                  </td>
                  <td className="whitespace-nowrap">{fmtDate(o.order_date)}</td>
                  <td style={dup ? { background: '#FCD9A8', fontWeight: 700 } : undefined}>
                    <div>{o.customers?.full_name || '—'}</div>
                    <div dir="ltr" className="text-end text-xs">
                      {o.customers?.primary_phone}
                    </div>
                    {dup && <div className="text-xs">🔁 عميل متكرر — أول طلب {dup}</div>}
                  </td>
                  <td>
                    <CallsCell calls={o.confirmation_calls} />
                  </td>
                  <td>
                    <RatingBadge rating={o.internal_delivery_rating} />
                  </td>
                  <td>
                    <RateCell value={o.carrier_delivery_probability} />
                  </td>
                  <td>
                    <RateCell value={o.customers?.internal_delivery_rate} />
                  </td>
                  <td className="whitespace-nowrap">{ship?.governorates?.name ?? c?.governorates?.name ?? '—'}</td>
                  <td className="min-w-[9rem] text-xs">
                    {district ? (
                      <>
                        <div className="font-semibold">{district.name_ar || district.name}</div>
                        {(district.zone_name_ar || district.zone_name) && <div className="text-stone-500">{district.zone_name_ar || district.zone_name}</div>}
                      </>
                    ) : (
                      <>
                        {c?.area && <div className="mb-1">{c.area}</div>}
                        {canArea && !o.bosta_state && <AreaInline customerId={o.customer_id} governorateId={governorateId} address={c?.address ?? null} />}
                        {!c?.area && !canArea && '—'}
                      </>
                    )}
                  </td>
                  <td className="min-w-[16rem] max-w-[22rem] whitespace-normal break-words text-xs">{c?.address || '—'}</td>
                  <td className="min-w-[14rem] text-xs">{(itemsBy.get(o.id) ?? []).join(' + ') || '—'}</td>
                  <td>{money(o.shipping_customer_charge)}</td>
                  <td className="font-bold">{money(o.customer_total_amount)}</td>
                  <td className="font-bold text-red-800">{money(remaining)}</td>
                  <td>{ship?.shipping_carriers?.name ?? '—'}</td>
                  <td>
                    {canStatus ? (
                      <StatusSelect
                        value={o.order_status}
                        options={ORDER_STATUSES}
                        followUpDate={o.follow_up_date}
                        action={setOrderStatus.bind(null, o.id)}
                        flex={needsFlexAnswer(o, 'returned') ? { suggested: Number(o.shipping_customer_charge) } : undefined}
                      />
                    ) : (
                      <StatusBadge status={o.order_status} />
                    )}
                    {depositDue(o) > 0 && ['new', 'confirmed', 'awaiting_payment', 'postponed'].includes(o.order_status) && (
                      <Link href={`/orders/${o.id}#deposit`} className="badge mt-1 bg-amber-100">عربون ناقص {money(depositDue(o))}</Link>
                    )}
                    {needsSettlement(o) && <Link href={`/orders/${o.id}#deposit`} className="badge mt-1 bg-red-100">عربون محتاج رد/خصم</Link>}
                    {o.order_status === 'postponed' && o.follow_up_date && <div className="mt-1 whitespace-nowrap text-xs">⏰ {fmtDate(o.follow_up_date)}</div>}
                  </td>
                  <td className="whitespace-nowrap text-xs">
                    {o.bosta_state === 'sent' ? (
                      <span className="badge bg-emerald-100" dir="ltr">
                        {o.bosta_tracking}
                      </span>
                    ) : o.bosta_state ? (
                      <Link href={`/orders/${o.id}`} className="badge bg-amber-100">
                        ⚠ محتاج مراجعة
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="text-xs">{o.customer_service_classification}</td>
                  <td className="min-w-[10rem] text-xs">{[o.customer_service_notes, o.customer_note].filter(Boolean).join(' | ')}</td>
                  {finance && (
                    <>
                      <td>{fin ? money(fin.estimated_order_profit) : '—'}</td>
                      <td>{fin ? money(fin.actual_shipping_cost) : '—'}</td>
                      <td>{fin ? money(fin.business_shipping_support) : '—'}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      </OrderSelection>
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/orders" params={{ month, status: sp.status, type: sp.type, source: sp.source, product: product || undefined, q: sp.q }} />
    </>
  );
}
