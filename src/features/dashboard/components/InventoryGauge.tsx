import Link from 'next/link';
import { num } from '@/lib/format';
import type { getInventory } from '@/features/dashboard/data';

const TICKS = 32;
const at = (i: number, r: number) => {
  const a = (i / (TICKS - 1)) * Math.PI; // 0 = right: fills right to left
  return [160 + r * Math.cos(a), 160 - r * Math.sin(a)].map((n) => n.toFixed(2));
};

export function InventoryGauge({ data }: { data: Awaited<ReturnType<typeof getInventory>> }) {
  const filled = Math.round((data.available ?? 0) * TICKS);
  const cells = [
    { label: 'القطع بالمخزون', value: num(data.pieces), href: '/products' },
    { label: 'منتجات منخفضة', value: num(data.low), href: '/products?filter=low' },
    { label: 'منتجات نفدت', value: num(data.out), href: '/products?filter=low' },
  ];
  return (
    <section className="card flex flex-col">
      <h2 className="card-title">نظرة على المخزون</h2>
      <div className="relative mx-auto my-auto w-full max-w-xs py-4">
        <svg viewBox="0 0 320 175" className="w-full" aria-hidden="true">
          {Array.from({ length: TICKS }, (_, i) => {
            const [x1, y1] = at(i, 108);
            const [x2, y2] = at(i, 148);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="8" className={i < filled ? 'stroke-ink' : 'stroke-line'} />;
          })}
        </svg>
        <div className="absolute inset-x-0 bottom-4 text-center">
          <p className="text-2xl font-bold text-ink">{data.available === null ? '—' : `${Math.round(data.available * 100)}%`}</p>
          <p className="text-xs text-muted">من المنتجات رصيدها كافي</p>
        </div>
      </div>
      <div className="grid grid-cols-3 rounded-xl bg-soft">
        {cells.map((c) => (
          <Link key={c.label} href={c.href} className="rounded-xl px-2 py-3 text-center hover:bg-line/60 hover:no-underline">
            <span className="block text-xs text-muted">{c.label}</span>
            <span className="block text-base font-bold tabular-nums text-ink">{c.value}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
