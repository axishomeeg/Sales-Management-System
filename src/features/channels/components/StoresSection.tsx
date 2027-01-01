// The store connections on the settings page (server component).
import { headers } from 'next/headers';
import Link from 'next/link';
import { Field } from '@/components/ui';
import { CopyButton } from '@/components/ui/CopyButton';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { newChannelAddress, saveChannelSecret, setChannelAutoAdd, setChannelEnabled } from '@/features/channels/actions';
import { CHANNELS, type ChannelProvider } from '@/features/channels/types';
import { decryptSecret, hasMasterKey } from '@/lib/crypto';
import { cairoDate, fmtDate, fmtTime } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { isPreviewDeployment, publicOrigin } from '@/lib/public-origin';

type Row = { provider: ChannelProvider; enabled: boolean; token_enc: string; secret_enc: string | null; secret_hint: string | null; last_received_at: string | null; auto_add: boolean };

const HELP: Record<ChannelProvider, { secretLabel: string; steps: string[] }> = {
  shopify: {
    secretLabel: 'مفتاح التوقيع من شوبيفاي',
    steps: [
      'في شوبيفاي: Settings ← Notifications ← Webhooks ← Create webhook.',
      'Event: Order creation، و Format: JSON، وفي URL الصق العنوان اللي فوق.',
      'انسخ المفتاح المكتوب تحت قائمة الـ Webhooks (بيتوقّع بيه كل طلب) واحفظه هنا.',
    ],
  },
  easyorders: {
    secretLabel: 'سر الـ Webhook من إيزي أوردر',
    steps: [
      'في إيزي أوردر: Public API ← Webhooks ← Create Webhook.',
      'الصق العنوان اللي فوق، واختار حدث إنشاء الطلب.',
      'إيزي أوردر بيطلع لك Secret: انسخه واحفظه هنا.',
    ],
  },
};

/** The secret part of the address. The settings page is for the manager only. */
function tokenOf(row: Row): string | null {
  try {
    return decryptSecret(row.token_enc, `channel-token:${row.provider}`);
  } catch {
    return null;
  }
}

export async function StoresSection() {
  const supabase = await createClient();
  const { data, error } = await supabase.from('sales_channels').select('provider,enabled,token_enc,secret_enc,secret_hint,last_received_at,auto_add');
  const rows = new Map(((data ?? []) as Row[]).map((r) => [r.provider, r]));
  const origin = publicOrigin(await headers());

  return (
    <section id="stores" className="mb-6">
      <h2 className="mb-1 text-lg font-bold text-ink">المتاجر الإلكترونية</h2>
      <p className="mb-3 text-sm text-muted">
        الطلب الكامل بيتضاف لوحده في الطلبات كـ«جديد» طول ما السيستم مفتوح، واللي ناقصه حاجة بيستنى في <Link href="/orders/inbox">طلبات المتاجر</Link>. المنتجات بتتطابق بالكود (SKU) أو باسم المنتج والمقاس، وسعر الشحن لكل محافظة لازم يكون زي المتجر.
      </p>
      {error && <p className="alert-error mb-3">قاعدة البيانات محتاجة تحديث: شغّل ملف full_install.sql الجديد في Supabase.</p>}
      {isPreviewDeployment() && <p className="alert-error mb-3">انت فاتح نسخة تجريبية من السيستم. افتحه من الدومين الأساسي قبل ما تنسخ العنوان للمتجر.</p>}
      <div className="grid gap-4 xl:grid-cols-2">
        {CHANNELS.map(({ provider, label }) => {
          const row = rows.get(provider);
          const token = row ? tokenOf(row) : null;
          const url = token ? `${origin}/api/hooks/${provider}/${token}` : null;
          const state = !row ? ['مش متفعّل', 'bg-amber-100'] : !row.enabled ? ['متوقف', 'bg-amber-100'] : !row.secret_enc ? ['ناقص السر', 'bg-amber-100'] : ['شغال', 'bg-emerald-100'];
          return (
            <div key={provider} className="card space-y-3">
              <h3 className="flex flex-wrap items-center gap-3 font-bold text-ink">
                {label} <span className={`badge ${state[1]}`}>{state[0]}</span>
              </h3>
              {!row ? (
                <ConfirmButton action={newChannelAddress.bind(null, provider)} label="تفعيل الربط" confirmText={`هيتعمل عنوان استقبال لـ ${label}. تكمل؟`} className="btn btn-primary" />
              ) : (
                <>
                  <div>
                    <p className="label">عنوان الاستقبال (سري، متديهوش لحد)</p>
                    {url ? (
                      <div className="flex items-center gap-2">
                        <input readOnly value={url} dir="ltr" className="input min-w-0 flex-1 !text-xs" aria-label={`عنوان استقبال ${label}`} />
                        <CopyButton value={url} />
                      </div>
                    ) : (
                      <p className="alert-error">تعذر عرض العنوان (مفتاح التشفير اتغير). اعمل «عنوان جديد».</p>
                    )}
                    {url && (
                      <p className="mt-1 text-xs text-muted">
                        <a href={url} target="_blank" rel="noreferrer">اختبر العنوان</a> — لازم يقولك «العنوان شغال».
                      </p>
                    )}
                  </div>
                  <ol className="list-decimal space-y-1 ps-5 text-xs text-muted">
                    {HELP[provider].steps.map((s) => <li key={s}>{s}</li>)}
                  </ol>
                  <ActionForm action={saveChannelSecret.bind(null, provider)} submitLabel="حفظ السر">
                    <Field label={HELP[provider].secretLabel} hint={row.secret_hint ? `محفوظ — آخره …${row.secret_hint}. سيبه لو مش هتغيره.` : 'من غيره الطلبات بتترفض.'}>
                      <input name="secret" type="password" autoComplete="new-password" className="input" dir="ltr" placeholder={row.secret_enc ? '••••••••' : ''} />
                    </Field>
                  </ActionForm>
                  <p className="text-xs text-muted">
                    {row.last_received_at ? `آخر طلب وصل: ${fmtDate(cairoDate(row.last_received_at))} ${fmtTime(row.last_received_at)}` : 'لسه ما وصلش أي طلب.'}
                  </p>
                  <p className="text-xs text-muted">الإضافة التلقائية: <b>{row.auto_add ? 'شغالة' : 'متوقفة، بتضيف بإيدك من طلبات المتاجر'}</b></p>
                  <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                    <ConfirmButton action={setChannelAutoAdd.bind(null, provider, !row.auto_add)} label={row.auto_add ? 'وقّف الإضافة التلقائية' : 'شغّل الإضافة التلقائية'} confirmText={row.auto_add ? `طلبات ${label} هتستنى لحد ما تضيفها بإيدك. تكمل؟` : `طلبات ${label} الكاملة هتتضاف لوحدها. تكمل؟`} />
                    <ConfirmButton action={setChannelEnabled.bind(null, provider, !row.enabled)} label={row.enabled ? 'إيقاف' : 'تشغيل'} confirmText={row.enabled ? `توقف استقبال طلبات ${label}؟` : `تشغّل استقبال طلبات ${label}؟`} />
                    <ConfirmButton action={newChannelAddress.bind(null, provider)} label="عنوان جديد" confirmText="العنوان القديم هيقف فورًا ولازم تحط الجديد في المتجر. تكمل؟" />
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {!hasMasterKey() && <p className="alert-error mt-3">التفعيل محتاج متغير <b dir="ltr">SETTINGS_ENCRYPTION_KEY</b> على السيرفر.</p>}
    </section>
  );
}
