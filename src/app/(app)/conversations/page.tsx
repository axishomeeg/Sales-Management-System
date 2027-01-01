import Link from 'next/link';
import { Field, PageHeader, Pagination } from '@/components/ui';
import { ActionForm } from '@/components/ui/forms';
import { NoAccess } from '@/components/ui/NoAccess';
import { openConversation } from '@/features/messaging/actions';
import { connectedProviders, listConversations, nameOf } from '@/features/messaging/data';
import { PROVIDERS } from '@/features/messaging/types';
import { allowed } from '@/lib/auth';
import { cairoDate, fmtDate, fmtTime, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 30;
type Search = { q?: string; unread?: string; page?: string };

export default async function ConversationsPage({ searchParams }: { searchParams: Promise<Search> }) {
  if (!(await allowed('orders.view')) && !(await allowed('customers.view'))) return <NoAccess />;
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(sp.page)) || 1);
  const db = await createClient();
  const [{ rows, total, error }, connected, canOrders, canCustomers, team] = await Promise.all([
    listConversations(db, { q: sp.q, unread: sp.unread === '1', page, pageSize: PAGE_SIZE }),
    connectedProviders(db),
    allowed('orders.edit'),
    allowed('customers.edit'),
    allowed('team'),
  ]);
  const canEdit = canOrders || canCustomers;
  const now = today();

  return (
    <>
      <PageHeader
        title="محادثات واتساب"
        subtitle="كل عميل برقمه، ورسائله مربوطة بطلباته."
        actions={team && (
          <>
            <Link href="/conversations/templates" className="btn hover:no-underline">القوالب</Link>
            <Link href="/settings#messaging" className="btn hover:no-underline">إعدادات الربط</Link>
          </>
        )}
      />
      {error && <p className="alert-error mb-4">تعذر تحميل المحادثات. شغّل upgrade_conversations.sql في Supabase.</p>}
      <p className={`${connected.length ? 'alert-ok' : 'alert-warn'} mb-4`}>
        {connected.length
          ? `الربط المتفعّل: ${PROVIDERS.filter((p) => connected.includes(p.provider)).map((p) => p.label).join('، ')}.`
          : 'الربط مع واتساب لسه مش متفعّل: تقدر تكتب الرد من قالب وتبعته من واتساب ويتسجل هنا، وتسجّل رد العميل يدويًا.'}
      </p>

      <form className="card mb-4 flex flex-wrap items-center gap-3">
        <input name="q" defaultValue={sp.q ?? ''} placeholder="رقم الموبايل أو اسم العميل أو رقم الطلب" aria-label="بحث في المحادثات" className="input min-w-0 flex-1" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="unread" value="1" defaultChecked={sp.unread === '1'} /> غير المقروءة بس
        </label>
        <button className="btn btn-primary">بحث</button>
        {(sp.q || sp.unread) && <Link href="/conversations" className="text-sm">مسح البحث</Link>}
      </form>

      {canEdit && (
        <details className="card mb-4" open={Boolean(sp.q) && rows.length === 0}>
          <summary className="cursor-pointer text-sm font-semibold">محادثة جديدة برقم موبايل</summary>
          <ActionForm action={openConversation} submitLabel="فتح المحادثة" className="mt-3">
            <Field label="رقم الموبايل">
              <input name="phone" inputMode="tel" dir="ltr" required defaultValue={/^[\d+\s-]{10,}$/.test(sp.q ?? '') ? sp.q : ''} className="input sm:!w-64" />
            </Field>
          </ActionForm>
        </details>
      )}

      {rows.length === 0 ? (
        <p className="card text-center text-muted">{sp.q || sp.unread ? 'مفيش محادثات بالبحث ده.' : 'لسه مفيش محادثات.'}</p>
      ) : (
        <ul className="card !p-0 divide-y divide-line">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/conversations/${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 hover:bg-stone-50 hover:no-underline">
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <b>{nameOf(c)}</b>
                    <span dir="ltr" className="text-xs text-muted tabular-nums">{c.phone}</span>
                    {c.unread_count > 0 && <span className="badge bg-emerald-200" aria-label={`${c.unread_count} غير مقروءة`}>{c.unread_count}</span>}
                  </span>
                  <span className="block truncate text-sm text-muted">
                    {c.last_direction === 'out' ? 'إحنا: ' : c.last_direction === 'internal' ? 'ملاحظة: ' : ''}
                    {c.last_preview ?? 'مفيش رسائل'}
                  </span>
                </span>
                {c.last_message_at && (
                  <span className="text-xs text-muted">{cairoDate(c.last_message_at) === now ? fmtTime(c.last_message_at) : fmtDate(cairoDate(c.last_message_at))}</span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Pagination page={page} pageSize={PAGE_SIZE} total={total} basePath="/conversations" params={{ q: sp.q, unread: sp.unread }} />
    </>
  );
}
