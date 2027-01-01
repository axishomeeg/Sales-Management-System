import Link from 'next/link';
import type { ReactNode } from 'react';

export type Stat = { label: string; value: ReactNode; href?: string; tone?: 'good' | 'bad' | 'warn'; hint?: string };

const TONE = { good: 'text-good', bad: 'text-bad', warn: 'text-orange-600' };

/** A row of small figures in one card. */
export function StatStrip({ title, items }: { title: string; items: Stat[] }) {
  if (!items.length) return null;
  return (
    <section className="card !p-0">
      <h2 className="card-title px-5 pt-4">{title}</h2>
      <div className="flex flex-wrap gap-1 p-2">
        {items.map((s) => {
          const body = (
            <>
              <span className="block text-xs font-semibold text-muted">{s.label}</span>
              <span className={`mt-1 block text-lg font-bold tabular-nums ${s.tone ? TONE[s.tone] : 'text-ink'}`}>{s.value}</span>
              {s.hint && <span className="block text-[11px] text-muted">{s.hint}</span>}
            </>
          );
          const box = 'min-w-[9rem] flex-1 rounded-xl px-3 py-2';
          return s.href ? (
            <Link key={s.label} href={s.href} className={`${box} hover:bg-soft hover:no-underline`}>{body}</Link>
          ) : (
            <div key={s.label} className={box}>{body}</div>
          );
        })}
      </div>
    </section>
  );
}
