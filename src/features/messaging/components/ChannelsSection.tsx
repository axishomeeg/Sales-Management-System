// The message connections on the settings page (server component). Prepared, and off until switched on.
import { headers } from 'next/headers';
import { Field } from '@/components/ui';
import { CopyButton } from '@/components/ui/CopyButton';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { newMessageChannelAddress, register360, saveMessageChannelSecret, saveWhatsAppApi, setMessageChannelEnabled, setWhatsAppSend, testWhatsAppApi } from '@/features/messaging/actions';
import { PROVIDERS, WA_VENDORS, type Provider, type WaVendor } from '@/features/messaging/types';
import { decryptSecret, hasMasterKey } from '@/lib/crypto';
import { cairoDate, fmtDate, fmtTime } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { publicOrigin } from '@/lib/public-origin';

type Row = { provider: Provider; enabled: boolean; token_enc: string; secret_enc: string | null; secret_hint: string | null; last_received_at: string | null };
type Api = { api_vendor: WaVendor; phone_number_id: string | null; api_token_hint: string | null; send_enabled: boolean };
type Log = { id: number; provider: Provider; received_at: string; result: { new?: number; status?: number; repeated?: number; ignored?: number } | null; payload: unknown };

const HELP: Record<Provider, { secretLabel: string; note: string }> = {
  whatsapp: {
    secretLabel: 'App Secret من Meta (ومع 360dialog: أي سر تختاره)',
    note: 'لو رقمك شغال دلوقتي مع EasyConfirm أو أي خدمة تانية: اتأكد إن الربط المباشر مش هيوقفها قبل أي خطوة في Meta أو في الرقم.',
  },
  easyconfirm: {
    secretLabel: 'سر الـ Webhook من EasyConfirm',
    note: 'بيستقبل بس (مش بيغيّر حاجة في رقم واتساب): في EasyConfirm من Settings ← Webhooks ضيف العنوان ده. أحداثهم مفيهاش نص الرسائل.',
  },
  generic: {
    secretLabel: 'سر مشترك (بيتبعت في الهيدر X-Webhook-Secret)',
    note: 'لمزود خدمة تاني أو أداة وسيطة. شكل البيانات مكتوب في ملف README.',
  },
};

function tokenOf(row: Row): string | null {
  try {
    return decryptSecret(row.token_enc, `messages-token:${row.provider}`);
  } catch {
    return null;
  }
}

export async function ChannelsSection() {
  const supabase = await createClient();
  const [channels, logs] = await Promise.all([
    supabase.from('message_channels').select('provider,enabled,token_enc,secret_enc,secret_hint,last_received_at,api_vendor,phone_number_id,api_token_hint,send_enabled'),
    supabase.from('wa_webhook_log').select('id,provider,received_at,result,payload').order('id', { ascending: false }).limit(10),
  ]);
  const rows = new Map(((channels.data ?? []) as (Row & Api)[]).map((r) => [r.provider, r]));
  // EasyConfirm is not part of the daily setup: it stays folded away unless it was already set up.
  const folded: (typeof PROVIDERS)[number][] = rows.has('easyconfirm') ? [] : PROVIDERS.filter((p) => p.provider === 'easyconfirm');
  const shown = PROVIDERS.filter((p) => !folded.includes(p));
  const wa = rows.get('whatsapp');
  const waToken = wa ? tokenOf(wa) : null;
  const arrivals = (logs.data ?? []) as Log[];
  const origin = publicOrigin(await headers());

  const card = ({ provider, label }: (typeof PROVIDERS)[number]) => {
          const row = rows.get(provider);
          const token = row ? tokenOf(row) : null;
          const url = token ? `${origin}/api/hooks/messages/${provider}/${token}` : null;
          const state = !row ? ['مش متفعّل', 'bg-stone-100'] : !row.enabled ? ['متوقف', 'bg-stone-100'] : !row.secret_enc ? ['ناقص السر', 'bg-amber-100'] : ['شغال', 'bg-emerald-100'];
          return (
            <div key={provider} className="card min-w-0 space-y-3" data-channel={provider}>
              <h3 className="flex flex-wrap items-center gap-2 font-bold text-ink">
                {provider === 'whatsapp' ? 'استقبال واتساب' : label} <span className={`badge ${state[1]}`}>{state[0]}</span>
              </h3>
              <p className="text-xs text-muted">{HELP[provider].note}</p>
              {!row ? (
                <ConfirmButton action={newMessageChannelAddress.bind(null, provider)} label="تجهيز عنوان الاستقبال" confirmText="هيتعمل عنوان استقبال (متوقف لحد ما تشغّله). تكمل؟" className="btn btn-sm" />
              ) : (
                <>
                  <div>
                    <p className="label">عنوان الاستقبال (سري)</p>
                    {url ? (
                      <div className="flex items-center gap-2">
                        <input readOnly value={url} dir="ltr" className="input min-w-0 flex-1 !text-xs" aria-label={`عنوان استقبال ${label}`} />
                        <CopyButton value={url} />
                      </div>
                    ) : (
                      <p className="alert-error">تعذر عرض العنوان (مفتاح التشفير اتغير). اعمل «عنوان جديد».</p>
                    )}
                    {provider === 'whatsapp' && token && <p className="mt-1 break-all text-xs text-muted">Verify token: <span dir="ltr">{token}</span></p>}
                  </div>
                  <ActionForm action={saveMessageChannelSecret.bind(null, provider)} submitLabel="حفظ السر">
                    <Field label={HELP[provider].secretLabel} hint={row.secret_hint ? `محفوظ — آخره …${row.secret_hint}` : 'من غيره أي رسالة بتترفض.'}>
                      <input name="secret" type="password" autoComplete="new-password" className="input" dir="ltr" placeholder={row.secret_enc ? '••••••••' : ''} />
                    </Field>
                  </ActionForm>
                  <p className="text-xs text-muted">{row.last_received_at ? `آخر وصول: ${fmtDate(cairoDate(row.last_received_at))} ${fmtTime(row.last_received_at)}` : 'لسه ما وصلش حاجة.'}</p>
                  <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                    <ConfirmButton action={setMessageChannelEnabled.bind(null, provider, !row.enabled)} label={row.enabled ? 'إيقاف' : 'تشغيل'} confirmText={row.enabled ? `توقف استقبال ${label}؟` : `تشغّل استقبال ${label}؟`} className="btn btn-sm" />
                    <ConfirmButton action={newMessageChannelAddress.bind(null, provider)} label="عنوان جديد" confirmText="العنوان القديم هيقف فورًا. تكمل؟" />
                  </div>
                </>
              )}
            </div>
          );
  };

  return (
    <section id="messaging" className="mb-6">
      <h2 className="mb-1 text-lg font-bold text-ink">محادثات واتساب</h2>
      <p className="mb-3 text-sm text-muted">
        اختياري ومقفول لحد ما تشغّله، وإيقافه مش بيأثر على الطلبات والشحن. الربط خطوتين: مفتاح الـ API (للإرسال وفتح الملفات)، وعنوان الاستقبال (لوصول رسائل العملاء وحالات التسليم والقراءة).
      </p>
      {channels.error && <p className="alert-error mb-3">قاعدة البيانات محتاجة تحديث: شغّل upgrade_conversations.sql وبعده upgrade_auto_orders.sql في Supabase.</p>}
      <ApiCard api={wa} address={wa && waToken ? `${origin}/api/hooks/messages/whatsapp/${waToken}` : null} />
      <div className="grid gap-4 xl:grid-cols-3">
        {shown.map(card)}
      </div>
      {folded.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-muted">ربط EasyConfirm (اختياري، مش مطلوب لتشغيل السيستم)</summary>
          <div className="mt-2 grid gap-4 xl:grid-cols-3">{folded.map(card)}</div>
        </details>
      )}
      {arrivals.length > 0 && (
        <details className="card mt-3">
          <summary className="cursor-pointer text-sm font-semibold">آخر ما وصل (للتأكد من الربط)</summary>
          <ul className="mt-2 space-y-2 text-xs">
            {arrivals.map((a) => (
              <li key={a.id}>
                <b>{a.provider}</b> — {fmtDate(cairoDate(a.received_at))} {fmtTime(a.received_at)} — رسائل جديدة {a.result?.new ?? 0}، حالات {a.result?.status ?? 0}، مكرر {a.result?.repeated ?? 0}، متجاهل {a.result?.ignored ?? 0}
                {a.payload != null && (
                  <details>
                    <summary className="cursor-pointer text-muted">البيانات كما وصلت</summary>
                    <pre dir="ltr" className="mt-1 max-h-60 overflow-auto rounded border border-line p-2">{JSON.stringify(a.payload, null, 2)}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {!hasMasterKey() && <p className="alert-error mt-3">التفعيل محتاج متغير <b dir="ltr">SETTINGS_ENCRYPTION_KEY</b> على السيرفر.</p>}
    </section>
  );
}

function ApiCard({ api, address }: { api: (Api & { secret_enc: string | null }) | undefined; address: string | null }) {
  const saved = Boolean(api?.api_token_hint);
  const state = !saved ? ['مش متفعّل', 'bg-stone-100'] : api!.send_enabled ? ['الإرسال شغال', 'bg-emerald-100'] : ['الإرسال متوقف', 'bg-amber-100'];
  return (
    <div className="card mb-4 space-y-3" data-card="whatsapp-api">
      <h3 className="flex flex-wrap items-center gap-2 font-bold text-ink">
        واتساب API <span className={`badge ${state[1]}`}>{state[0]}</span>
      </h3>
      <ActionForm action={saveWhatsAppApi} submitLabel="حفظ المفتاح">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="الخدمة">
            <select name="vendor" className="input" defaultValue={api?.api_vendor ?? 'meta'}>
              {WA_VENDORS.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
            </select>
          </Field>
          <Field label="Phone number ID" hint="مع Meta بس. رقم تعريف من Meta، مش رقم الموبايل.">
            <input name="phone_number_id" inputMode="numeric" className="input" dir="ltr" defaultValue={api?.phone_number_id ?? ''} />
          </Field>
          <Field label="مفتاح الـ API" hint={saved ? `محفوظ — آخره …${api!.api_token_hint}. سيبه فاضي لو مش بتغيّره.` : 'مع Meta: Access Token دائم. مع 360dialog: ‏D360-API-KEY.'}>
            <input name="api_token" type="password" autoComplete="new-password" className="input" dir="ltr" placeholder={saved ? '••••••••' : ''} />
          </Field>
        </div>
      </ActionForm>
      {saved && (
        <div className="flex flex-wrap items-start gap-2 border-t border-line pt-3">
          <ActionForm action={testWhatsAppApi} submitLabel="اختبار المفتاح" successText="المفتاح شغال" className="[&>div]:!mt-0">
            <></>
          </ActionForm>
          <ConfirmButton
            action={setWhatsAppSend.bind(null, !api!.send_enabled)}
            label={api!.send_enabled ? 'إيقاف الإرسال' : 'تشغيل الإرسال'}
            confirmText={api!.send_enabled ? 'توقف الإرسال من داخل السيستم؟' : 'زرار «إرسال» في المحادثات هيبعت للعميل فعلًا من رقم الشركة. تشغّل؟'}
            className="btn"
          />
          {api!.api_vendor === '360dialog' && address && api!.secret_enc && (
            <ConfirmButton action={register360.bind(null, address)} label="تسجيل عنوان الاستقبال في 360dialog" confirmText="هيتسجل العنوان ده في 360dialog بدل أي عنوان قديم للرقم. تكمل؟" className="btn" />
          )}
        </div>
      )}
    </div>
  );
}
