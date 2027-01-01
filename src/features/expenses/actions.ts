'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { denied } from '@/lib/auth';
import { AD_PLATFORMS } from '@/lib/constants';
import { friendlyError, type FormState } from '@/lib/form';
import { numOr0, numOrNull, str } from '@/lib/formdata';

export async function saveExpense(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('expenses.edit');
  if (no) return no;
  const description = str(fd, 'description');
  const date = str(fd, 'expense_date');
  const amount = numOr0(fd, 'amount');
  if (!description || !date) return { error: 'التاريخ والبيان مطلوبان' };
  if (!(amount >= 0)) return { error: 'المبلغ غير صحيح' };
  const supabase = await createClient();
  const categoryId = numOrNull(fd, 'category_id');
  // The platform belongs to advertising expenses only: it is dropped when the category changes.
  const { data: category } = categoryId ? await supabase.from('expense_categories').select('is_ads').eq('id', categoryId).maybeSingle() : { data: null };
  const platform = str(fd, 'ad_platform');
  const row = {
    ad_platform: category?.is_ads && platform && (AD_PLATFORMS as readonly string[]).includes(platform) ? platform : null,
    expense_date: date,
    category_id: categoryId,
    description,
    amount,
    payment_method: str(fd, 'payment_method'),
    notes: str(fd, 'notes'),
  };
  if (id) {
    const { error } = await supabase.from('expenses').update(row).eq('id', id);
    if (error) return { error: friendlyError(error) };
    revalidatePath('/expenses');
    redirect('/expenses');
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from('expenses').insert({ ...row, created_by: user?.id ?? null });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/expenses');
  return { ok: true };
}

export async function deleteExpense(id: string): Promise<FormState> {
  const no = await denied('expenses.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('expenses').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/expenses');
  return { ok: true };
}

export async function addExpenseCategory(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('expenses.edit');
  if (no) return no;
  const name = str(fd, 'name');
  if (!name) return { error: 'اكتب اسم التصنيف' };
  const { error } = await (await createClient()).from('expense_categories').insert({ name, is_ads: fd.get('is_ads') === 'on' });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/expenses');
  return { ok: true };
}
