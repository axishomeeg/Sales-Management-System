import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { money0, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { ITEMS, group, loadOrders, rate, received, sales, Table, type Filter, type O } from './shared';

const MIN_DONE = 5;

export async function GovernoratesReport(f: Filter) {
  const all = await loadOrders(await createClient(), f, `shipped_at,customers(governorates(name)),${ITEMS},shipments(carrier_id)`);
  const orders = all.filter((o) => o.order_type === 'normal' && (!f.carrier || o.shipments.some((s: any) => s.carrier_id === f.carrier)));
  const rows = group<O>(orders, (o) => o.customers?.governorates?.name ?? 'غير محدد').map(([name, g]) => ({ name, list: g, r: received(g), sales: sales(g) }));
  const ranked = rows.filter((r) => r.r.done >= MIN_DONE).sort((a, b) => (b.r.share ?? 0) - (a.r.share ?? 0));
  const known = rows.filter((r) => r.name !== 'غير محدد');

  return (
    <>
      <Insight points={[
        known[0] && `أكتر محافظة بتطلب: ${known[0].name} (${rate(known[0].list.length, orders.length)} من الطلبات).`,
        ranked.length > 1 && `أحسن استلام: ${ranked[0].name} (${ranked[0].r.text}). أضعف استلام: ${ranked.at(-1)!.name} (${ranked.at(-1)!.r.text})، وممكن تطلب فيها عربون قبل الشحن.`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChartCard title="الطلبات حسب المحافظة" note="أعلى 12">
          <BarList rows={rows.slice(0, 12).map((r) => ({ label: r.name, value: r.list.length, display: `${num(r.list.length)} · ${money0(r.sales)}` }))} />
        </ChartCard>
        <ChartCard title="نسبة الاستلام" note={`المحافظات اللي خلص فيها ${MIN_DONE} شحنات أو أكتر، من الأحسن للأضعف`}>
          <BarList rows={ranked.map((r) => ({ label: r.name, value: r.r.share ?? 0, display: r.r.text }))} />
        </ChartCard>
      </div>
      <Table head={['المحافظة', 'الطلبات', 'مبيعات المتسلّم', 'نسبة الاستلام']} rows={rows.map((r) => [r.name, num(r.list.length), money0(r.sales), r.r.text])} />
    </>
  );
}
