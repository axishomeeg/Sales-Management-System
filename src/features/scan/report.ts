// What passed the scanner on one day, and what left without passing it.
import { cashToCollect, shippingSheet, type SheetRow } from '@/features/orders/data/selection';
import type { ScanMode } from '@/features/scan/match';
import { fetchAll } from '@/lib/fetch-all';
import { cairoDate } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

type Event = { id: string; order_id: string | null; order_number: string; action: ScanMode; code: string | null; user_id: string | null; user_name: string | null; scanned_at: string };
export type ScanRow = Event & { order: SheetRow | null; cash: number };

const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** A window wide enough to hold the whole Cairo day in summer and winter time; rows are then filtered by date. */
function around(date: string): [string, string] {
  const day = Date.parse(`${date}T00:00:00Z`);
  return [new Date(day - 86_400_000).toISOString(), new Date(day + 2 * 86_400_000).toISOString()];
}

export async function getScanDay(date: string) {
  const db = await createClient();
  const [from, to] = around(date);
  const [events, shipped] = await Promise.all([
    fetchAll<Event>((a, b) =>
      db.from('scan_events').select('id,order_id,order_number,action,code,user_id,user_name,scanned_at').gte('scanned_at', from).lt('scanned_at', to).order('scanned_at').order('id').range(a, b)),
    fetchAll<{ id: string; order_number: string; shipped_at: string; order_type: string }>((a, b) =>
      db.from('orders').select('id,order_number,shipped_at,order_type').gte('shipped_at', from).lt('shipped_at', to).order('shipped_at').order('id').range(a, b)),
  ]);
  const today = events.filter((e) => cairoDate(e.scanned_at) === date);
  const left = shipped.filter((o) => cairoDate(o.shipped_at) === date && o.order_type !== 'return');

  // "Without a scan" means never scanned out, on this day or any other.
  const scannedOut = new Set<string>();
  for (const group of chunks(left.map((o) => o.id), 100)) {
    const { data, error } = await db.from('scan_events').select('order_id').eq('action', 'ship').in('order_id', group);
    if (error) throw error;
    for (const e of data ?? []) scannedOut.add(e.order_id as string);
  }

  const orderIds = [...new Set(today.map((e) => e.order_id).filter((id): id is string => Boolean(id)))];
  const details = new Map<string, SheetRow>();
  for (const group of chunks(orderIds, 100)) for (const o of await shippingSheet(db, group)) details.set(o.id, o);
  const rows: ScanRow[] = today.map((e) => {
    const order = (e.order_id && details.get(e.order_id)) || null;
    return { ...e, order, cash: order && e.action === 'ship' ? cashToCollect(order) : 0 };
  });
  return { rows, unscanned: left.filter((o) => !scannedOut.has(o.id)) };
}
