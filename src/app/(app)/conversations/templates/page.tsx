import Link from 'next/link';
import { Field, PageHeader } from '@/components/ui';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { deleteTemplate, saveTemplate } from '@/features/messaging/actions';
import { getTemplates } from '@/features/messaging/data';
import { PLACEHOLDERS } from '@/features/messaging/templates';
import type { Template } from '@/features/messaging/types';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function Fields({ t }: { t?: Template }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="اسم القالب"><input name="title" required maxLength={80} defaultValue={t?.title} className="input" /></Field>
      <Field label="اسم القالب المعتمد (اختياري)" hint="اسمه في واتساب أو EasyConfirm، لو هيتبعت من خلالهم بعدين.">
        <input name="provider_name" dir="ltr" defaultValue={t?.provider_name ?? ''} className="input" />
      </Field>
      <Field label="النص" className="sm:col-span-2"><textarea name="body" required maxLength={1500} defaultValue={t?.body} className="input min-h-24" /></Field>
      <input type="hidden" name="language" value={t?.language ?? 'ar'} />
      {t && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={t.active} /> ظاهر في الرد</label>
      )}
    </div>
  );
}

export default async function TemplatesPage() {
  if (!(await allowed('team'))) return <NoAccess />;
  const templates = await getTemplates(await createClient(), false);
  return (
    <>
      <PageHeader title="قوالب الرسائل" subtitle="نصوص جاهزة بتتملي ببيانات الطلب." actions={<Link href="/conversations" className="btn hover:no-underline">المحادثات</Link>} />
      <p className="card mb-4 text-sm">
        الخانات المتاحة: {PLACEHOLDERS.map((p) => <code key={p} className="me-2 inline-block">{`{${p}}`}</code>)}
      </p>
      <div className="space-y-3">
        {templates.map((t) => (
          <details key={t.id} className="card">
            <summary className="cursor-pointer font-semibold">
              {t.title} {!t.active && <span className="badge bg-stone-100">مخفي</span>}
            </summary>
            <ActionForm action={saveTemplate.bind(null, t.id)} submitLabel="حفظ القالب" className="mt-3">
              <Fields t={t} />
            </ActionForm>
            <div className="mt-2">
              <ConfirmButton action={deleteTemplate.bind(null, t.id)} label="مسح القالب" confirmText={`تمسح قالب «${t.title}»؟ الرسائل اللي اتبعتت بيه بتفضل في السجل.`} />
            </div>
          </details>
        ))}
      </div>
      <section className="card mt-4">
        <h2 className="mb-3 font-bold text-brand">قالب جديد</h2>
        <ActionForm action={saveTemplate.bind(null, null)} submitLabel="إضافة القالب" resetOnSuccess>
          <Fields />
        </ActionForm>
      </section>
    </>
  );
}
