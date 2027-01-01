import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrderPayload } from '@/features/orders/schema';
import { today } from '@/lib/format';
import { draftFrom, shippingOfferFor, type CatalogProduct } from './draft';
import { channelLabel, type InboundItem } from './types';
import type { Governorate } from '@/lib/types';

export type Inbound = {
  id: string;
  provider: string;
  external_id: string;
  external_number: string | null;
  status: 'pending' | 'imported' | 'ignored';
  full_name: string | null;
  phone: string | null;
  governorate: string | null;
  city: string | null;
  address: string | null;
  note: string | null;
  items: InboundItem[];
  total: number | null;
  shipping: number | null;
  discount: number | null;
  paid: boolean;
  error: string | null;
  order_id: string | null;
  received_at: string;
};

export async function getInbound(db: SupabaseClient, id: string): Promise<Inbound | null> {
  const { data } = await db.from('inbound_orders').select('*').eq('id', id).maybeSingle();
  return (data as Inbound | null) ?? null;
}

/** The note kept on the order, so staff see what the store showed the customer. */
export const inboundNote = (row: Inbound) =>
  [`طلب ${channelLabel(row.provider)} رقم ${row.external_number || row.external_id}`, row.total != null ? `الإجمالي في المتجر: ${row.total}` : '', row.note ?? ''].filter(Boolean).join(' — ');

/** A store order as the order save expects it. Only for orders with nothing left to fix. */
export function inboundPayload(row: Inbound, products: CatalogProduct[], governorates: Governorate[], carrierId: string | null): OrderPayload | { problems: string[] } {
  const draft = draftFrom(row, products, governorates);
  if (draft.problems.length) return { problems: draft.problems };
  return {
    inbound_id: row.id,
    order_date: today(),
    order_type: 'normal',
    source: 'store',
    customer: { phone: draft.phone, full_name: row.full_name, area: row.city, address: row.address },
    governorate_id: draft.governorate_id,
    carrier_id: carrierId,
    items: draft.lines.map((l) => ({ product_id: l.product_id!, quantity: l.quantity, unit_sale_price: l.price })),
    shipping_offer_type: shippingOfferFor(row),
    offer_amount: 0,
    discount: Number(row.discount ?? 0),
    deposit_required: 0,
    deposit_received: 0,
    return_items: [],
    adjustment: 0,
    status: 'new',
    confirmation_calls: 0,
    customer_note: row.note,
    notes: inboundNote(row),
    flex_paid_amount: 0,
  };
}
