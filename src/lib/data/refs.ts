import { createClient } from '@/lib/supabase/server';
import type { Carrier, ExpenseCategory, Governorate } from '@/lib/types';

/** Small reference lists used by most forms. */
export async function getGovernorates(): Promise<Governorate[]> {
  const { data } = await (await createClient()).from('governorates').select('id,name').order('id');
  return (data ?? []) as Governorate[];
}

export async function getCarriers(onlyActive = false): Promise<Carrier[]> {
  let q = (await createClient()).from('shipping_carriers').select('id,name,active,notes,return_standalone').order('name');
  if (onlyActive) q = q.eq('active', true);
  const { data } = await q;
  return (data ?? []) as Carrier[];
}

export async function getExpenseCategories(): Promise<ExpenseCategory[]> {
  const { data } = await (await createClient()).from('expense_categories').select('id,name,active,is_ads').order('name');
  return (data ?? []) as ExpenseCategory[];
}
