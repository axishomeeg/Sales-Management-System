import { fetchAll } from '@/lib/fetch-all';
import { MONTH_NAMES, currentMonth, today } from '@/lib/format';
import type { createClient } from '@/lib/supabase/server';

type Db = Awaited<ReturnType<typeof createClient>>;

export type Month = {
  month_start: string;
  orders_count: number;
  delivered_count: number;
  cancelled_count: number;
  returned_count: number;
  sales?: number;
  order_profit?: number;
  losses?: number;
  expenses?: number;
  net_profit?: number;
};
export type MonthKey = Exclude<keyof Month, 'month_start'>;

/** Every year that has data, up to next year: nothing to update when a new year starts. */
export async function getYears(db: Db): Promise<number[]> {
  const thisYear = Number(today().slice(0, 4));
  const [firstOrder, firstExpense] = await Promise.all([
    db.from('orders').select('order_date').order('order_date').limit(1),
    db.from('expenses').select('expense_date').order('expense_date').limit(1),
  ]);
  const firstYear = Math.min(thisYear, ...[firstOrder.data?.[0]?.order_date, firstExpense.data?.[0]?.expense_date].filter(Boolean).map((d) => Number(String(d).slice(0, 4))));
  return Array.from({ length: thisYear + 2 - firstYear }, (_, i) => thisYear + 1 - i);
}

/** The year month by month, plus what the "change from last month" figures compare. */
export async function getYear(db: Db, finance: boolean, year: number) {
  const { data } = await db
    .from(finance ? 'v_monthly_summary' : 'v_monthly_counts')
    .select('*')
    .gte('month_start', `${year - 1}-12-01`) // December before, to compare January with
    .lt('month_start', `${year + 1}-01-01`)
    .order('month_start');
  const byStart = new Map(((data ?? []) as Month[]).map((m) => [m.month_start.slice(0, 7), m]));
  const months = MONTH_NAMES.map((name, i) => ({ name, m: byStart.get(`${year}-${String(i + 1).padStart(2, '0')}`) }));

  const [thisYear, thisMonth] = currentMonth().split('-').map(Number);
  /** How many months have started: future months are not drawn as zeros. */
  const elapsed = year < thisYear ? 12 : year === thisYear ? thisMonth : 0;
  const compare = elapsed
    ? {
        label: `${MONTH_NAMES[elapsed - 1]}${year === thisYear ? ' (حتى الآن)' : ''} مقابل ${MONTH_NAMES[(elapsed + 10) % 12]}`,
        cur: months[elapsed - 1].m,
        prev: elapsed === 1 ? byStart.get(`${year - 1}-12`) : months[elapsed - 2].m,
      }
    : null;
  const sum = (k: MonthKey) => months.reduce((a, r) => a + Number(r.m?.[k] ?? 0), 0);
  return { months, elapsed, compare, sum };
}

export type YearData = Awaited<ReturnType<typeof getYear>>;

/** Orders waiting for someone to act, right now (not tied to the chosen year). */
export async function getQueue(db: Db) {
  const count = (status: string) => db.from('orders').select('id', { count: 'exact', head: true }).eq('order_status', status).eq('order_type', 'normal');
  const [fresh, awaiting, confirmed, shipped, inbox] = await Promise.all([
    ...['new', 'awaiting_payment', 'confirmed', 'shipped'].map(count),
    db.from('inbound_orders').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
  ]);
  return { fresh: fresh.count ?? 0, awaiting: awaiting.count ?? 0, confirmed: confirmed.count ?? 0, shipped: shipped.count ?? 0, inbox: inbox.count ?? 0 };
}

export async function getInventory(db: Db) {
  const rows = await fetchAll<{ current_stock: number; low_stock: boolean }>((a, b) =>
    db.from('v_inventory_balances').select('product_id,current_stock,low_stock').order('product_id').range(a, b));
  const out = rows.filter((r) => Number(r.current_stock) <= 0).length;
  const low = rows.filter((r) => r.low_stock).length;
  return {
    products: rows.length,
    pieces: rows.reduce((s, r) => s + Math.max(0, Number(r.current_stock)), 0),
    low, // at or below the minimum, the same count the products page filters
    out,
    available: rows.length ? rows.filter((r) => !r.low_stock && Number(r.current_stock) > 0).length / rows.length : null,
  };
}

export async function getCustomers(db: Db) {
  const count = () => db.from('customers').select('id', { count: 'exact', head: true });
  const [all, fresh] = await Promise.all([count(), count().gte('created_at', `${currentMonth()}-01T00:00:00+02:00`)]);
  return { total: all.count ?? 0, newThisMonth: fresh.count ?? 0 };
}
