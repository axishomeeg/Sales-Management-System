import { cache } from 'react';
import { createClient } from '@/lib/supabase/server';
import { can, type Access, type Perm } from '@/lib/permissions';

/** The signed-in staff member, read once per request. access = null → not an active member. */
export const getSession = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { user: null, access: null, setupError: false };
  const { data, error } = await supabase.from('staff_members').select('full_name,is_admin,permissions,active').eq('user_id', user.id).maybeSingle();
  const access: Access | null = data?.active ? { full_name: data.full_name, is_admin: data.is_admin, permissions: data.permissions ?? [] } : null;
  return { user, access, setupError: Boolean(error) };
});

export async function allowed(perm: Perm): Promise<boolean> {
  return can((await getSession()).access, perm);
}

/**
 * For server actions. The database enforces permissions anyway, but a blocked update there changes
 * zero rows silently; this turns it into a clear message.
 */
export async function denied(...perms: Perm[]): Promise<{ error: string } | null> {
  for (const p of perms) if (!(await allowed(p))) return { error: 'ليس لديك صلاحية لتنفيذ هذه العملية' };
  return null;
}
