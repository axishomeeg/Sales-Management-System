import Link from 'next/link';
import { fmtDate, money, num, pct } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { Kpis, Table, group, inPeriod, sum, type Filter } from './shared';

export async function ExpensesReport(f: Filter) {
  const db = await createClient();
  const rows = await inPeriod(db, f, 'expenses', 'id,expense_date,description,amount,payment_method,expense_categories(name,is_ads)', 'expense_date');
  const total = sum(rows, 'amount');
  const ads = sum(rows.filter((r) => r.expense_categories?.is_ads), 'amount');
  const name = (r: any) => r.expense_categories?.name ?? 'بدون تصنيف';

  return (
    <>
      <Kpis
        items={[
          { icon: 'wallet', label: 'إجمالي المصروفات', value: money(total) },
          { icon: 'chart', label: 'منها إعلانات', value: money(ads) },
          { icon: 'report', label: 'مصروفات التشغيل', value: money(total - ads) },
          { icon: 'invoice', label: 'عدد الحركات', value: num(rows.length) },
        ]}
      />
      <p className="text-sm text-muted">مشتريات البضاعة مش هنا: ليها <Link href="/analytics/purchases">تقرير المشتريات</Link>.</p>
      <Table
        title="حسب التصنيف"
        head={['التصنيف', 'الحركات', 'الإجمالي', 'النسبة']}
        rows={group(rows, name)
          .map(([k, list]) => ({ k, count: list.length, value: sum(list, 'amount') }))
          .sort((a, b) => b.value - a.value)
          .map((c) => [c.k, num(c.count), money(c.value), total ? pct((c.value / total) * 100) : '—'])}
      />
      <Table
        title="الحركات"
        head={['التاريخ', 'التصنيف', 'البيان', 'المبلغ', 'طريقة الدفع']}
        rows={[...rows].sort((a, b) => b.expense_date.localeCompare(a.expense_date)).map((r) => [fmtDate(r.expense_date), name(r), r.description, money(r.amount), r.payment_method ?? '—'])}
      />
    </>
  );
}
