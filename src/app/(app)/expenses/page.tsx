import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { ExpenseForm } from '@/features/expenses/components/ExpenseForm';
import { EmptyRow, PageHeader, StatCard } from '@/components/ui';
import { currentMonth, fmtDate, money, monthRange } from '@/lib/format';
import { getExpenseCategories } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import { addExpenseCategory, deleteExpense, saveExpense } from '@/features/expenses/actions';

export const dynamic = 'force-dynamic';

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ month?: string; category?: string; ads?: string }> }) {
  if (!(await allowed('expenses.view'))) return <NoAccess />;
  const sp = await searchParams;
  const canEdit = await allowed('expenses.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? '') ? sp.month! : currentMonth();
  const [from, to] = monthRange(month);
  const categories = await getExpenseCategories();
  const adsCategory = sp.ads ? categories.find((c) => c.is_ads && c.active)?.id : undefined;
  let query = (await createClient())
    .from('expenses')
    .select('id,expense_date,description,amount,payment_method,notes,category_id,ad_platform,expense_categories(name)')
    .gte('expense_date', from)
    .lt('expense_date', to)
    .order('expense_date', { ascending: false });
  if (sp.category) query = query.eq('category_id', Number(sp.category));
  const { data } = await query;
  const rows = (data ?? []) as any[];
  const total = rows.reduce((a, r) => a + Number(r.amount), 0);
  const byCat = new Map<string, number>();
  rows.forEach((r) => byCat.set(r.expense_categories?.name ?? 'بدون تصنيف', (byCat.get(r.expense_categories?.name ?? 'بدون تصنيف') ?? 0) + Number(r.amount)));

  return (
    <>
      <PageHeader title="المصروفات والإعلانات" subtitle="تُخصم مرة واحدة من الربح، وفلوس الإعلانات بتظهر في تقرير الإعلانات لوحدها. المشتريات وتكلفة المنتجات وتكلفة الشحن لا تُسجَّل هنا." />
      {canEdit && <ExpenseForm key={adsCategory ?? 'any'} categories={categories} preselect={adsCategory} action={saveExpense.bind(null, null)} />}

      <form className="card my-4 grid gap-3 sm:grid-cols-4">
        <input type="month" name="month" defaultValue={month} className="input" />
        <select name="category" defaultValue={sp.category ?? ''} className="input">
          <option value="">كل التصنيفات</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button className="btn btn-primary sm:w-32">عرض</button>
      </form>

      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <StatCard label="إجمالي مصروفات الشهر" value={money(total)} tone="bad" />
        {[...byCat.entries()].slice(0, 3).map(([k, v]) => (
          <StatCard key={k} label={k} value={money(v)} />
        ))}
      </div>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>التصنيف</th>
              <th>البيان</th>
              <th>المبلغ</th>
              <th>طريقة الدفع</th>
              <th>ملاحظات</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <EmptyRow cols={7} text="لا توجد مصروفات في هذه الفترة" />}
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{fmtDate(r.expense_date)}</td>
                <td>{r.expense_categories?.name ?? '—'}{r.ad_platform && <span className="block text-xs text-muted">{r.ad_platform}</span>}</td>
                <td>{r.description}</td>
                <td className="font-semibold">{money(r.amount)}</td>
                <td>{r.payment_method}</td>
                <td>{r.notes}</td>
                <td className="flex gap-2">
                  {canEdit && (
                    <Link href={`/expenses/${r.id}`} className="btn btn-sm hover:no-underline">
                      تعديل
                    </Link>
                  )}
                  {canDelete && <ConfirmButton action={deleteExpense.bind(null, r.id)} label="حذف" confirmText="حذف المصروف؟" />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit && (
        <>
      <h2 className="mb-2 mt-8 font-bold text-brand">إضافة تصنيف مصروفات</h2>
      <div className="card max-w-md">
        <ActionForm action={addExpenseCategory} submitLabel="إضافة التصنيف" resetOnSuccess>
          <input name="name" placeholder="اسم التصنيف" className="input" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="is_ads" />تصنيف إعلانات (يظهر في تقرير الإعلانات)</label>
        </ActionForm>
      </div>
        </>
      )}
    </>
  );
}
