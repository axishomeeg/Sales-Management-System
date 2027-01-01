// The waiting store orders with what each still needs: used by the inbox screen and by automatic adding.
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { fetchAll } from '@/lib/fetch-all';
import { today } from '@/lib/format';
import { getIntegration } from '@/lib/integrations';
import type { RateLike } from '@/lib/pricing';
import type { Inbound } from './data';
import { draftFrom, holdReason, type CatalogProduct } from './draft';

const OPEN_STATUSES = ['new', 'confirmed', 'awaiting_payment', 'postponed', 'preparing'];
const DUPLICATE_WINDOW_MS = 48 * 60 * 60 * 1000;

/** Phone → number of an order of that person that is still open and recent. */
async function openOrdersByPhone(db: SupabaseClient, phones: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  if (!phones.length) return found;
  const { data: customers } = await db.from('customers').select('id,primary_phone').in('primary_phone', phones);
  if (!customers?.length) return found;
  const phoneOf = new Map(customers.map((c) => [c.id as string, c.primary_phone as string]));
  const { data: orders } = await db
    .from('orders')
    .select('order_number,customer_id')
    .in('customer_id', [...phoneOf.keys()])
    .in('order_status', OPEN_STATUSES)
    .gte('created_at', new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString());
  for (const o of orders ?? []) found.set(phoneOf.get(o.customer_id as string)!, o.order_number as string);
  return found;
}

export async function reviewInbound(db: SupabaseClient, rows: Inbound[]) {
  const [products, governorates, carriers, bosta, rates] = await Promise.all([
    fetchAll<CatalogProduct>((a, b) => db.from('products').select('id,sku,product_name,variant_name').eq('active', true).order('id').range(a, b)),
    getGovernorates(),
    getCarriers(true),
    getIntegration(db, 'bosta'),
    fetchAll<RateLike>((a, b) => db.from('shipping_rates').select('*').order('id').range(a, b)),
  ]);
  const carrierId = carriers.length === 1 ? carriers[0]!.id : carriers.find((c) => c.id === bosta.config.carrier_id)?.id ?? null;
  const drafts = rows.map((row) => ({ row, draft: draftFrom(row, products, governorates) }));
  const open = await openOrdersByPhone(db, [...new Set(drafts.filter((d) => d.row.status === 'pending' && d.draft.phone).map((d) => d.draft.phone))]);
  const day = today();
  const reviewed = drafts.map(({ row, draft }) => ({
    row,
    draft,
    hold: row.status === 'pending' && !draft.problems.length ? holdReason(row, draft, { carrierId, rates, today: day, duplicateOf: open.get(draft.phone) }) : null,
  }));
  return { reviewed, products, governorates, carrierId };
}
