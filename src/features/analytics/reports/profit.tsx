import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { MonthlyReport } from '@/features/dashboard/components/MonthlyReport';
import { TrendChart } from '@/features/dashboard/components/TrendChart';
import { getYear } from '@/features/dashboard/data';
import { money, money0, num } from '@/lib/format';
import { remainingToCollect } from '@/lib/pricing';
import { createClient } from '@/lib/supabase/server';
import { O, bonusValue, delivered, group, inPeriod, loadOrders, rate, sum, Kpis, Table, type Filter } from './shared';

export async function ProfitReport(f: Filter) {
  const db = await createClient();
  const year = Number(f.to.slice(0, 4));
  const [orders, fin, lossRows, spent, bonusEach, yearData] = await Promise.all([
    loadOrders(db, f, 'created_by,refunded_amount,shipping_offer_type,customer_total_amount,deposit_amount,shipping_customer_paid_amount,shipments(shipping_carriers(name))'),
    inPeriod(db, f, 'v_order_financials', 'order_id,order_status,order_type,products_revenue,products_cost,actual_shipping_cost,shipping_collected,extra_costs,additional_income', 'order_date', 'order_id'),
    // The same losses the dashboard subtracts: zero until an order has come back or been cancelled.
    inPeriod(db, f, 'v_order_losses', 'order_id,loss_amount', 'order_date', 'order_id'),
    inPeriod(db, f, 'expenses', 'amount,expense_categories(is_ads)', 'expense_date'),
    bonusValue(db),
    getYear(db, true, year),
  ]);
  const isSale = (r: any) => r.order_status === 'delivered' && r.order_type === 'normal';
  const done = fin.filter(isSale);
  const onTheWay = fin.filter((r) => r.order_status === 'shipped');
  const revenue = sum(done, 'products_revenue') + sum(done, 'shipping_collected');
  const bonus = bonusEach * orders.filter((o) => delivered(o) && o.order_type === 'normal' && o.created_by).length;
  const adjust = sum(done, 'additional_income') - sum(done, 'extra_costs') - sum(orders, 'refunded_amount');
  const costs = [
    { label: 'تكلفة المنتجات', value: sum(done, 'products_cost') },
    { label: 'الإعلانات', value: sum(spent.filter((e) => e.expense_categories?.is_ads), 'amount') },
    { label: 'شحن الطلبات المتسلّمة', value: sum(done, 'actual_shipping_cost') },
    { label: 'خسائر المرتجعات والإلغاءات والاستبدالات', value: sum(lossRows, 'loss_amount') },
    { label: 'مصاريف تشغيلية', value: sum(spent.filter((e) => !e.expense_categories?.is_ads), 'amount') },
    { label: 'بونص الفريق', value: bonus },
  ];
  const totalCosts = costs.reduce((s, c) => s + c.value, 0);
  const profit = revenue - totalCosts + adjust;
  const per100 = (n: number) => Math.round((n / revenue) * 100);
  const biggest = [...costs].sort((a, b) => b.value - a.value)[0];

  const byId = new Map(fin.map((r) => [r.order_id, r]));
  const carriers = group<O>(orders.filter((o) => o.shipments.length), (o) => o.shipments.find((s: any) => s.shipping_carriers)?.shipping_carriers.name ?? 'غير محدد');
  const series = (k: 'sales' | 'net_profit') => yearData.months.slice(0, yearData.elapsed).map((r) => Number(r.m?.[k] ?? 0));

  return (
    <>
      <Kpis items={[
        { icon: 'chart', label: 'دخل المتسلّم (مع الشحن)', value: money0(revenue) },
        { icon: 'wallet', label: 'كل المصاريف', value: money0(totalCosts) },
        { icon: 'tag', label: 'صافي الربح بعد كل البنود', value: money0(profit), negative: profit < 0 },
        { icon: 'orders', label: 'هامش الربح', value: rate(profit, revenue), negative: profit < 0 },
      ]} />
      <Insight points={[
        revenue > 0 && (profit >= 0
          ? `من كل 100 ج.م دخلت فضل لك ${per100(profit)} ج.م صافي.`
          : `الفترة دي خسرانة ${money0(-profit)}: المصاريف أكبر من دخل الطلبات المتسلّمة.`),
        revenue > 0 && biggest.value > 0 && `أكبر بند مصاريف: ${biggest.label} (${per100(biggest.value)} ج.م من كل 100).`,
        !revenue && totalCosts > 0 && `اتصرف ${money0(totalCosts)} ولسه مفيش طلبات متسلّمة في الفترة.`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChartCard title="الفلوس راحت فين؟" note="كل بند ونسبته من الدخل">
          <BarList rows={[...costs, ...(profit > 0 ? [{ label: 'الصافي', value: profit }] : [])].map((c) => ({ label: c.label, value: c.value, display: `${money0(c.value)}${revenue ? ` · ${per100(c.value)}%` : ''}` }))} />
          {onTheWay.length > 0 && <p className="mt-4 text-xs text-muted">شحن {num(onTheWay.length)} أوردر لسه في الطريق ({money(sum(onTheWay, 'actual_shipping_cost'))}) هيتحسب لما يتسلّموا أو يرجعوا.</p>}
          {adjust !== 0 && <p className="mt-4 text-xs text-muted">ومعاهم تسويات واستردادات (صافي): {money(adjust)}</p>}
        </ChartCard>
        <ChartCard title={`المبيعات وصافي الربح — ${year}`} note="الرسم الشهري ما بيخصمش البونص والمبالغ المستردة">
          {yearData.elapsed ? (
            <TrendChart unit="money" series={[{ label: 'المبيعات', values: series('sales') }, { label: 'صافي الربح', values: series('net_profit') }]} />
          ) : (
            <p className="py-16 text-center text-sm text-muted">لا توجد بيانات لهذه السنة بعد</p>
          )}
        </ChartCard>
      </div>
      <Table title="كشف حساب شركات الشحن (تقديري)" head={['الشركة', 'طلبات متسلّمة', 'المحصَّل من العملاء', 'تكلفة كل الشحنات', 'الصافي المستحق لك']} rows={carriers.map(([name, g]) => {
        const d = g.filter(delivered);
        const cash = d.reduce((s, o) => s + remainingToCollect(o), 0);
        const cost = g.reduce((s, o) => s + Number(byId.get(o.id)?.actual_shipping_cost ?? 0), 0);
        return [name, num(d.length), money(cash), money(cost), money(cash - cost)];
      })} />
      <MonthlyReport months={yearData.months} finance />
    </>
  );
}
