import { normalizeArabic } from '@/lib/arabic';
import { RETURNED_STATUSES, type OrderStatus } from '@/lib/constants';
import { fetchAll } from '@/lib/fetch-all';
import { monthRange } from '@/lib/format';
import { remainingToCollect, round2 } from '@/lib/pricing';
import { createClient } from '@/lib/supabase/server';

/** An invoice is a sales order that was not cancelled or refused before shipping. */
export async function getInvoices(month: string, q: string) {
  const db = await createClient();
  const [start, next] = monthRange(month);
  const orders = await fetchAll<any>((a, b) =>
    db.from('orders')
      .select('id,order_number,order_date,order_type,order_status,shipping_offer_type,customer_total_amount,deposit_amount,shipping_customer_paid_amount,customers(full_name,primary_phone)')
      .eq('order_type', 'normal').not('order_status', 'in', '(cancelled,customer_refused)')
      .gte('order_date', start).lt('order_date', next).order('order_date', { ascending: false }).order('id').range(a, b));
  const term = normalizeArabic(q);
  const rows = term
    ? orders.filter((o) => normalizeArabic(`${o.order_number} ${o.customers?.full_name ?? ''} ${o.customers?.primary_phone ?? ''}`).includes(term))
    : orders;
  const returned = (o: any) => RETURNED_STATUSES.includes(o.order_status as OrderStatus);
  const kept = rows.filter((o) => !returned(o));
  return {
    rows,
    total: round2(kept.reduce((s, o) => s + Number(o.customer_total_amount), 0)),
    // Cash still with the customer or the courier: not delivered yet and not returned.
    pending: round2(kept.filter((o) => o.order_status !== 'delivered').reduce((s, o) => s + remainingToCollect(o), 0)),
  };
}

const ORDER_COLUMNS = '*, customers(*, governorates(name))';
const ITEM_COLUMNS = 'id,order_id,quantity,unit_sale_price,discount_amount,products(sku,product_name,variant_name)';

export type Invoice = ReturnType<typeof buildInvoice>;

export async function getInvoice(id: string) {
  const [invoice] = await getInvoicesByIds([id]);
  return invoice ?? null;
}

/** The invoices of the given orders, in the given order. Unknown ids are skipped. */
export async function getInvoicesByIds(ids: string[]): Promise<Invoice[]> {
  if (!ids.length) return [];
  const db = await createClient();
  const [{ data: orders }, items] = await Promise.all([
    db.from('orders').select(ORDER_COLUMNS).in('id', ids),
    fetchAll<any>((a, b) => db.from('order_items').select(ITEM_COLUMNS).in('order_id', ids).order('created_at').order('id').range(a, b)),
  ]);
  const byId = new Map(((orders ?? []) as any[]).map((o) => [o.id as string, o]));
  return ids.filter((id) => byId.has(id)).map((id) => buildInvoice(byId.get(id), items.filter((i) => i.order_id === id)));
}

function buildInvoice(o: any, items: any[]) {
  const lines = items.map((i) => ({
    id: i.id as string,
    sku: i.products?.sku as string | undefined,
    name: [i.products?.product_name, i.products?.variant_name].filter(Boolean).join(' - '),
    quantity: Number(i.quantity),
    price: Number(i.unit_sale_price),
    discount: Number(i.discount_amount),
    total: round2(i.quantity * i.unit_sale_price - i.discount_amount),
  }));
  const gross = round2(lines.reduce((s, l) => s + l.quantity * l.price, 0));
  const discount = round2(lines.reduce((s, l) => s + l.discount, 0));
  const shipping = Number(o.shipping_customer_charge);
  const total = Number(o.customer_total_amount);
  // A return order only collects shipping, so its products are not part of the total.
  const goods = o.order_type === 'return' ? 0 : round2(gross - discount);
  const remaining = remainingToCollect(o);
  return {
    order: o,
    customer: o.customers,
    lines,
    gross,
    discount,
    shipping,
    total,
    /** Anything the figures above do not explain (older or hand-edited orders). Normally zero. */
    other: round2(total - goods - shipping),
    paid: round2(total - remaining),
    remaining,
  };
}
