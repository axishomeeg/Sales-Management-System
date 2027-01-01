'use server';
import { redirect } from 'next/navigation';
import type { FormState } from '@/lib/form';
import { createClient } from '@/lib/supabase/server';

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get('email') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  if (!email || !password) return { error: 'أدخل البريد الإلكتروني وكلمة المرور' };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: 'بيانات الدخول غير صحيحة' };
  redirect('/');
}

export async function signOut() {
  await (await createClient()).auth.signOut();
  redirect('/login');
}

export async function changePassword(f: FormData) {
  const password = String(f.get('password') ?? '');
  if (password.length < 8) redirect('/profile?result=short');
  if (password !== String(f.get('confirm') ?? '')) redirect('/profile?result=mismatch');
  const { error } = await (await createClient()).auth.updateUser({ password });
  redirect(`/profile?result=${error ? 'error' : 'ok'}`);
}
