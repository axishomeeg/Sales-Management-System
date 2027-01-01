import Link from 'next/link';
import { PageHeader } from '@/components/ui';
import { NoAccess } from '@/components/ui/NoAccess';
import { IgnoreButton, ImportAll } from '@/features/channels/components/InboxActions';
import type { Inbound } from '@/features/channels/data';
import { reviewInbound } from '@/features/channels/review';
import { channelLabel } from '@/features/channels/types';
import { allowed } from '@/lib/auth';
import { cairoDate, fmtDate, fmtTime, money, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
// "Add all" saves the orders one by one.
export const maxDuration = 60;

const TABS = [
  { value: 'pending', label: 'مستنية الإضافة' },
  { value: 'imported', label: 'اتضافت' },
  { value: 'ignored', label: 'المتجاهلة' },
] as const;

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const status = TABS.find((t) => t.value === sp.status)?.value ?? 'pending';
  const supabase = await createClient();
  const [{ data, error }, canEdit] = await Promise.all([
    supabase.from('inbound_orders').select('*').eq('status', status).order('received_at', { ascending: false }).limit(100),
    allowed('orders.edit'),
  ]);
  const { reviewed: rows, products, governorates } = await reviewInbound(supabase, (data ?? []) as Inbound[]);
  const ready = status === 'pending' ? rows.filter((r) => !r.draft.problems.length && !r.hold).length : 0;
  const productName = new Map(products.map((p) => [p.id, [p.product_name, p.variant_name].filter(Boolean).join(' - ')]));
  const governorateName = new Map(governorates.map((g) => [g.id, g.name]));

  return (
    <>
      <PageHeader title="طلبات المتاجر" subtitle="الطلبات اللي جاية من شوبيفاي أو إيزي أوردر. الكامل بيتضاف لوحده، واللي محتاج مراجعة بيستنى هنا."
        actions={<Link href="/settings#stores" className="btn hover:no-underline">إعدادات المتاجر</Link>} />
      {error && <p className="alert-error mb-4">قاعدة البيانات محتاجة تحديث: شغّل ملف full_install.sql الجديد في Supabase.</p>}
      <nav className="mb-4 flex flex-wrap gap-2" aria-label="حالة طلبات المتاجر">
        {TABS.map((t) => (
          <Link key={t.value} href={`/orders/inbox?status=${t.value}`} className={`btn btn-sm hover:no-underline ${status === t.value ? 'btn-primary' : ''}`}>{t.label}</Link>
        ))}
      </nav>
      {canEdit && status === 'pending' && <div className="mb-4"><ImportAll count={ready} /></div>}
      {!rows.length && !error && (
        <p className="card text-center text-sm text-muted">
          {status === 'pending' ? 'مفيش طلبات مستنية. أول ما متجرك يبعت طلب هيظهر هنا.' : 'مفيش طلبات هنا.'}
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {rows.map(({ row, draft, hold }) => (
          <article key={row.id} className="card space-y-2 text-sm">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
              <b className="text-ink">{channelLabel(row.provider)} <span dir="ltr">{row.external_number}</span></b>
              <span className="text-xs text-muted">{fmtDate(cairoDate(row.received_at))} {fmtTime(row.received_at)}</span>
            </header>
            <div>
              <p className="font-semibold text-ink">{row.full_name || '—'} <span className="font-normal" dir="ltr">{row.phone}</span></p>
              <p className="text-muted">
                {[draft.governorate_id ? governorateName.get(draft.governorate_id) : row.governorate, row.city, row.address].filter(Boolean).join('، ') || 'من غير عنوان'}
              </p>
              {row.note && <p className="text-muted">ملاحظة العميل: {row.note}</p>}
            </div>
            <ul className="space-y-1">
              {draft.lines.map((l, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2">
                  <span>
                    <span aria-hidden="true">{l.product_id ? '✓' : '✕'}</span> {l.name} {l.variant} × {num(l.quantity)}
                    <span className="block text-xs text-muted">{l.product_id ? `عندك: ${productName.get(l.product_id)}` : `مش لاقيينه${l.sku ? ` (كود ${l.sku})` : ''}`}</span>
                  </span>
                  <span className="tabular-nums">{money(l.price)}</span>
                </li>
              ))}
            </ul>
            {row.total != null && <p className="border-t border-line pt-2 font-bold text-ink">الإجمالي في المتجر: {money(row.total)}{row.paid && ' (مدفوع)'}</p>}
            {status === 'pending' && draft.problems.length > 0 && <p className="alert-warn">محتاج مراجعة: {draft.problems.join('، ')}</p>}
            {status === 'pending' && hold && <p className="alert-warn">محتاج مراجعة: {hold}</p>}
            {row.error && <p className="alert-error">{row.error}</p>}
            <footer className="flex flex-wrap gap-2">
              {status === 'imported' && row.order_id && <Link href={`/orders/${row.order_id}`} className="btn btn-sm hover:no-underline">فتح الطلب</Link>}
              {canEdit && status === 'pending' && (
                <>
                  <Link href={`/orders/new?inbound=${row.id}`} className="btn btn-sm btn-primary hover:no-underline">مراجعة وإضافة</Link>
                  <IgnoreButton id={row.id} ignored />
                </>
              )}
              {canEdit && status === 'ignored' && <IgnoreButton id={row.id} ignored={false} />}
            </footer>
          </article>
        ))}
      </div>
    </>
  );
}
