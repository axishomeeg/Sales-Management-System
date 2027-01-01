import Link from 'next/link';
import { AreaInline } from '@/features/orders/components/AreaInline';
import { Contact } from '@/components/ui/Contact';
import { NoAccess } from '@/components/ui/NoAccess';
import { OrderTabs } from '@/features/orders/components/OrderTabs';
import { QuickAnswer } from '@/features/orders/components/QuickAnswer';
import { CallsCell, PageHeader, Pagination, TypeBadge } from '@/components/ui';
import { allowed } from '@/lib/auth';
import { fetchAll } from '@/lib/fetch-all';
import { fmtDate, money } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type NewLine = { order_id: string; product_id: string; quantity: number; products: { product_name: string; variant_name: string | null } | null };
const productLabel = (p: NewLine['products']) => `${p?.product_name ?? ''}${p?.variant_name ? ' - ' + p.variant_name : ''}`;

export default async function ConfirmOrdersPage({ searchParams }: { searchParams: Promise<{ product?: string; page?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const canEdit = await allowed('orders.edit');
  const supabase = await createClient();
  const product = sp.product && UUID.test(sp.product) ? sp.product : '';
  const page = Math.max(1, Number(sp.page) || 1);

  // Every line of every new order: which products are waiting, and how many orders each.
  const lines = await fetchAll<NewLine>((a, b) =>
    supabase
      .from('order_items')
      .select('order_id,product_id,quantity,products(product_name,variant_name),orders!inner(order_status)')
      .eq('orders.order_status', 'new')
      .order('id')
      .range(a, b),
  );
  const byProduct = new Map<string, { label: string; orders: Set<string> }>();
  lines.forEach((l) => {
    const e = byProduct.get(l.product_id) ?? { label: productLabel(l.products), orders: new Set<string>() };
    e.orders.add(l.order_id);
    byProduct.set(l.product_id, e);
  });
  const chips = [...byProduct.entries()].map(([id, e]) => ({ id, label: e.label, count: e.orders.size })).sort((a, b) => a.label.localeCompare(b.label, 'ar'));

  // Oldest first: whoever ordered first is called first.
  let query = supabase
    .from('orders')
    .select(
      `id,order_number,order_date,order_type,customer_id,confirmation_calls,customer_total_amount,deposit_amount,deposit_required,customer_service_classification,customer_service_notes,customer_note,customers(full_name,primary_phone,secondary_phone,area,address,internal_delivery_rate,governorate_id,bosta_district_id,governorates(name))${product ? ',picked:order_items!inner(product_id)' : ''}`,
      { count: 'exact' },
    )
    .eq('order_status', 'new')
    .order('order_date')
    .order('created_at')
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (product) query = query.eq('picked.product_id', product);
  const { data, count, error } = await query;
  const orders = (data ?? []) as any[];

  // Same customer with another order in the same month → check it before calling.
  const customerIds = [...new Set(orders.map((o) => o.customer_id))];
  const { data: others } = customerIds.length
    ? await supabase.from('orders').select('id,order_number,order_date,customer_id').in('customer_id', customerIds)
    : { data: [] };
  const otherOf = (o: any) =>
    ((others ?? []) as any[]).filter((x) => x.customer_id === o.customer_id && x.id !== o.id && x.order_date.slice(0, 7) === o.order_date.slice(0, 7));

  const index = chips.findIndex((c) => c.id === product);
  const next = chips.find((c, i) => c.id !== product && i > index) ?? chips.find((c) => c.id !== product);
  const chip = (href: string, label: string, n: number | null, active: boolean, key: string) => (
    <Link
      key={key}
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`rounded-full border px-3 py-1.5 text-sm hover:no-underline ${active ? 'border-brand bg-brand font-bold text-white' : 'border-stone-300 bg-white text-stone-700'}`}
    >
      {label}
      {n !== null && <span className="ms-2 tabular-nums opacity-70">{n}</span>}
    </Link>
  );

  return (
    <>
      <PageHeader title="تأكيد الطلبات" subtitle="الطلبات الجديدة، الأقدم أولًا. اختر منتج وخلّص طلباته واحد واحد." />
      <OrderTabs current="confirm" />

      <div className="mb-4 flex flex-wrap gap-2">
        {chip('/orders/confirm', 'كل المنتجات', null, !product, 'all')}
        {chips.map((c) => chip(`/orders/confirm?product=${c.id}`, c.label, c.count, c.id === product, c.id))}
      </div>

      {error && <p className="alert-error mb-3">{error.message}</p>}
      {orders.length === 0 && !error && (
        <div className="card text-center">
          <p className="mb-3 font-bold text-brand">{product ? '✓ خلصت طلبات المنتج ده' : '✓ مفيش طلبات جديدة محتاجة تأكيد'}</p>
          {product && next && (
            <Link href={`/orders/confirm?product=${next.id}`} className="btn btn-primary hover:no-underline">
              المنتج التالي: {next.label} ({next.count})
            </Link>
          )}
        </div>
      )}

      <ol className="grid gap-3 xl:grid-cols-2">
        {orders.map((o, i) => {
          const c = o.customers;
          const dup = otherOf(o);
          return (
            <li key={o.id} className="card space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="badge bg-stone-100 tabular-nums">{(page - 1) * PAGE_SIZE + i + 1}</span>
                <Link href={`/orders/${o.id}`} className="font-bold">
                  {o.order_number}
                </Link>
                <TypeBadge type={o.order_type} />
                <span className="text-xs text-stone-500">{fmtDate(o.order_date)}</span>
                <span className="ms-auto text-xs text-stone-500">
                  المكالمات <CallsCell calls={o.confirmation_calls} />
                </span>
              </div>
              <div>
                <div className="font-semibold">{c?.full_name || 'بدون اسم'}</div>
                <Contact phone={c?.primary_phone} secondary={c?.secondary_phone} />
                <div className="mt-1 text-sm text-stone-600">{[c?.governorates?.name, c?.area, c?.address].filter(Boolean).join(' — ') || 'لا يوجد عنوان'}</div>
                {canEdit && c && !c.bosta_district_id && (
                  <div className="mt-1.5">
                    <AreaInline customerId={o.customer_id} governorateId={c.governorate_id} address={c.address} />
                  </div>
                )}
              </div>
              <ul className="space-y-1 text-sm">
                {lines
                  .filter((l) => l.order_id === o.id)
                  .map((l, k) => (
                    <li key={k} className={l.product_id === product ? 'rounded bg-brand-light px-2 py-1 font-bold' : 'px-2'}>
                      {productLabel(l.products)} × {Number(l.quantity)}
                    </li>
                  ))}
              </ul>
              <div className="text-sm">
                إجمالي المطلوب: <b>{money(o.customer_total_amount)}</b>
                {Number(o.deposit_amount) > 0 && <span className="text-stone-500"> — عربون مستلم {money(o.deposit_amount)}</span>}
                {Number(o.deposit_required) > Number(o.deposit_amount) && <span className="font-semibold text-amber-700"> — مطلوب عربون {money(o.deposit_required)} بعد التأكيد</span>}
              </div>
              {[o.customer_service_classification, o.customer_service_notes, o.customer_note].some(Boolean) && (
                <div className="text-xs text-stone-600">{[o.customer_service_classification, o.customer_service_notes, o.customer_note].filter(Boolean).join(' | ')}</div>
              )}
              {dup.length > 0 && (
                <div className="alert-warn text-xs">
                  🔁 العميل له طلب تاني في نفس الشهر:{' '}
                  {dup.map((d) => (
                    <Link key={d.id} href={`/orders/${d.id}`} className="me-2">
                      {d.order_number}
                    </Link>
                  ))}
                </div>
              )}
              {canEdit && <QuickAnswer orderId={o.id} orderNumber={o.order_number} from="new" />}
            </li>
          );
        })}
      </ol>
      <Pagination page={page} pageSize={PAGE_SIZE} total={count ?? 0} basePath="/orders/confirm" params={{ product: product || undefined }} />
    </>
  );
}
