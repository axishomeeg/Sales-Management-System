'use client';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { MONTH_NAMES, money0, num } from '@/lib/format';

export type Series = { label: string; values: number[] };
const QUARTERS = ['الربع الأول', 'الربع الثاني', 'الربع الثالث', 'الربع الرابع'];
const HEIGHT = 290;
const PAD = { top: 12, bottom: 30, axis: 62, end: 14 };

/** Smooth path that never overshoots the data (monotone cubic). */
function smooth(pts: [number, number][]) {
  if (pts.length < 2) return '';
  const slope = pts.slice(1).map((p, i) => (p[1] - pts[i][1]) / (p[0] - pts[i][0]));
  const tan = pts.map((_, i) => {
    const a = slope[i - 1] ?? slope[i];
    const b = slope[i] ?? slope[i - 1];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return pts.slice(1).reduce((d, p, i) => {
    const h = (p[0] - pts[i][0]) / 3;
    return `${d}C${pts[i][0] + h},${pts[i][1] + tan[i] * h} ${p[0] - h},${p[1] - tan[i + 1] * h} ${p[0]},${p[1]}`;
  }, `M${pts[0][0]},${pts[0][1]}`);
}

function niceTicks(min: number, max: number) {
  const span = max - min || 1;
  const pow = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => span / s <= 4.5)!;
  const ticks: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step - 1e-9; v += step) ticks.push(v);
  return ticks;
}

/** Year chart: a main series (filled) and a secondary one. Time runs right to left, like the rest of the page. */
export function TrendChart({ series, unit }: { series: [Series, Series]; unit: 'money' | 'count' }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [quarterly, setQuarterly] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const fold = (v: number[]) => (quarterly ? QUARTERS.map((_, q) => v.slice(q * 3, q * 3 + 3)).filter((c) => c.length).map((c) => c.reduce((a, b) => a + b, 0)) : v);
  const data = series.map((s) => ({ ...s, values: fold(s.values) }));
  const labels = quarterly ? QUARTERS : MONTH_NAMES;
  const fmt = unit === 'money' ? money0 : num;
  const compact = (n: number) => (Math.abs(n) >= 1000 ? `${+(n / 1000).toFixed(1)} ألف` : num(n));

  const all = data.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(1, ...all));
  const [lo, hi] = [ticks[0], ticks[ticks.length - 1]];
  const plot = Math.max(0, width - PAD.axis - PAD.end);
  const step = plot / (labels.length - 1);
  const x = (i: number) => width - PAD.axis - i * step;
  const y = (v: number) => PAD.top + ((hi - v) / (hi - lo)) * (HEIGHT - PAD.top - PAD.bottom);
  const points = data.map((s) => s.values.map((v, i): [number, number] => [x(i), y(v)]));
  const count = data[0].values.length;
  const every = width < 620 && !quarterly ? 2 : 1;

  const move = (e: PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const i = Math.round((width - PAD.axis - px) / step);
    setHover(Math.max(0, Math.min(count - 1, i)));
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <ul className="flex gap-4 text-sm text-muted">
          <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-ink" />{series[0].label}</li>
          <li className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm bg-series" />{series[1].label}</li>
        </ul>
        <div className="flex rounded-lg border border-line p-0.5 text-xs font-semibold" role="group" aria-label="طريقة العرض">
          {[false, true].map((q) => (
            <button key={String(q)} type="button" aria-pressed={quarterly === q} onClick={() => { setQuarterly(q); setHover(null); }}
              className={`rounded-md px-3 py-1 ${quarterly === q ? 'bg-soft text-ink' : 'text-muted'}`}>
              {q ? 'ربع سنوي' : 'شهري'}
            </button>
          ))}
        </div>
      </div>
      <div ref={box} dir="ltr" className="relative" style={{ height: HEIGHT }}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} className="touch-pan-y text-ink" onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}
            role="img" aria-label={`${series[0].label} و${series[1].label}؛ الأرقام كاملة في جدول التقرير الشهري بالأسفل`}>
            <defs>
              <linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor="currentColor" stopOpacity="0.14" />
                <stop offset="1" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.end} x2={width - PAD.axis} y1={y(t)} y2={y(t)} className="stroke-line" strokeDasharray={t === 0 ? undefined : '3 4'} />
                <text x={width - 4} y={y(t) + 4} textAnchor="start" direction="rtl" className="fill-muted text-[11px]">{compact(t)}</text>
              </g>
            ))}
            {labels.map((l, i) => i % every === 0 && (
              <text key={l} x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? 'end' : i === labels.length - 1 ? 'start' : 'middle'} className="fill-muted text-[11px]">{l}</text>
            ))}
            {count > 1 && <path d={`${smooth(points[0])}L${x(count - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#trend-fill)" />}
            <path d={smooth(points[1])} fill="none" className="stroke-series" strokeWidth="2" />
            <path d={smooth(points[0])} fill="none" className="stroke-ink" strokeWidth="2.25" />
            {count === 1 && points.map((p, s) => <circle key={s} cx={p[0][0]} cy={p[0][1]} r="4" className={s ? 'fill-series' : 'fill-ink'} />)}
            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} className="stroke-muted" />
                {points.map((p, s) => <circle key={s} cx={p[hover][0]} cy={p[hover][1]} r="4.5" className={`${s ? 'fill-series' : 'fill-ink'} stroke-surface`} strokeWidth="2" />)}
              </g>
            )}
          </svg>
        )}
        {hover !== null && (
          <div dir="rtl" className="pointer-events-none absolute top-2 z-10 min-w-44 rounded-xl border border-line bg-surface p-3 text-xs shadow-lg"
            style={x(hover) > width / 2 ? { right: width - x(hover) + 12 } : { left: x(hover) + 12 }}>
            <p className="mb-1 font-bold text-ink">{labels[hover]}</p>
            {data.map((s, i) => (
              <p key={s.label} className="flex items-center justify-between gap-4 text-muted">
                <span className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-sm ${i ? 'bg-series' : 'bg-ink'}`} />{s.label}</span>
                <b className="tabular-nums text-ink">{fmt(s.values[hover])}</b>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
