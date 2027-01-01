import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/layout/AppShell';
import { can } from '@/lib/permissions';
import { getSession } from '@/lib/auth';
import { countAlerts } from '@/features/alerts/data';
import { databaseIsBehind } from '@/lib/schema-check';
import { signOut } from '@/features/auth/actions';
import { AutoAdd } from '@/features/channels/components/AutoAdd';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user, access, setupError } = await getSession();
  if (!user) redirect('/login');

  // RLS already blocks non-members; this only explains it instead of showing empty pages.
  if (!access) {
    return (
      <div className="flex min-h-screen items-center justify-center p-4">
        <div className="card w-full max-w-md text-center">
          <h1 className="mb-2 text-lg font-bold">{setupError ? 'إعداد قاعدة البيانات لم يكتمل' : 'حسابك غير مضاف لفريق العمل أو موقوف'}</h1>
          <p className="mb-4 text-sm text-stone-600">
            {setupError ? 'شغّل ملف supabase/full_install.sql في SQL Editor ثم حدّث الصفحة.' : 'اطلب من مدير النظام إضافتك من صفحة فريق العمل.'}
          </p>
          <p className="mb-4 text-sm" dir="ltr">{user.email}</p>
          <form action={signOut}>
            <button className="btn">تسجيل الخروج</button>
          </form>
        </div>
      </div>
    );
  }

  const [alerts, behind] = await Promise.all([countAlerts(), databaseIsBehind()]);
  return (
    <AppShell access={access} email={user.email ?? ''} alerts={alerts} showAlerts={can(access, 'orders.view') || can(access, 'shipments.view')}>
      {behind && (
        <div className="alert-error no-print mb-4" role="alert">
          <p className="font-bold">قاعدة البيانات لسه على النسخة القديمة، وبعض الصفحات مش هتشتغل لحد ما تتحدث.</p>
          <p>في Supabase افتح SQL Editor، والصق ملف <bdi dir="ltr">supabase/full_install.sql</bdi> كله، واضغط Run، وبعدها حدّث الصفحة. الملف مش بيمسح بياناتك.</p>
        </div>
      )}
      {!behind && can(access, 'orders.edit') && <AutoAdd />}
      {children}
    </AppShell>
  );
}
