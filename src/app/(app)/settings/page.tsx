import Link from 'next/link';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { StoresSection } from '@/features/channels/components/StoresSection';
import { ChannelsSection } from '@/features/messaging/components/ChannelsSection';
import { NoAccess } from '@/components/ui/NoAccess';
import { Field, PageHeader } from '@/components/ui';
import { allowed } from '@/lib/auth';
import { hasMasterKey } from '@/lib/crypto';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { fmtDate } from '@/lib/format';
import { DEFAULT_AI_MODEL, getIntegration, PACKAGE_TYPES } from '@/lib/integrations';
import { createClient } from '@/lib/supabase/server';
import { linkCity, removeKey, saveAiSettings, saveBostaSettings, syncBostaAreas, testBostaKey } from '@/features/settings/actions';

export const dynamic = 'force-dynamic';

// The areas download has thousands of rows.
export const maxDuration = 60;

function KeyState({ hint }: { hint: string | null }) {
  return hint ? (
    <span className="badge bg-emerald-100">
      محفوظ — آخره <span dir="ltr">…{hint}</span>
    </span>
  ) : (
    <span className="badge bg-amber-100">مفيش مفتاح محفوظ</span>
  );
}

export default async function SettingsPage() {
  if (!(await allowed('team'))) return <NoAccess />;
  const supabase = await createClient();
  const [bosta, ai, carriers, governorates, citiesRes, countRes] = await Promise.all([
    getIntegration(supabase, 'bosta'),
    getIntegration(supabase, 'ai'),
    getCarriers(),
    getGovernorates(),
    supabase.from('bosta_cities').select('id,name,name_ar,governorate_id').order('name'),
    supabase.from('bosta_districts').select('id', { count: 'exact', head: true }).eq('drop_off', true),
  ]);
  const cities = (citiesRes.data ?? []) as { id: string; name: string; name_ar: string | null; governorate_id: number | null }[];
  const districts = countRes.count ?? 0;
  const unlinked = cities.filter((c) => !c.governorate_id).length;
  const defaultCarrier = bosta.config.carrier_id || carriers.find((c) => c.name === 'بوسطة')?.id || '';

  return (
    <>
      <PageHeader title="إعدادات الربط" subtitle="شركات الشحن والمتاجر والمحادثات والذكاء الاصطناعي. الصفحة دي للمدير فقط." />
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="أقسام الإعدادات">
        <a href="#carriers" className="btn btn-sm hover:no-underline">شركات الشحن</a>
        <a href="#stores" className="btn btn-sm hover:no-underline">المتاجر</a>
        <a href="#messaging" className="btn btn-sm hover:no-underline">واتساب API</a>
        <a href="#ai" className="btn btn-sm hover:no-underline">الذكاء الاصطناعي</a>
      </nav>
      {citiesRes.error && <p className="alert-error mb-4">قاعدة البيانات محتاجة تحديث: شغّل ملف full_install.sql الجديد في Supabase.</p>}
      {!hasMasterKey() && (
        <p className="alert-error mb-4">
          قبل حفظ أي مفتاح: ضيف في Vercel متغير <b dir="ltr">SETTINGS_ENCRYPTION_KEY</b> (كلام عشوائي 32 حرف أو أكتر) واعمل Redeploy. ده اللي بيتشفّر بيه المفتاح.
        </p>
      )}

      <div id="carriers" className="mb-3">
        <h2 className="text-lg font-bold text-ink">شركات الشحن</h2>
        <p className="text-sm text-muted">
          تقدر تشتغل بأكتر من شركة: ضيفها وأسعارها من <Link href="/shipping">شركات الشحن والأسعار</Link>. أي شركة تقدر تبعت لها شيت Excel وتطبع بوالصها وتمسحها من السيستم.
          الإرسال التلقائي متاح لبوسطة بس، وحالة الشحنة بتتحدّث من السيستم يدويًا أو بمسح البوليصة.
        </p>
      </div>

      <section className="card mb-5">
        <h2 className="mb-3 flex flex-wrap items-center gap-3 font-bold text-brand">
          بوسطة <KeyState hint={bosta.hint} />
        </h2>
        <ActionForm action={saveBostaSettings} submitLabel="حفظ إعدادات بوسطة">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="مفتاح الربط (API Key)" hint="من لوحة بوسطة: Settings ← API Integration، بصلاحية Read/Write. سيبه فاضي لو مش هتغيره.">
              <input name="api_key" type="password" autoComplete="new-password" className="input" dir="ltr" placeholder={bosta.hint ? '••••••••' : ''} />
            </Field>
            <Field label="شركة الشحن المقابلة لبوسطة في السيستم">
              <select name="carrier_id" defaultValue={defaultCarrier} className="input">
                <option value="">— اختر —</option>
                {carriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="حجم الطرد الافتراضي">
              <select name="package_type" defaultValue={bosta.config.package_type ?? 'Medium'} className="input">
                {PACKAGE_TYPES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="معرّف مكان الاستلام (اختياري)" hint="سيبه فاضي علشان بوسطة تستخدم مكان الاستلام الافتراضي في حسابك.">
              <input name="business_location_id" defaultValue={bosta.config.business_location_id ?? ''} className="input" dir="ltr" />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="allow_open" defaultChecked={bosta.config.allow_open ?? false} className="mt-1" />
              <span>
                <b>السماح للعميل بفتح الشحنة</b> (الافتراضي)
                <span className="block text-xs text-stone-500">محتاج رابط صورة لكل منتج، وبوسطة بتحسب عليه رسوم.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="flex_fee" defaultChecked={bosta.config.flex_fee ?? false} className="mt-1" />
              <span>
                <b>فليكس شيب</b> (الافتراضي)
                <span className="block text-xs text-stone-500">للتوصيل العادي بس، بمبلغ الشحن اللي على العميل. لازم يكون مفعّل في حسابك في بوسطة، ومعاه السماح بالفتح.</span>
              </span>
            </label>
          </div>
        </ActionForm>
        {bosta.hasKey && (
          <div className="mt-3 flex flex-wrap items-start gap-3 border-t border-stone-100 pt-3">
            <ActionForm action={testBostaKey} submitLabel="اختبار المفتاح" successText="✓ المفتاح شغال" className="[&>div]:mt-0">
              <></>
            </ActionForm>
            <ConfirmButton action={removeKey.bind(null, 'bosta')} label="مسح المفتاح" confirmText="مسح مفتاح بوسطة؟" />
          </div>
        )}
      </section>

      <section className="card mb-5">
        <h2 className="mb-1 font-bold text-brand">مناطق بوسطة</h2>
        <p className="mb-3 text-sm text-stone-500">
          {districts ? `${cities.length} مدينة و${districts} منطقة محفوظة${bosta.config.synced_at ? ` — آخر تحديث ${fmtDate(bosta.config.synced_at)}` : ''}` : 'لسه مفيش مناطق محفوظة.'}
        </p>
        <ActionForm action={syncBostaAreas} successText="✓ اتحدثت المناطق" submitLabel={districts ? 'تحديث المناطق من بوسطة' : 'سحب المناطق من بوسطة'}>
          <></>
        </ActionForm>
        {cities.length > 0 && (
          <details className="mt-4" open={unlinked > 0}>
            <summary className="cursor-pointer text-sm font-semibold text-brand">ربط مدن بوسطة بالمحافظات{unlinked ? ` — ${unlinked} من غير ربط` : ''}</summary>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {cities.map((c) => (
                <ActionForm key={`${c.id}-${c.governorate_id}`} action={linkCity.bind(null, c.id)} submitLabel="حفظ" className="flex flex-wrap items-end gap-2 [&>div]:mt-0">
                  <Field label={`${c.name_ar ?? c.name} (${c.name})`}>
                    <select name="governorate_id" defaultValue={c.governorate_id ?? ''} className="input !w-56">
                      <option value="">— من غير ربط —</option>
                      {governorates.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                </ActionForm>
              ))}
            </div>
          </details>
        )}
      </section>

      <StoresSection />

      <ChannelsSection />

      <section id="ai" className="card">
        <h2 className="mb-1 flex flex-wrap items-center gap-3 font-bold text-brand">
          الذكاء الاصطناعي لتحليل العنوان (اختياري) <KeyState hint={ai.hint} />
        </h2>
        <p className="mb-3 text-sm text-stone-500">
          من غير مفتاح: السيستم بيقترح المنطقة بمطابقة النص. بمفتاح Claude: لو المطابقة مش واثقة، بيتبعت نص العنوان وأسماء مناطق المحافظة (من غير اسم أو هاتف) للذكاء الاصطناعي. الخدمة مدفوعة من حساب Anthropic.
        </p>
        <ActionForm action={saveAiSettings} submitLabel="حفظ إعدادات الذكاء الاصطناعي">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="مفتاح Claude API" hint="من console.anthropic.com ← API Keys. سيبه فاضي لو مش هتغيره.">
              <input name="api_key" type="password" autoComplete="new-password" className="input" dir="ltr" placeholder={ai.hint ? '••••••••' : ''} />
            </Field>
            <Field label="الموديل">
              <input name="model" defaultValue={ai.config.model || DEFAULT_AI_MODEL} className="input" dir="ltr" />
            </Field>
          </div>
        </ActionForm>
        {ai.hasKey && (
          <div className="mt-3">
            <ConfirmButton action={removeKey.bind(null, 'ai')} label="مسح المفتاح" confirmText="مسح مفتاح الذكاء الاصطناعي؟" />
          </div>
        )}
      </section>
    </>
  );
}
