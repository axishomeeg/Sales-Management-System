import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { PageHeader } from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { EnableNotifications } from '@/features/alerts/components/EnableNotifications';
import { changePassword, signOut } from '@/features/auth/actions';
import { getSession } from '@/lib/auth';
import { EXTRA_PERMS, MODULES, can, type Perm } from '@/lib/permissions';

export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, string> = {
  ok: 'تم تغيير كلمة المرور',
  short: 'كلمة المرور لازم تكون 8 أحرف على الأقل',
  mismatch: 'الكلمتين مش متطابقين',
  error: 'تعذر تغيير كلمة المرور. جرّب كلمة مختلفة أو سجّل الدخول من جديد',
};

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const { user, access } = await getSession();
  const { result } = await searchParams;
  const name = access?.full_name || user?.email || '';
  return (
    <>
      <PageHeader title="حسابي" subtitle="بياناتك وصلاحياتك وإعدادات الجهاز" />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="grid gap-4">
          <section className="card flex items-center gap-4">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-brand text-2xl font-bold text-white">{name.charAt(0).toUpperCase()}</span>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-ink">{name}</p>
              <p className="truncate text-sm text-muted" dir="ltr">{user?.email}</p>
              <span className="badge mt-1 bg-brand-light">{access?.is_admin ? 'مدير النظام' : 'عضو فريق'}</span>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title mb-3">صلاحياتي</h2>
            {access?.is_admin ? (
              <p className="text-sm text-muted">مدير النظام عنده كل الصلاحيات.</p>
            ) : (
              <ul className="divide-y divide-line/60 text-sm">
                {MODULES.map((m) => {
                  const level = can(access, `${m.key}.edit`) ? 'عرض وتعديل' : can(access, `${m.key}.view`) ? 'عرض فقط' : 'غير متاح';
                  return (
                    <li key={m.key} className="flex justify-between gap-3 py-2">
                      <span className="text-ink">{m.label}</span>
                      <span className="text-muted">{level}</span>
                    </li>
                  );
                })}
                {EXTRA_PERMS.map((p) => (
                  <li key={p.key} className="flex justify-between gap-3 py-2">
                    <span className="text-ink">{p.label}</span>
                    <span className="text-muted">{can(access, p.key as Perm) ? 'متاح' : 'غير متاح'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="grid gap-4">
          <form action={changePassword} className="card grid gap-3">
            <h2 className="card-title">تغيير كلمة المرور</h2>
            <label className="label !mb-0">كلمة المرور الجديدة (8 أحرف على الأقل)<input type="password" name="password" minLength={8} required autoComplete="new-password" className="input mt-1.5" dir="ltr" /></label>
            <label className="label !mb-0">تأكيد كلمة المرور<input type="password" name="confirm" minLength={8} required autoComplete="new-password" className="input mt-1.5" dir="ltr" /></label>
            {result && MESSAGES[result] && <p role="status" className={result === 'ok' ? 'alert-ok' : 'alert-error'}>{MESSAGES[result]}</p>}
            <button className="btn btn-primary justify-self-start">
              <Icon name="lock" className="h-4 w-4" />
              حفظ كلمة المرور
            </button>
          </form>

          <section className="card">
            <h2 className="card-title mb-3">إعدادات هذا الجهاز</h2>
            <div className="flex flex-wrap items-center gap-2">
              <ThemeToggle withLabel />
              <EnableNotifications />
            </div>
          </section>

          <form action={signOut} className="card">
            <button className="btn btn-danger">
              <Icon name="logout" className="h-4 w-4" />
              تسجيل الخروج
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
