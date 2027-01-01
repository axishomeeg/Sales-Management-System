import Link from 'next/link';
import { EmptyRow, PageHeader, StatCard } from '@/components/ui';
import { NoAccess } from '@/components/ui/NoAccess';
import { PrintButton } from '@/features/invoices/components/PrintButton';
import { getScanDay, type ScanRow } from '@/features/scan/report';
import { allowed } from '@/lib/auth';
import { fmtDate, fmtTime, money, num, today } from '@/lib/format';

export const dynamic = 'force-dynamic';

const ACTIONS = { ship: 'خرج للشحن', return: 'مرتجع اتستلم' } as const;
const userKey = (r: ScanRow) => r.user_id ?? r.user_name ?? '';

export default async function ScanReportPage({ searchParams }: { searchParams: Promise<{ date?: string; action?: string; user?: string; carrier?: string }> }) {
  if (!(await allowed('orders.view')) && !(await allowed('shipments.view'))) return <NoAccess />;
  const sp = await searchParams;
  const date = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(sp.date ?? '') ? sp.date! : today();
  const action = sp.action === 'ship' || sp.action === 'return' ? sp.action : '';
  const { rows, unscanned } = await getScanDay(date);

  const users = new Map(rows.map((r) => [userKey(r), r.user_name ?? '—']));
  const carriers = [...new Set(rows.map((r) => r.order?.carrier).filter(Boolean))] as string[];
  const shown = rows.filter((r) => (!action || r.action === action) && (!sp.user || userKey(r) === sp.user) && (!sp.carrier || r.order?.carrier === sp.carrier));
  const out = shown.filter((r) => r.action === 'ship');
  const back = shown.filter((r) => r.action === 'return');
  const people = [...users]
    .map(([key, name]) => {
      const mine = shown.filter((r) => userKey(r) === key);
      return { key, name, ship: mine.filter((r) => r.action === 'ship').length, back: mine.filter((r) => r.action === 'return').length, first: mine[0]?.scanned_at, last: mine.at(-1)?.scanned_at };
    })
    .filter((p) => p.ship + p.back > 0);
  const filtered = Boolean(action || sp.user || sp.carrier);

  return (
    <>
      <PageHeader title="تقرير المسح" subtitle={`يوم ${fmtDate(date)}: الأوردرات اللي خرجت للشحن أو رجعت، ومين مسحها والساعة كام`}
        actions={<Link href="/scan" className="btn no-print hover:no-underline">مسح بوليصة</Link>} />

      <form className="card no-print mb-4 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <label className="text-sm">اليوم<input type="date" name="date" defaultValue={date} className="input" /></label>
        <label className="text-sm">الإجراء
          <select name="action" defaultValue={action} className="input">
            <option value="">الكل</option>
            <option value="ship">خرج للشحن</option>
            <option value="return">مرتجعات اتستلمت</option>
          </select>
        </label>
        <label className="text-sm">المستخدم
          <select name="user" defaultValue={sp.user ?? ''} className="input">
            <option value="">الكل</option>
            {[...users].map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </label>
        <label className="text-sm">شركة الشحن
          <select name="carrier" defaultValue={sp.carrier ?? ''} className="input">
            <option value="">الكل</option>
            {carriers.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <button className="btn btn-primary">عرض</button>
      </form>

      <div className="mb-4 grid gap-4 sm:grid-cols-3 print:grid-cols-3">
        <StatCard label="خرجت للشحن" value={num(out.length)} />
        <StatCard label="المطلوب تحصيله منها" value={money(out.reduce((s, r) => s + r.cash, 0))} />
        <StatCard label="مرتجعات اتستلمت" value={num(back.length)} tone={back.length ? 'warn' : 'default'} />
      </div>

      {people.length > 0 && (
        <div className="table-wrap mb-4">
          <table className="table">
            <thead><tr><th>المستخدم</th><th>خرّج</th><th>استلم مرتجع</th><th>أول مسح</th><th>آخر مسح</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.key}>
                  <td className="font-semibold">{p.name}</td>
                  <td className="tabular-nums">{num(p.ship)}</td>
                  <td className="tabular-nums">{num(p.back)}</td>
                  <td>{p.first && fmtTime(p.first)}</td>
                  <td>{p.last && fmtTime(p.last)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="font-bold text-ink">الأوردرات ({num(shown.length)})</h2>
        {shown.length > 0 && <PrintButton />}
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>#</th><th>الساعة</th><th>رقم الطلب</th><th>العميل</th><th>المحافظة</th><th>شركة الشحن</th><th>رقم التتبع</th><th>التحصيل</th><th>الإجراء</th><th>مسحه</th></tr>
          </thead>
          <tbody>
            {!shown.length && <EmptyRow cols={10} text={filtered ? 'مفيش حاجة بالفلاتر دي' : 'مفيش أي بوليصة اتمسحت في اليوم ده'} />}
            {shown.map((r, i) => (
              <tr key={r.id}>
                <td className="tabular-nums">{num(i + 1)}</td>
                <td className="whitespace-nowrap">{fmtTime(r.scanned_at)}</td>
                <td className="whitespace-nowrap font-semibold" dir="ltr">{r.order_id ? <Link href={`/orders/${r.order_id}`}>{r.order_number}</Link> : r.order_number}</td>
                <td>{r.order?.customers?.full_name ?? '—'}<span className="block text-xs text-muted" dir="ltr">{r.order?.customers?.primary_phone}</span></td>
                <td>{r.order?.governorate || '—'}</td>
                <td>{r.order?.carrier || '—'}</td>
                <td dir="ltr">{r.order?.tracking || '—'}</td>
                <td className="tabular-nums">{r.action === 'ship' ? money(r.cash) : '—'}</td>
                <td>{ACTIONS[r.action]}</td>
                <td>{r.user_name ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {shown.length > 0 && (
        <div className="mt-10 hidden grid-cols-2 gap-10 text-sm print:grid">
          <p>توقيع المسلِّم: ................................</p>
          <p>توقيع مندوب الشحن: ................................</p>
        </div>
      )}

      {!filtered && unscanned.length > 0 && (
        <section className="alert-warn no-print mt-4">
          <b>{num(unscanned.length)} طلب اتسجل «تم الشحن» في اليوم ده من غير ما يتمسح:</b>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {unscanned.map((o) => <Link key={o.id} href={`/orders/${o.id}`} dir="ltr">{o.order_number}</Link>)}
          </p>
        </section>
      )}
    </>
  );
}
