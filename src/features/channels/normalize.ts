// Reads what each store sends. Unknown fields are ignored; a message that is not a new order gives null.
import { z } from 'zod';
import type { ChannelProvider, InboundPayload } from './types';

const text = z.union([z.string(), z.number()]).nullish().transform((v) => String(v ?? '').trim());
const amount = z.union([z.string(), z.number()]).nullish().transform((v) => {
  const n = Number(v ?? NaN);
  return Number.isFinite(n) && n >= 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
});
/** At least one piece; a store never sends half a chair. */
const count = z.union([z.string(), z.number()]).nullish().transform((v) => Math.min(1000, Math.max(1, Math.round(Number(v ?? 1) || 1))));

const easyOrder = z.object({
  id: text,
  full_name: text,
  phone: text,
  government: text,
  address: text,
  payment_method: text,
  cost: amount,
  shipping_cost: amount,
  total_cost: amount,
  cart_items: z
    .array(
      z.object({
        price: amount,
        quantity: count,
        // An odd product block must not lose the whole order: it just arrives without that detail.
        product: z.object({ name: text, sku: text, taager_code: text }).nullish().catch(null),
        variant: z
          .object({ sku: text, taager_code: text, variation_props: z.array(z.object({ variation: text, variation_prop: text })).nullish() })
          .nullish()
          .catch(null),
      }),
    )
    .min(1)
    .max(50),
});

function fromEasyOrders(body: unknown): InboundPayload | null {
  const parsed = easyOrder.safeParse(body);
  if (!parsed.success || !parsed.data.id) return null;
  const o = parsed.data;
  return {
    external_id: o.id,
    external_number: o.id.slice(0, 8),
    full_name: o.full_name,
    phone: o.phone,
    governorate: o.government,
    city: '',
    address: o.address,
    note: '',
    items: o.cart_items.map((i) => ({
      sku: i.variant?.sku || i.variant?.taager_code || i.product?.sku || i.product?.taager_code || '',
      name: i.product?.name ?? '',
      variant: (i.variant?.variation_props ?? []).map((p) => p.variation_prop).filter(Boolean).join(' / '),
      quantity: i.quantity,
      price: i.price ?? 0,
    })),
    total: o.total_cost,
    shipping: o.shipping_cost,
    discount: 0,
    // Only a payment method that clearly means "paid online" counts; anything else is collected on delivery.
    paid: /^(card|credit|visa|wallet|online|fawry|paymob|kashier)/i.test(o.payment_method),
  };
}

const address = z.object({ name: text, phone: text, address1: text, address2: text, city: text, province: text }).partial().nullish();
const shopifyOrder = z.object({
  id: text,
  name: text,
  phone: text,
  note: text,
  financial_status: text,
  total_price: amount,
  total_discounts: amount,
  shipping_lines: z.array(z.object({ price: amount })).nullish(),
  shipping_address: address,
  billing_address: address,
  customer: z.object({ phone: text, first_name: text, last_name: text }).partial().nullish(),
  line_items: z.array(z.object({ sku: text, title: text, variant_title: text, quantity: count, price: amount })).min(1).max(100),
});

function fromShopify(body: unknown, topic: string): InboundPayload | null {
  if (topic && topic !== 'orders/create') return null;
  const parsed = shopifyOrder.safeParse(body);
  if (!parsed.success || !parsed.data.id) return null;
  const o = parsed.data;
  const to = o.shipping_address ?? o.billing_address;
  return {
    external_id: o.id,
    external_number: o.name ?? '',
    full_name: to?.name || [o.customer?.first_name, o.customer?.last_name].filter(Boolean).join(' '),
    phone: to?.phone || o.phone || o.customer?.phone || '',
    governorate: to?.province ?? '',
    city: to?.city ?? '',
    address: [to?.address1, to?.address2].filter(Boolean).join('، '),
    note: o.note,
    items: o.line_items.map((i) => ({ sku: i.sku, name: i.title, variant: i.variant_title === 'Default Title' ? '' : i.variant_title, quantity: i.quantity, price: i.price ?? 0 })),
    total: o.total_price,
    shipping: o.shipping_lines?.reduce((s, l) => s + (l.price ?? 0), 0) ?? null,
    discount: o.total_discounts ?? 0,
    paid: o.financial_status === 'paid',
  };
}

export const normalizeStoreOrder = (provider: ChannelProvider, body: unknown, topic = ''): InboundPayload | null =>
  provider === 'shopify' ? fromShopify(body, topic) : fromEasyOrders(body);

/** For the server log: which fields stopped a message being read as an order. Field names only. */
export function unreadableFields(provider: ChannelProvider, body: unknown): string {
  const event = (body as { event_type?: unknown } | null)?.event_type;
  if (typeof event === 'string') return `event ${event.slice(0, 40)}`;
  const parsed = (provider === 'shopify' ? shopifyOrder : easyOrder).safeParse(body);
  if (!parsed.success) return parsed.error.issues.slice(0, 6).map((i) => i.path.join('.') || 'body').join(', ');
  return parsed.data.id ? 'other topic' : 'id';
}
