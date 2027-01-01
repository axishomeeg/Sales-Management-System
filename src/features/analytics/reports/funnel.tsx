import { BarList, ChartCard, Funnel, Insight } from '@/features/analytics/components/charts';
import { num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { O, confirmed, delivered, loadOrders, lost, rate, received, returned, shipped, Kpis, type Filter } from './shared';

/** Average time between two stamps, in the unit that reads best. */
function gap(list: O[], a: string, b: string) {
  const h = list.filter((o) => o[a] && o[b]).map((o) => (Date.parse(o[b]) - Date.parse(o[a])) / 36e5).filter((x) => x >= 0);
  if (!h.length) return undefined;
  const m = h.reduce((s, x) => s + x, 0) / h.length;
  return m < 48 ? `${m.toFixed(0)} ساعة` : `${(m / 24).toFixed(1)} يوم`;
}

export async function FunnelReport(f: Filter) {
  const all = await loadOrders(await createClient(), f, 'created_at,confirmed_at,shipped_at,delivered_at');
  const orders = all.filter((o) => o.order_type === 'normal');
  const stages = [
    { label: 'كل الطلبات', list: orders },
    { label: 'اتأكدت', list: orders.filter(confirmed), time: gap(orders, 'created_at', 'confirmed_at') },
    { label: 'اتشحنت', list: orders.filter(shipped), time: gap(orders, 'confirmed_at', 'shipped_at') },
    { label: 'اتسلمت', list: orders.filter(delivered), time: gap(orders, 'shipped_at', 'delivered_at') },
  ];
  const has = (...s: string[]) => orders.filter((o) => s.includes(o.order_status)).length;
  // Every order is in exactly one of these.
  const where = [
    { label: 'اتسلمت', count: orders.filter(delivered).length },
    { label: 'في الطريق', count: has('shipped') },
    { label: 'مؤكدة ولسه ما اتشحنتش', count: has('confirmed', 'awaiting_payment', 'preparing') },
    { label: 'لسه مستنية تأكيد', count: has('new', 'postponed') },
    { label: 'اتلغت أو العميل رفض قبل الشحن', count: orders.filter(lost).length },
    { label: 'رجعت بعد الشحن', count: orders.filter(returned).length },
  ];
  const total = orders.length;
  const per100 = (n: number) => Math.round((n / total) * 100);
  const cancelled = orders.filter(lost).length;
  const back = orders.filter(returned).length;
  const waiting = has('new', 'postponed');

  return (
    <>
      <Kpis items={[
        { icon: 'orders', label: 'طلبات الفترة', value: num(total) },
        { icon: 'users', label: 'نسبة التأكيد', value: rate(stages[1].list.length, total) },
        { icon: 'truck', label: 'نسبة الاستلام من اللي خلص', value: received(orders).text },
        { icon: 'chart', label: 'من الطلب للتسليم', value: gap(orders, 'created_at', 'delivered_at') ?? '—' },
      ]} />
      <Insight points={[
        total > 0 && `من كل 100 طلب: ${per100(stages[1].list.length)} بيتأكدوا، ${per100(stages[2].list.length)} بيتشحنوا، ${per100(stages[3].list.length)} بيوصلوا للعميل لحد دلوقتي.`,
        cancelled + back > 0 && (cancelled >= back
          ? `أكبر خسارة قبل الشحن: ${num(cancelled)} طلب اتلغى أو اترفض. متابعة مكالمة التأكيد هي اللي هتفرق.`
          : `أكبر خسارة بعد الشحن: ${num(back)} طلب رجع. راجع تقرير المرتجعات والمحافظات.`),
        waiting > 0 && `${num(waiting)} طلب لسه مستني تأكيد أو مؤجل.`,
      ]} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-5">
        <ChartCard title="رحلة الطلب" note="كل مرحلة كنسبة من كل الطلبات" className="xl:col-span-3">
          <Funnel stages={stages.map((s) => ({ label: s.label, count: s.list.length, time: s.time }))} />
        </ChartCard>
        <ChartCard title="الطلبات دي فين دلوقتي؟" className="xl:col-span-2">
          <BarList rows={where.map((w) => ({ label: w.label, value: w.count, display: `${num(w.count)} · ${rate(w.count, total)}` }))} />
        </ChartCard>
      </div>
    </>
  );
}
