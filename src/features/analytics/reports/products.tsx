import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { money0, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { O, PRODUCT_ITEMS, confirmed, delivered, group, loadOrders, lost, productName, rate, received, returned, value, Kpis, Table, type Filter } from './shared';

/** Fewer orders than this and a percentage says nothing. */
const MIN_ORDERS = 5;

export async function ProductsReport(f: Filter) {
  const all = await loadOrders(await createClient(), f, `confirmed_at,shipped_at,${PRODUCT_ITEMS}`);
  const lines = all.filter((o) => o.order_type === 'normal').flatMap((o) => o.order_items.map((i: any) => ({ o, i })));
  const products = group(lines, (x: any) => x.i.products?.id ?? '').map(([, g]: [string, any[]]) => {
    const orders = [...new Set<O>(g.map((x) => x.o))];
    const done = g.filter((x) => delivered(x.o));
    const failed = orders.filter((o) => lost(o) || returned(o)).length;
    return {
      name: productName(g[0].i.products),
      orders,
      failed,
      failShare: orders.length ? failed / orders.length : 0,
      units: done.reduce((s, x) => s + Number(x.i.quantity), 0),
      sales: done.reduce((s, x) => s + value(x.i), 0),
    };
  });
  const bySales = [...products].sort((a, b) => b.sales - a.sales);
  const totalSales = products.reduce((s, p) => s + p.sales, 0);
  const risky = products.filter((p) => p.orders.length >= MIN_ORDERS && p.failed > 0).sort((a, b) => b.failShare - a.failShare).slice(0, 8);
  const best = bySales[0];

  return (
    <>
      <Kpis items={[
        { icon: 'box', label: 'منتجات اتطلبت', value: num(products.length) },
        { icon: 'orders', label: 'قطع اتسلمت', value: num(products.reduce((s, p) => s + p.units, 0)) },
        { icon: 'chart', label: 'مبيعات المتسلّم', value: money0(totalSales) },
        { icon: 'tag', label: 'متوسط سعر القطعة', value: money0(totalSales / (products.reduce((s, p) => s + p.units, 0) || 1)) },
      ]} />
      <Insight points={[
        best && best.sales > 0 && `الأكتر مبيعًا: ${best.name}، وهو لوحده ${rate(best.sales, totalSales)} من المبيعات.`,
        bySales.length > 3 && totalSales > 0 && `أعلى 3 منتجات بيعملوا ${rate(bySales.slice(0, 3).reduce((s, p) => s + p.sales, 0), totalSales)} من المبيعات.`,
        risky[0] && `أكتر منتج بيتلغي أو يرجع: ${risky[0].name} (${rate(risky[0].failed, risky[0].orders.length)} من طلباته).`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChartCard title="الأعلى مبيعًا" note="قيمة اللي اتسلم للعملاء">
          <BarList rows={bySales.slice(0, 8).map((p) => ({ label: p.name, value: p.sales, display: `${money0(p.sales)} · ${num(p.units)} قطعة` }))} />
        </ChartCard>
        <ChartCard title="الأعلى في الإلغاء والرجوع" note={`من المنتجات اللي ليها ${MIN_ORDERS} طلبات أو أكتر`}>
          <BarList rows={risky.map((p) => ({ label: p.name, value: p.failShare, display: `${rate(p.failed, p.orders.length)} · ${num(p.failed)} من ${num(p.orders.length)}` }))} />
        </ChartCard>
      </div>
      <Table title="كل المنتجات" head={['المنتج', 'الطلبات', 'التأكيد', 'الاستلام', 'إلغاء أو رجوع', 'مبيعات المتسلّم']} rows={bySales.map((p) => [
        p.name, num(p.orders.length), rate(p.orders.filter(confirmed).length, p.orders.length), received(p.orders).text, rate(p.failed, p.orders.length), money0(p.sales),
      ])} />
    </>
  );
}
