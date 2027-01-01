'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { friendlyError, type FormState } from '@/lib/form';
import { denied } from '@/lib/auth';
import { bool, str } from '@/lib/formdata';
import { ALL_PERMS } from '@/lib/permissions';

const explain = (e: { code?: string; message?: string }) =>
  e.message?.includes('user_not_found')
    ? 'لا يوجد مستخدم بهذا البريد. أنشئه أولًا من Supabase ← Authentication ← Users ← Add user'
    : e.message?.includes('last_admin')
      ? 'لا يمكن ذلك: يجب أن يبقى مدير واحد نشط على الأقل'
      : friendlyError(e);

export async function saveStaff(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const email = str(fd, 'email');
  if (!email) return { error: 'البريد الإلكتروني مطلوب' };
  const { error } = await (await createClient()).rpc('save_staff', {
    p_email: email,
    p_full_name: str(fd, 'full_name'),
    p_is_admin: bool(fd, 'is_admin'),
    p_active: bool(fd, 'active'),
    p_permissions: fd.getAll('perm').map(String).filter((p) => ALL_PERMS.includes(p)),
  });
  if (error) return { error: explain(error) };
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function removeStaff(userId: string): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const { error } = await (await createClient()).rpc('remove_staff', { p_user: userId });
  if (error) return { error: explain(error) };
  revalidatePath('/', 'layout');
  return { ok: true };
}
