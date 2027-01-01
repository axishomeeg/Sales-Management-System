// Presentational helpers (server-safe: no hooks).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ORDER_TYPES, RATINGS, SHIPMENT_STATUSES, statusMeta } from '@/lib/constants';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold text-brand">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-stone-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-stone-400">{hint}</span>}
    </label>
  );
}

export function StatCard({ label, value, tone = 'default', hint }: { label: string; value: ReactNode; tone?: 'default' | 'good' | 'bad' | 'warn'; hint?: string }) {
  const color = tone === 'good' ? 'text-green-700' : tone === 'bad' ? 'text-red-700' : tone === 'warn' ? 'text-orange-600' : 'text-brand';
  return (
    <div className="card">
      <div className="text-xs font-semibold text-stone-500">{label}</div>
      <div className={`mt-1.5 text-2xl font-bold tabular-nums ${color}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-stone-400">{hint}</div>}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const m = statusMeta(status);
  return (
    <span className="badge" style={{ background: m?.color ?? '#eee' }}>
      {m?.label ?? status}
    </span>
  );
}

export function ShipmentStatusBadge({ status }: { status: string }) {
  const m = SHIPMENT_STATUSES.find((s) => s.value === status);
  return (
    <span className="badge" style={{ background: m?.color ?? '#eee' }}>
      {m?.label ?? status}
    </span>
  );
}

export function TypeBadge({ type }: { type: string }) {
  const m = ORDER_TYPES.find((t) => t.value === type);
  if (!m || type === 'normal') return null;
  return (
    <span className="badge" style={{ background: m.color }}>
      {m.label}
    </span>
  );
}

export function RatingBadge({ rating }: { rating: string | null }) {
  const m = RATINGS.find((r) => r.value === rating);
  if (!m) return <span className="text-stone-300">—</span>;
  return (
    <span className="badge" style={{ background: m.color }}>
      {m.label}
    </span>
  );
}

/** Probability / rate cell: red < 50, yellow < 80, green otherwise (same rule as the workbook). */
export function RateCell({ value }: { value: number | string | null | undefined }) {
  if (value === null || value === undefined || value === '') return <span className="text-stone-300">—</span>;
  const v = Number(value);
  const bg = v < 50 ? '#F5CFCF' : v < 80 ? '#FBF0B5' : '#D3EBD5';
  return (
    <span className="badge" style={{ background: bg }}>
      {v.toFixed(0)}%
    </span>
  );
}

export function CallsCell({ calls }: { calls: number }) {
  const bg = calls > 4 ? '#B91C1C' : calls >= 3 ? '#FBEFB8' : 'transparent';
  return (
    <span className="badge" style={{ background: bg, color: calls > 4 ? '#fff' : undefined }}>
      {calls}
    </span>
  );
}

export function Pagination({ page, pageSize, total, basePath, params }: { page: number; pageSize: number; total: number; basePath: string; params: Record<string, string | undefined> }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) sp.set(k, v);
    sp.set('page', String(p));
    return `${basePath}?${sp.toString()}`;
  };
  return (
    <div className="mt-4 flex items-center justify-center gap-3 text-sm">
      {page > 1 && <Link href={href(page - 1)}>السابق</Link>}
      <span className="text-stone-500">
        صفحة {page} من {pages} ({total} سجل)
      </span>
      {page < pages && <Link href={href(page + 1)}>التالي</Link>}
    </div>
  );
}

export function EmptyRow({ cols, text = 'لا توجد بيانات' }: { cols: number; text?: string }) {
  return (
    <tr>
      <td colSpan={cols} className="py-8 text-center text-stone-400">
        {text}
      </td>
    </tr>
  );
}
