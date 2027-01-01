import { ConfirmButton } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { StaffForm, type StaffRow } from '@/features/team/components/StaffForm';
import { PageHeader } from '@/components/ui';
import { allowed, getSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { removeStaff, saveStaff } from '@/features/team/actions';

export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  if (!(await allowed('team'))) return <NoAccess />;
  const { user } = await getSession();
  const { data } = await (await createClient()).from('staff_members').select('user_id,email,full_name,is_admin,active,permissions').order('created_at');
  const members = (data ?? []) as StaffRow[];

  return (
    <>
      <PageHeader title="فريق العمل والصلاحيات" subtitle="أنشئ المستخدم أولًا في Supabase ← Authentication ← Users، ثم أضفه هنا وحدد ما يقدر يشوفه ويعدّله." />
      <details className="card mb-4">
        <summary className="cursor-pointer font-bold">+ إضافة عضو جديد</summary>
        <div className="mt-4">
          <StaffForm action={saveStaff} />
        </div>
      </details>
      {members.map((m) => (
        <details key={m.user_id} className="card mb-3">
          <summary className="cursor-pointer">
            <span className="font-bold">{m.full_name || m.email}</span>
            <span className="mx-2 text-sm text-stone-500" dir="ltr">{m.email}</span>
            {m.is_admin && <span className="badge bg-brand-light">مدير</span>}
            {!m.active && <span className="badge ms-1 bg-red-100">موقوف</span>}
            {m.user_id === user?.id && <span className="badge ms-1 bg-emerald-100">أنت</span>}
          </summary>
          <div className="mt-4">
            {/* key: re-read the boxes after each save */}
            <StaffForm key={`${m.is_admin}${m.active}${m.permissions.join()}`} member={m} action={saveStaff} />
            {m.user_id !== user?.id && (
              <div className="mt-3">
                <ConfirmButton action={removeStaff.bind(null, m.user_id)} label="إزالة من الفريق" confirmText="إزالة هذا العضو؟ لن يستطيع رؤية أي بيانات." />
              </div>
            )}
          </div>
        </details>
      ))}
    </>
  );
}
