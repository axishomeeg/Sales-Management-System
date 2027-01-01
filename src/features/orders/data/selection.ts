// The orders a person ticked, as the print, label and export pages need them.
import type { SupabaseClient } from '@supabase/supabase-js';
import { remainingToCollect } from '@/lib/pricing';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_SELECTION = 100;

/** `ids=a,b` or repeated `ids=a&ids=b`, cleaned and capped. */
export function selectedIds(raw: string | string[] | null | undefined): string[] {
  const list = (Array.isArray(raw) ? raw : [raw ?? '']).flatMap((s) => s.split(','));
  return [...new Set(list.filter((id) => UUID.test(id)))].slice(0, MAX_SELECTION);
}

export async function shippingSheet(db: SupabaseClient, ids: string[]) {
  const [{ data: orders }, { data: items }, { data: shipments }] = await Promise.all([
    db.from('orders').select('id,order_number,order_date,order_type,order_status,source,courier_note,courier_cash,shipping_offer_type,customer_total_amount,deposit_amount,deposit_required,shipping_customer_paid_amount,customers(full_name,primary_phone,secondary_phone,area,address,governorates(name))').in('id', ids),
    db.from('order_items').select('order_id,quantity,products(product_name,variant_name)').in('order_id', ids),
    db.from('shipments').select('order_id,shipment_type,tracking_number,shipping_carriers(name),governorates(name)').in('order_id', ids),
  ]);
  const order = new Map(ids.map((id, i) => [id, i]));
  return ((orders ?? []) as any[])
    .sort((a, b) => order.get(a.id)! - order.get(b.id)!)
    .map((o) => {
      const lines = ((items ?? []) as any[]).filter((i) => i.order_id === o.id);
      const ship = ((shipments ?? []) as any[]).find((s) => s.order_id === o.id && s.shipment_type !== 'return_to_sender');
      return {
        ...o,
        carrier: (ship?.shipping_carriers?.name ?? '') as string,
        tracking: (ship?.tracking_number ?? '') as string,
        governorate: (ship?.governorates?.name ?? o.customers?.governorates?.name ?? '') as string,
        products: lines.map((i) => `${[i.products?.product_name, i.products?.variant_name].filter(Boolean).join(' - ')} × ${Number(i.quantity)}`).join(' + '),
        pieces: lines.reduce((s, i) => s + Number(i.quantity), 0),
      };
    });
}

export type SheetRow = Awaited<ReturnType<typeof shippingSheet>>[number];

/** The cash the courier should bring back for this order. */
export const cashToCollect = (o: SheetRow): number => (o.order_type !== 'normal' && o.courier_cash != null ? Number(o.courier_cash) : remainingToCollect(o as any));
