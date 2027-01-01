// What the reports share. Each report asks the database only for the columns it draws.
import type { ReactNode } from 'react';
import { KpiCard } from '@/features/dashboard/components/KpiCard';
import type { IconName } from '@/components/ui/Icon';
import { fetchAll } from '@/lib/fetch-all';
import { pct } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export type Filter = { from: string; to: string; carrier?: string };
export type O = any;
export const delivered = (o: O) => o.order_status === 'delivered';
export const returned = (o: O) => ['returned', 'return_to_sender'].includes(o.order_status) || (o.order_type === 'return' && delivered(o));
export const lost = (o: O) => ['cancelled', 'customer_refused'].includes(o.order_status);
export const shipped = (o: O) => !!o.shipped_at || ['shipped', 'delivered', 'returned', 'return_to_sender'].includes(o.order_status);
export const confirmed = (o: O) => !!o.confirmed_at || shipped(o) || ['confirmed', 'awaiting_payment', 'preparing'].includes(o.order_status);
export const value = (i: any) => i.quantity * i.unit_sale_price - i.discount_amount;
export const sales = (list: O[]) => list.filter((o) => delivered(o) && o.order_type === 'normal').flatMap((o) => o.order_items).reduce((s, i) => s + value(i), 0);
export const rate = (a: number, b: number) => (b ? pct((a / b) * 100) : '—');
/** Delivered out of the parcels that have a final answer: the ones still on the road don't count either way. */
export const received = (list: O[]) => {
  const d = list.filter(delivered).length;
  const done = d + list.filter(returned).length;
  return { done, share: done ? d / done : null, text: rate(d, done) };
};
export const sum = (list: any[], k: string) => list.reduce((s, r) => s + Number(r[k] ?? 0), 0);
export function group<T>(list: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>();
  list.forEach((x) => {
    const k = key(x);
    const g = m.get(k);
    if (g) g.push(x);
    else m.set(k, [x]);
  });
  return [...m].sort((a, b) => b[1].length - a[1].length);
}

export function Table({ title, head, rows }: { title?: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <section>
      {title && <h2 className="card-title mb-2">{title}</h2>}
      <div className="table-wrap"><table className="table">
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>) : <tr><td colSpan={head.length}>لا توجد بيانات في هذه الفترة</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}

export const Kpis = ({ items }: { items: { icon: IconName; label: string; value: ReactNode; negative?: boolean }[] }) => (
  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{items.map((i) => <KpiCard key={i.label} {...i} />)}</div>
);

export type Db = Awaited<ReturnType<typeof createClient>>;

/** The period's orders with exactly the columns asked for. */
export const loadOrders = (db: Db, f: Filter, columns: string) =>
  fetchAll<O>((a, b) => db.from('orders').select(`id,order_type,order_status,${columns}`).gte('order_date', f.from).lte('order_date', f.to).order('id').range(a, b));

/** All rows of a table inside the report period. */
export const inPeriod = (db: Db, f: Filter, table: string, cols: string, col: string, key = 'id') =>
  fetchAll<any>((a, b) => db.from(table).select(cols).gte(col, f.from).lte(col, f.to).order(key).range(a, b));

export const ITEMS = 'order_items(quantity,unit_sale_price,discount_amount)';
export const PRODUCT_ITEMS = 'order_items(quantity,unit_sale_price,discount_amount,products(id,product_name,variant_name))';

export const bonusValue = async (db: Db) => Number((await db.from('analytics_settings').select('bonus_per_order').maybeSingle()).data?.bonus_per_order ?? 0);

export const productName = (p: any) => [p?.product_name, p?.variant_name].filter(Boolean).join(' - ') || 'منتج';
