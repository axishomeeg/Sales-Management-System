import Link from 'next/link';
import { BarList, ChartCard, Columns, Insight } from '@/features/analytics/components/charts';
import { allowed } from '@/lib/auth';
import { MONTH_NAMES, fmtDate, money, money0, num } from '@/lib/format';
import { fetchAll } from '@/lib/fetch-all';
import { createClient } from '@/lib/supabase/server';
import { ITEMS, delivered, group, loadOrders, rate, sales, sum, Kpis, Table, type Filter } from './shared';

/** Days for a short period, months for a long one. */
function buckets(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  const days = Math.floor((end - start) / 864e5) + 1;
  if (days > 0 && days <= 45) {
    return Array.from({ length: days }, (_, i) => {
      const d = new Date(start + i * 864e5).toISOString().slice(0, 10);
      return { key: d, label: `${Number(d.slice(8))}/${Number(d.slice(5, 7))}` };
    });
  }
  const list: { key: string; label: string }[] = [];
  for (let [y, m] = from.split('-').map(Number); list.length < 36 && `${y}-${String(m).padStart(2, '0')}` <= to.slice(0, 7); m === 12 ? ((m = 1), y++) : m++) {
    list.push({ key: `${y}-${String(m).padStart(2, '0')}`, label: MONTH_NAMES[m - 1] });
  }
  return list;
}

export async function AdsReport(f: Filter) {
  const db = await createClient();
  const [ads, orders, canEdit] = await Promise.all([
    // The ad money is whatever was entered in Expenses under an advertising category.
    fetchAll<any>((a, b) =>
      db.from('expenses').select('id,expense_date,amount,description,ad_platform,expense_categories!inner(is_ads)')
        .eq('expense_categories.is_ads', true).gte('expense_date', f.from).lte('expense_date', f.to)
        .order('expense_date', { ascending: false }).order('id').range(a, b)),
    loadOrders(db, f, `order_date,source,${ITEMS}`),
    allowed('expenses.edit'),
  ]);
  const normal = orders.filter((o) => o.order_type === 'normal');
  const spend = sum(ads, 'amount');
  const done = normal.filter(delivered).length;
  const revenue = sales(orders);
  const onTheWay = normal.filter((o) => ['new', 'confirmed', 'awaiting_payment', 'preparing', 'shipped', 'postponed'].includes(o.order_status)).length;
  const time = buckets(f.from, f.to);
  const platforms = group<any>(ads, (a) => a.ad_platform || 'غير محدد')
    .map(([label, g]) => ({ label, value: sum(g, 'amount') }))
    .sort((a, b) => b.value - a.value);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">فلوس الإعلانات بتتسجل مرة واحدة من المصروفات (تصنيف الإعلانات) وبتظهر هنا لوحدها.</p>
        {canEdit && <Link href="/expenses?ads=1" className="btn btn-primary hover:no-underline">+ تسجيل فلوس إعلانات</Link>}
      </div>
      <Kpis items={[
        { icon: 'wallet', label: 'المصروف على الإعلانات', value: money0(spend) },
        { icon: 'orders', label: 'تكلفة كل طلب (CPA)', value: spend && normal.length ? money(spend / normal.length) : '—' },
        { icon: 'truck', label: 'تكلفة كل طلب متسلّم', value: spend && done ? money(spend / done) : '—' },
        { icon: 'chart', label: 'العائد ROAS', value: spend ? (revenue / spend).toFixed(2) : '—' },
      ]} />
      <Insight points={[
        !spend && 'مفيش فلوس إعلانات مسجلة في الفترة دي.',
        spend > 0 && done > 0 && `كل 1 ج.م إعلانات رجّع ${(revenue / spend).toFixed(2)} ج.م مبيعات متسلّمة (قبل تكلفة المنتج والشحن).`,
        spend > 0 && done > 0 && `كل طلب وصل للعميل كلّفك ${money0(spend / done)} إعلانات في المتوسط.`,
        spend > 0 && onTheWay > 0 && `لسه في ${num(onTheWay)} طلب ما خلصش، فالعائد ممكن يزيد لما يتسلموا.`,
      ]} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ChartCard title="المصروف على الإعلانات">
          <Columns format={money0} items={time.map((t) => ({ label: t.label, value: sum(ads.filter((a) => a.expense_date.startsWith(t.key)), 'amount') }))} />
        </ChartCard>
        <ChartCard title="الطلبات في نفس الفترة">
          <Columns items={time.map((t) => ({ label: t.label, value: normal.filter((o) => o.order_date.startsWith(t.key)).length }))} />
        </ChartCard>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
        <ChartCard title="حسب المنصة">
          <BarList rows={platforms.map((p) => ({ ...p, display: `${money0(p.value)} · ${rate(p.value, spend)}` }))} />
        </ChartCard>
        <div className="xl:col-span-2">
          <Table head={['التاريخ', 'المنصة', 'البيان', 'المبلغ', '']} rows={ads.map((a) => [
            fmtDate(a.expense_date), a.ad_platform ?? '—', a.description, money(a.amount),
            canEdit && <Link key={a.id} href={`/expenses/${a.id}`} className="btn btn-sm hover:no-underline">تعديل</Link>,
          ])} />
        </div>
      </div>
    </>
  );
}
