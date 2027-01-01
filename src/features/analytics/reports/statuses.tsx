import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { ORDER_SOURCES, ORDER_STATUSES, ORDER_TYPES, SHIPMENT_TYPES, labelOf } from '@/lib/constants';
import { money0, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { ITEMS, confirmed, group, loadOrders, rate, received, sales, Table, type Filter } from './shared';

export async function StatusesReport(f: Filter) {
  const orders = await loadOrders(await createClient(), f, `source,confirmed_at,shipped_at,${ITEMS},shipments(shipment_type)`);
  const normal = orders.filter((o) => o.order_type === 'normal');
  const bars = (list: any[], key: (x: any) => string) =>
    group(list, key).map(([label, g]) => ({ label, value: g.length, display: `${num(g.length)} · ${rate(g.length, list.length)}` }));
  const statuses = ORDER_STATUSES.map((s) => {
    const n = orders.filter((o) => o.order_status === s.value).length;
    return { label: s.label, value: n, display: `${num(n)} · ${rate(n, orders.length)}` };
  }).filter((r) => r.value);
  const sources = [...ORDER_SOURCES, { value: null, label: 'غير محدد' }]
    .map((s) => ({ label: s.label as string, list: normal.filter((o) => (o.source ?? null) === s.value) }))
    .filter((s) => s.list.length)
    .sort((a, b) => b.list.length - a.list.length);
  const known = sources.filter((s) => s.label !== 'غير محدد');
  const unknown = normal.filter((o) => !o.source).length;
  const bestReceive = known.map((s) => ({ ...s, r: received(s.list) })).filter((s) => s.r.done >= 5).sort((a, b) => (b.r.share ?? 0) - (a.r.share ?? 0));

  return (
    <>
      <Insight points={[
        known[0] && `أكتر طلبات جاية من ${known[0].label}: ${rate(known[0].list.length, normal.length)}.`,
        bestReceive.length > 1 && `أحسن نسبة استلام: ${bestReceive[0].label} (${bestReceive[0].r.text})، وأقلها ${bestReceive.at(-1)!.label} (${bestReceive.at(-1)!.r.text}).`,
        unknown > 0 && `${num(unknown)} طلب من غير مصدر. الخانة بقت مطلوبة في الطلبات الجديدة، وتقدر تحدد القديمة من صفحة الطلبات بالتحديد المتعدد.`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChartCard title="الطلبات حسب الحالة">
          <BarList rows={statuses} />
        </ChartCard>
        <div className="space-y-4">
          <ChartCard title="الطلبات حسب المصدر">
            <BarList rows={sources.map((s) => ({ label: s.label, value: s.list.length, display: `${num(s.list.length)} · ${rate(s.list.length, normal.length)}` }))} />
          </ChartCard>
          <ChartCard title="حسب نوع الطلب">
            <BarList rows={bars(orders, (o) => labelOf(ORDER_TYPES, o.order_type))} />
          </ChartCard>
          <ChartCard title="حسب نوع الشحنة">
            <BarList rows={bars(orders.flatMap((o) => o.shipments), (s) => labelOf(SHIPMENT_TYPES, s.shipment_type))} />
          </ChartCard>
        </div>
      </div>
      <Table title="مقارنة المصادر" head={['المصدر', 'الطلبات', 'التأكيد', 'الاستلام', 'مبيعات المتسلّم']} rows={sources.map((s) => [
        s.label, num(s.list.length), rate(s.list.filter(confirmed).length, s.list.length), received(s.list).text, money0(sales(s.list)),
      ])} />
    </>
  );
}
