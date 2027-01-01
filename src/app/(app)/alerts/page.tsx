import Link from 'next/link';
import { Contact } from '@/components/ui/Contact';
import { EnableNotifications } from '@/features/alerts/components/EnableNotifications';
import { ConfirmButton } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { ReturnButton } from '@/features/orders/components/FlexPrompt';
import { QuickAnswer } from '@/features/orders/components/QuickAnswer';
import { PageHeader, StatusBadge } from '@/components/ui';
import { DEAD_STATUSES, depositDue } from '@/lib/order-flow';
import { allowed } from '@/lib/auth';
import { fetchAll } from '@/lib/fetch-all';
import { needsFlexAnswer } from '@/lib/flex';
import { fmtDate, money } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { setOrderStatus } from '@/features/orders/actions';

export const dynamic = 'force-dynamic';

type Alert = {
  id: string;
  order_number: string;
  order_date: string;
  customer_total_amount: number;
  customer_service_notes: string | null;
  customer_note: string | null;
  follow_up_date: string | null;
  shipped_at: string | null;
  kind: 'followup' | 'overdue';
  is_due: boolean;
  days_shipped: number | null;
  customers: { full_name: string | null; primary_phone: string; secondary_phone: string | null } | null;
};

export default async function AlertsPage() {
  const [ordersView, shipmentsView, ordersEdit, shipmentsEdit] = await Promise.all([
    allowed('orders.view'),
    allowed('shipments.view'),
    allowed('orders.edit'),
    allowed('shipments.edit'),
  ]);
  if (!ordersView && !shipmentsView) return <NoAccess />;
  const supabase = await createClient();
  const alerts = await fetchAll<Alert>((a, b) =>
    supabase
      .from('v_order_alerts')
      .select('*,customers(full_name,primary_phone,secondary_phone)')
      .order('follow_up_date', { nullsFirst: true })
      .order('shipped_at')
      .order('id')
      .range(a, b),
  );
  // What the "came back" buttons need to know about the late parcels.
  const lateIds = alerts.filter((x) => x.kind === 'overdue').map((x) => x.id);
  const lateMoney = new Map<string, { order_type: string; shipping_customer_charge: number; flex_paid: boolean | null }>();
  for (let i = 0; i < lateIds.length; i += 200) {
    const { data } = await supabase.from('orders').select('id,order_type,shipping_customer_charge,flex_paid').in('id', lateIds.slice(i, i + 200));
    for (const o of data ?? []) lateMoney.set(o.id, o);
  }
  // Deposits: money held on an order that will not go through, and orders still waiting to be paid.
  const [deadDeposits, waitingDeposits] = ordersView
    ? await Promise.all([
        supabase.from('orders').select('id,order_number,order_status,deposit_amount,customers(full_name,primary_phone)').in('order_status', DEAD_STATUSES).gt('deposit_amount', 0).order('order_date').limit(200),
        supabase.from('orders').select('id,order_number,order_date,deposit_required,deposit_amount,customers(full_name,primary_phone)').eq('order_status', 'awaiting_payment').gt('deposit_required', 0).order('order_date').limit(200),
      ])
    : [{ data: [] }, { data: [] }];
  const toSettle = (deadDeposits.data ?? []) as any[];
  const waiting = ((waitingDeposits.data ?? []) as any[]).filter((o) => depositDue(o) > 0);
  const followups = ordersView ? alerts.filter((x) => x.kind === 'followup') : [];
  const due = followups.filter((x) => x.is_due);
  const upcoming = followups.filter((x) => !x.is_due);
  const overdue = alerts.filter((x) => x.kind === 'overdue');

  const ids = overdue.map((x) => x.id);
  // Read in chunks: hundreds of ids would make the request address too long.
  const shipRows: any[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await supabase
      .from('shipments')
      .select('id,order_id,tracking_number,shipping_carriers(name),governorates(name)')
      .in('order_id', ids.slice(i, i + 100))
      .neq('shipment_type', 'return_to_sender');
    shipRows.push(...(data ?? []));
  }
  const shipBy = new Map<string, any>(shipRows.map((s) => [s.order_id, s]));

  const head = (x: Alert) => (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {ordersView ? (
          <Link href={`/orders/${x.id}`} className="font-bold">
            {x.order_number}
          </Link>
        ) : (
          <span className="font-bold">{x.order_number}</span>
        )}
        <span className="text-xs text-stone-500">طلب يوم {fmtDate(x.order_date)}</span>
        <span className="ms-auto text-sm font-semibold">{money(x.customer_total_amount)}</span>
      </div>
      <div>
        <div className="font-semibold">{x.customers?.full_name || 'بدون اسم'}</div>
        <Contact phone={x.customers?.primary_phone} secondary={x.customers?.secondary_phone} />
      </div>
      {(x.customer_service_notes || x.customer_note) && (
        <div className="text-xs text-stone-600">{[x.customer_service_notes, x.customer_note].filter(Boolean).join(' | ')}</div>
      )}
    </>
  );

  return (
    <>
      <PageHeader title="التنبيهات" subtitle="العملاء اللي جه ميعادهم، والشحنات اللي من غير نتيجة من 7 أيام أو أكتر" actions={<EnableNotifications />} />

      {ordersView && (
        <section className="mb-8">
          <h2 className="mb-2 font-bold text-brand">
            ⏰ مواعيد التأجيل <span className="badge bg-amber-100">{due.length}</span>
          </h2>
          {due.length === 0 && <p className="card text-sm text-stone-500">مفيش عملاء ميعادهم النهارده.</p>}
          <ul className="grid gap-3 xl:grid-cols-2">
            {due.map((x) => (
              <li key={x.id} className="card space-y-3 !border-amber-300">
                <div className="alert-warn text-xs">{x.follow_up_date ? `طلب التأجيل ليوم ${fmtDate(x.follow_up_date)}` : 'مؤجل من غير تاريخ — حدد معاه يوم'}</div>
                {head(x)}
                {ordersEdit && <QuickAnswer orderId={x.id} orderNumber={x.order_number} from="postponed" />}
              </li>
            ))}
          </ul>
          {upcoming.length > 0 && (
            <details className="card mt-3">
              <summary className="cursor-pointer text-sm font-semibold">مواعيد جاية ({upcoming.length})</summary>
              <ul className="mt-3 divide-y divide-stone-100 text-sm">
                {upcoming.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-3 py-2">
                    <b>{fmtDate(x.follow_up_date)}</b>
                    <Link href={`/orders/${x.id}`}>{x.order_number}</Link>
                    <span>{x.customers?.full_name}</span>
                    <span dir="ltr" className="text-stone-500">
                      {x.customers?.primary_phone}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      {toSettle.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 font-bold text-brand">
            💰 عربون محتاج رد أو خصم <span className="badge bg-red-100">{toSettle.length}</span>
          </h2>
          <ul className="card divide-y divide-stone-100 text-sm">
            {toSettle.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                <Link href={`/orders/${o.id}#deposit`} className="font-bold" dir="ltr">{o.order_number}</Link>
                <StatusBadge status={o.order_status} />
                <span>{o.customers?.full_name}</span>
                <span className="ms-auto font-semibold">{money(o.deposit_amount)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="mb-8">
          <h2 className="mb-2 font-bold text-brand">
            ⌛ مستني العربون <span className="badge bg-amber-100">{waiting.length}</span>
          </h2>
          <ul className="card divide-y divide-stone-100 text-sm">
            {waiting.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-3 py-2">
                <Link href={`/orders/${o.id}#deposit`} className="font-bold" dir="ltr">{o.order_number}</Link>
                <span>{o.customers?.full_name}</span>
                <span dir="ltr" className="text-stone-500">{o.customers?.primary_phone}</span>
                <span className="text-stone-500">من {fmtDate(o.order_date)}</span>
                <span className="ms-auto font-semibold">ناقص {money(depositDue(o))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-2 font-bold text-brand">
          🚚 شحنات عدّى عليها 7 أيام <span className="badge bg-red-100">{overdue.length}</span>
        </h2>
        {overdue.length === 0 && <p className="card text-sm text-stone-500">مفيش شحنات متأخرة.</p>}
        <ul className="grid gap-3 xl:grid-cols-2">
          {overdue.map((x) => {
            const s = shipBy.get(x.id);
            return (
              <li key={x.id} className="card space-y-3 !border-red-200">
                <div className="alert-error text-xs">
                  اتشحن يوم {fmtDate(x.shipped_at)} — بقاله {x.days_shipped} يوم من غير نتيجة
                </div>
                {head(x)}
                <div className="text-sm text-stone-600">
                  {s?.shipping_carriers?.name ?? 'شركة غير محددة'}
                  {s?.governorates?.name && ` — ${s.governorates.name}`}
                  {s?.tracking_number && (
                    <>
                      {' — رقم التتبع '}
                      <b dir="ltr">{s.tracking_number}</b>
                    </>
                  )}
                  {s && shipmentsView && (
                    <Link href={`/shipments/${s.id}`} className="ms-2">
                      فتح الشحنة
                    </Link>
                  )}
                </div>
                {(ordersEdit || shipmentsEdit) && (
                  <div className="flex flex-wrap gap-2">
                    <ConfirmButton
                      className="btn btn-sm !border-emerald-700 !bg-emerald-700 !text-white"
                      label="✓ تم التسليم"
                      confirmText={`تسجيل تسليم الطلب ${x.order_number}؟`}
                      action={setOrderStatus.bind(null, x.id, 'delivered', undefined)}
                    />
                    <ReturnButton
                      className="btn btn-sm btn-danger"
                      label="رفض الاستلام"
                      confirmText={`تسجيل أن العميل رفض استلام ${x.order_number}؟`}
                      ask={needsFlexAnswer(lateMoney.get(x.id) ?? { order_type: 'normal' }, 'return_to_sender')}
                      suggested={Number(lateMoney.get(x.id)?.shipping_customer_charge ?? 0)}
                      action={setOrderStatus.bind(null, x.id, 'return_to_sender', undefined)}
                    />
                    {/* «مرتجع» is recorded when the parcel is scanned on arrival. */}
                    <Link href="/scan?mode=return" className="btn btn-sm hover:no-underline">وصلت؟ امسحها كمرتجع</Link>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
