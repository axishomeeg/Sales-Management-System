import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { periodPresets } from '@/features/analytics/period';
import { Report } from '@/features/analytics/reports';
import { REPORTS } from '@/features/analytics/report-list';
import { NoAccess } from '@/components/ui/NoAccess';
import { PageHeader } from '@/components/ui';
import { allowed } from '@/lib/auth';
import { getCarriers } from '@/lib/data/refs';
import { currentMonth, today } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function AnalyticsPage({ params, searchParams }: { params: Promise<{ report: string }>; searchParams: Promise<{ from?: string; to?: string; carrier?: string }> }) {
  const { report } = await params;
  const meta = REPORTS.find((r) => r.key === report);
  if (!meta) notFound();
  for (const p of meta.needs) if (!(await allowed(p))) return <NoAccess />;
  const sp = await searchParams;
  const date = (v: string | undefined, d: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : d);
  const f = { from: date(sp.from, `${currentMonth()}-01`), to: date(sp.to, today()), carrier: sp.carrier || undefined };
  const carriers = report === 'governorates' ? await getCarriers() : [];
  const keep = f.carrier ? `&carrier=${f.carrier}` : '';
  return (
    <>
      <PageHeader title={meta.label} subtitle={meta.question} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1" aria-label="الفترة">
          {periodPresets().map((p) => {
            const on = p.from === f.from && p.to === f.to;
            return (
              <Link key={p.label} href={`/analytics/${report}?from=${p.from}&to=${p.to}${keep}`} aria-current={on ? 'true' : undefined}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold hover:no-underline ${on ? 'bg-soft text-ink' : 'text-muted'}`}>
                {p.label}
              </Link>
            );
          })}
        </nav>
        <form key={`${f.from}${f.to}${f.carrier}`} className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-1.5">من<input type="date" name="from" defaultValue={f.from} className="input !w-auto" /></label>
          <label className="flex items-center gap-1.5">إلى<input type="date" name="to" defaultValue={f.to} className="input !w-auto" /></label>
          {report === 'governorates' && (
            <select name="carrier" aria-label="شركة الشحن" defaultValue={f.carrier ?? ''} className="input !w-auto">
              <option value="">كل شركات الشحن</option>
              {carriers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <button className="btn">عرض</button>
        </form>
      </div>
      <Suspense key={`${report}${f.from}${f.to}${f.carrier}`} fallback={<div className="skeleton h-96" />}>
        <Report name={report} f={f} />
      </Suspense>
    </>
  );
}
