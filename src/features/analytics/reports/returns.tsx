import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { money0, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { PRODUCT_ITEMS, group, inPeriod, loadOrders, productName, rate, returned, shipped, sum, value, Kpis, type Filter, type O } from './shared';

export async function ReturnsReport(f: Filter) {
  const db = await createClient();
  const [orders, movements] = await Promise.all([
    loadOrders(db, f, `shipped_at,return_reason,refunded_amount,${PRODUCT_ITEMS}`),
    inPeriod(db, f, 'inventory_transactions', 'quantity_change,movement_type,products(product_name,variant_name)', 'transaction_date'),
  ]);
  const back = orders.filter(returned);
  const out = orders.filter(shipped).length;
  const items = back.flatMap((o) => o.order_items);
  const reasons = group<O>(back, (o) => o.return_reason || 'السبب مش مسجل').map(([label, g]) => ({ label, value: g.length, display: `${num(g.length)} · ${rate(g.length, back.length)}` }));
  const products = group<any>(items, (i) => productName(i.products))
    .map(([label, g]) => ({ label, value: sum(g, 'quantity') }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
  const damaged = group<any>(movements.filter((t) => ['damaged', 'defective_return'].includes(t.movement_type)), (t) => productName(t.products))
    .map(([label, g]) => ({ label, value: Math.abs(sum(g, 'quantity_change')) }))
    .sort((a, b) => b.value - a.value);
  const noReason = back.filter((o) => !o.return_reason).length;

  return (
    <>
      <Kpis items={[
        { icon: 'truck', label: 'نسبة المرتجعات من المشحون', value: rate(back.length, out) },
        { icon: 'orders', label: 'عدد المرتجعات', value: num(back.length) },
        { icon: 'box', label: 'قيمة المنتجات اللي رجعت', value: money0(items.reduce((s, i) => s + value(i), 0)) },
        { icon: 'wallet', label: 'المسترد للعملاء', value: money0(sum(orders, 'refunded_amount')) },
      ]} />
      <Insight points={[
        out > 0 && back.length > 0 && `من كل 100 شحنة بترجع ${Math.round((back.length / out) * 100)} تقريبًا.`,
        products[0] && `أكتر منتج راجع: ${products[0].label} (${num(products[0].value)} قطعة).`,
        noReason > 0 && `${num(noReason)} مرتجع من غير سبب مسجل. اكتب السبب من صفحة الطلب عشان تعرف تعالج المشكلة.`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <ChartCard title="ليه بترجع؟">
          <BarList rows={reasons} />
        </ChartCard>
        <ChartCard title="أكتر منتجات راجعة">
          <BarList rows={products.map((p) => ({ ...p, display: `${num(p.value)} قطعة` }))} />
        </ChartCard>
        <ChartCard title="التوالف من المخزون">
          <BarList rows={damaged.map((p) => ({ ...p, display: `${num(p.value)} قطعة` }))} />
        </ChartCard>
      </div>
    </>
  );
}
