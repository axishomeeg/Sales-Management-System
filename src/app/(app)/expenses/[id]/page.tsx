import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { notFound } from 'next/navigation';
import { ExpenseForm } from '@/features/expenses/components/ExpenseForm';
import { PageHeader } from '@/components/ui';
import { getExpenseCategories } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import type { Expense } from '@/lib/types';
import { saveExpense } from '@/features/expenses/actions';

export const dynamic = 'force-dynamic';

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('expenses.edit'))) return <NoAccess />;
  const { id } = await params;
  const { data } = await (await createClient()).from('expenses').select('*').eq('id', id).maybeSingle();
  if (!data) notFound();
  const categories = await getExpenseCategories();
  return (
    <>
      <PageHeader title="تعديل مصروف" />
      <ExpenseForm expense={data as Expense} categories={categories} action={saveExpense.bind(null, id)} />
    </>
  );
}
