'use server';
import { revalidatePath } from 'next/cache';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export async function saveBonus(f: FormData) {
  if (!(await allowed('team'))) return;
  const { error } = await (await createClient()).from('analytics_settings').update({ bonus_per_order: Math.max(0, Number(f.get('bonus')) || 0) }).eq('id', true);
  if (error) throw new Error(error.message);
  revalidatePath('/analytics/team');
}
