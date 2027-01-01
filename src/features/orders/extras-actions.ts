'use server';
import { revalidatePath } from 'next/cache';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim() || null;
async function done(res: PromiseLike<{ error: { message: string } | null }>, path: string) {
  const { error } = await res;
  if (error) throw new Error(error.message);
  revalidatePath(path);
}
export async function saveExtras(f: FormData) {
  if (!(await allowed('orders.edit'))) return;
  const db = await createClient();
  const id = text(f, 'id');
  await done(db.from('orders').update({ scheduled_at: text(f, 'scheduled_at'), ...(f.has('return_reason') ? { return_reason: text(f, 'return_reason') } : {}), refunded_amount: Number(f.get('refunded_amount')) || 0 }).eq('id', id), `/orders/${id}`);
}
