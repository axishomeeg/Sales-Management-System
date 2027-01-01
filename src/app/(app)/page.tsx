import Link from 'next/link';
import { Suspense } from 'react';
import { PageHeader } from '@/components/ui';
import { Delta } from '@/features/dashboard/components/Delta';
import { KpiCard } from '@/features/dashboard/components/KpiCard';
import { InventoryPanel } from '@/features/dashboard/components/InventoryPanel';
import { StatStrip, type Stat } from '@/features/dashboard/components/StatStrip';
import { TrendChart } from '@/features/dashboard/components/TrendChart';
import { getCustomers, getQueue, getYear, getYears, type MonthKey } from '@/features/dashboard/data';
import { countAlerts } from '@/features/alerts/data';
import { allowed } from '@/lib/auth';
import { money0, num, pct, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const sp = await searchParams;
  const db = await createClient();
  const [finance, orders, products, shipments, customersOk] = await Promise.all([allowed('finance'), allowed('orders.view'), allowed('products.view'), allowed('shipments.view'), allowed('customers.view')]);
  const year = Number(sp.year) || Number(today().slice(0, 4));

  const [years, data, queue, alerts, customers, low] = await Promise.all([
    getYears(db),
    getYear(db, finance, year),
    getQueue(db),
    countAlerts(),
    customersOk ? getCustomers(db) : null,
    products ? db.from('v_inventory_balances').select('product_id', { count: 'exact', head: true }).eq('low_stock', true) : null,
  ]);
  const { sum, compare, months, elapsed } = data;
  const delivered = sum('delivered_count');
  const returned = sum('returned_count');
  const receiveRate = pct(delivered + returned > 0 ? (delivered / (delivered + returned)) * 100 : null);

  const change = (k: MonthKey, format: (n: number) => string, upIsGood = true) =>
    compare && <Delta cur={Number(compare.cur?.[k] ?? 0)} prev={Number(compare.prev?.[k] ?? 0)} format={format} upIsGood={upIsGood} />;
  const series = (k: MonthKey) => months.slice(0, elapsed).map((r) => Number(r.m?.[k] ?? 0));

  // One sentence under the chart, so it says something without reading the axis.
  const key: MonthKey = finance ? 'sales' : 'orders_count';
  const top = months.slice(0, elapsed).filter((r) => Number(r.m?.[key] ?? 0) > 0).sort((a, b) => Number(b.m?.[key]) - Number(a.m?.[key]))[0];
  const best = top && `أقوى شهر: ${top.name} (${finance ? `مبيعات ${money0(top.m?.sales)} وصافي ${money0(top.m?.net_profit)}` : `${num(top.m?.orders_count)} طلب`}).`;

  const waiting: Stat[] = [
    ...(orders || shipments ? [{ label: 'تنبيهات متابعة', value: num(alerts), href: '/alerts', tone: alerts ? ('bad' as const) : undefined }] : []),
    ...(orders
      ? [
          { label: 'طلبات جديدة تحتاج تأكيد', value: num(queue.fresh), href: '/orders?month=&status=new', tone: 'warn' as const },
          { label: 'في انتظار الدفع', value: num(queue.awaiting), href: '/orders?month=&status=awaiting_payment', tone: 'warn' as const },
          { label: 'مؤكدة (للتجهيز)', value: num(queue.confirmed), href: '/orders?month=&status=confirmed' },
          ...(queue.inbox ? [{ label: 'طلبات متاجر لسه ما اتضافتش', value: num(queue.inbox), href: '/orders/inbox', tone: 'warn' as const }] : []),
        ]
      : []),
    ...(shipments ? [{ label: 'في الطريق', value: num(queue.shipped), href: '/shipments?status=in_transit' }] : []),
    ...(low ? [{ label: 'منتجات منخفضة الرصيد', value: num(low.count ?? 0), href: '/products?filter=low', tone: low.count ? ('bad' as const) : ('good' as const) }] : []),
  ];

  const summary: Stat[] = [
    ...(orders
      ? [
          { label: 'مسلّمة', value: num(delivered), tone: 'good' as const },
          { label: 'ملغاة / مرفوضة قبل الشحن', value: num(sum('cancelled_count')), tone: 'warn' as const },
          { label: 'مرتجعة', value: num(returned), tone: 'bad' as const },
          { label: 'نسبة الاستلام', value: receiveRate },
        ]
      : []),
    ...(finance
      ? [
          { label: 'ربح الطلبات', value: money0(sum('order_profit')), tone: 'good' as const },
          { label: 'خسائر المرتجعات والإلغاء والاستبدال', value: money0(sum('losses')), tone: 'bad' as const },
          { label: 'المصروفات التشغيلية', value: money0(sum('expenses')), tone: 'bad' as const },
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="[&>div]:mb-0">
        <PageHeader
          title="لوحة التحكم"
          subtitle={`ملخص سنة ${year}${compare && (orders || finance) ? ` — نسب التغير: ${compare.label}` : ''}`}
          actions={
            <form className="flex items-center gap-2">
              <select name="year" defaultValue={year} className="input !w-28" aria-label="السنة">
                {years.map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </select>
              <button className="btn">عرض</button>
            </form>
          }
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {finance && (
          <>
            <KpiCard icon="wallet" label="صافي الربح" value={money0(sum('net_profit'))} negative={sum('net_profit') < 0} footer={change('net_profit', money0)} />
            <KpiCard icon="chart" label="مبيعات المنتجات المسلّمة" value={money0(sum('sales'))} footer={change('sales', money0)} />
          </>
        )}
        {orders && <KpiCard icon="box" label="إجمالي الطلبات" value={num(sum('orders_count'))} footer={change('orders_count', num)} />}
        {!finance && orders && <KpiCard icon="truck" label="الطلبات المسلّمة" value={num(delivered)} footer={change('delivered_count', num)} />}
        {customers && (
          <KpiCard icon="users" label="إجمالي العملاء" value={num(customers.total)} href="/customers" footer={<span className="text-xs font-bold text-good">+{num(customers.newThisMonth)} هذا الشهر</span>} />
        )}
      </div>

      <StatStrip title="محتاج متابعة الآن" items={waiting} />

      <div className={`grid items-stretch gap-4 ${products && (finance || orders) ? 'xl:grid-cols-3' : ''}`}>
        {(finance || orders) && (
          <section className={`card ${products ? 'xl:col-span-2' : ''}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="card-title">{finance ? 'المبيعات وصافي الربح' : 'الطلبات والتسليم'}</h2>
              {orders && <Link href={`/analytics/${finance ? 'profit' : 'funnel'}?from=${year}-01-01&to=${year}-12-31`} className="text-xs font-semibold">التقرير الكامل</Link>}
            </div>
            {elapsed === 0 ? (
              <p className="py-16 text-center text-sm text-muted">لا توجد بيانات لهذه السنة بعد</p>
            ) : finance ? (
              <TrendChart unit="money" series={[{ label: 'المبيعات', values: series('sales') }, { label: 'صافي الربح', values: series('net_profit') }]} />
            ) : (
              <TrendChart unit="count" series={[{ label: 'الطلبات', values: series('orders_count') }, { label: 'المسلّمة', values: series('delivered_count') }]} />
            )}
            {best && <p className="mt-3 text-sm text-muted">{best}</p>}
          </section>
        )}
        {products && <Suspense fallback={<div className="skeleton h-72" />}><InventoryPanel /></Suspense>}
      </div>

      <StatStrip title={`تفاصيل سنة ${year}`} items={summary} />
      {finance && <p className="-mt-2 px-1 text-xs text-muted">صافي الربح = ربح الطلبات المسلّمة − الخسائر (مرتجعات/إلغاءات/استبدال) − المصروفات (ومنها الإعلانات)</p>}
    </div>
  );
}
