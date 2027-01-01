// Small server-rendered charts for the reports: no client code, readable in both themes, one series each.
import type { ReactNode } from 'react';
import { num } from '@/lib/format';

const empty = <p className="py-8 text-center text-sm text-muted">لا توجد بيانات في الفترة دي</p>;

export function ChartCard({ title, note, children, className = '' }: { title: string; note?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      <h2 className="card-title">{title}</h2>
      {note && <p className="mt-0.5 text-xs text-muted">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** "What does this say?" in plain words, computed from the same figures as the charts. */
export function Insight({ points }: { points: (string | false | null | undefined)[] }) {
  const list = points.filter((p): p is string => !!p);
  if (!list.length) return null;
  return (
    <section className="card !border-s-4 !border-s-ink">
      <h2 className="card-title mb-2">الخلاصة</h2>
      <ul className="space-y-1.5 text-sm leading-relaxed text-ink">
        {list.map((p) => <li key={p} className="flex gap-2"><span aria-hidden="true" className="text-muted">•</span><span>{p}</span></li>)}
      </ul>
    </section>
  );
}

/** Horizontal bars with the figure written beside each name. */
export function BarList({ rows }: { rows: { label: string; value: number; display: string }[] }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (!max) return empty;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} title={`${r.label}: ${r.display}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-semibold text-ink">{r.label}</span>
            <span className="whitespace-nowrap tabular-nums text-muted">{r.display}</span>
          </div>
          <div className="mt-1.5 h-2 rounded-full bg-soft">
            <div className="h-2 rounded-full bg-ink" style={{ width: `${(Math.max(0, r.value) / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Columns over time (the first one is on the right, like the rest of the page). */
export function Columns({ items, format = num }: { items: { label: string; value: number }[]; format?: (n: number) => string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  if (!max) return empty;
  const every = Math.ceil(items.length / 8);
  const short = (n: number) => (n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : num(n));
  return (
    <div>
      <div className="flex h-40 items-end gap-0.5">
        {items.map((i) => (
          <div key={i.label} title={`${i.label}: ${format(i.value)}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end hover:opacity-70">
            {items.length <= 12 && i.value > 0 && <span className="mb-1 text-[10px] tabular-nums text-muted">{short(i.value)}</span>}
            <span className="w-full max-w-7 rounded-t bg-ink" style={{ height: `${(i.value / max) * 82}%`, minHeight: i.value ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 border-t border-line pt-1">
        {items.map((i, idx) => <span key={i.label} className="min-w-0 flex-1 whitespace-nowrap text-center text-[10px] text-muted">{idx % every === 0 ? i.label : ''}</span>)}
      </div>
    </div>
  );
}

/** Stages of an order, each as a share of the first one. */
export function Funnel({ stages }: { stages: { label: string; count: number; time?: string }[] }) {
  const top = stages[0]?.count ?? 0;
  if (!top) return empty;
  const share = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  return (
    <ol>
      {stages.map((s, i) => (
        <li key={s.label}>
          {i > 0 && (
            <p className="py-1.5 ps-28 text-xs text-muted">
              ↓ {share(s.count, stages[i - 1].count)}% كمّلوا من المرحلة اللي قبلها{s.time ? ` · متوسط الوقت ${s.time}` : ''}
            </p>
          )}
          <div className="flex items-center gap-3">
            <span className="w-24 shrink-0 text-sm font-semibold text-ink">{s.label}</span>
            <div className="h-8 min-w-0 flex-1 rounded-lg bg-soft">
              <div className="h-8 rounded-lg bg-ink" style={{ width: `${share(s.count, top)}%` }} />
            </div>
            <span className="w-20 shrink-0 text-end text-sm tabular-nums">
              <b className="text-ink">{num(s.count)}</b> <span className="text-xs text-muted">{share(s.count, top)}%</span>
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
