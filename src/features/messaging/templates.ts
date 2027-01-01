// Message templates: {خانة} is replaced by the order's data. Pure, used on both server and client.
import { depositDue } from '@/lib/order-flow';
import { remainingToCollect } from '@/lib/pricing';

export const PLACEHOLDERS = ['اسم_العميل', 'رقم_الطلب', 'المنتجات', 'الإجمالي', 'العربون', 'العربون_الناقص', 'المتبقي', 'رقم_التتبع'] as const;

export type TemplateOrder = {
  order_number: string;
  order_type: string;
  shipping_offer_type: string | null;
  customer_total_amount: number | string;
  deposit_amount: number | string;
  deposit_required: number | string;
  shipping_customer_paid_amount: number | string;
  bosta_tracking: string | null;
  items: { name: string; quantity: number }[];
};

const n = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

export function orderVariables(customerName: string | null | undefined, order: TemplateOrder | null): Record<string, string> {
  const vars: Record<string, string> = { اسم_العميل: customerName?.trim() ?? '' };
  if (!order) return vars;
  const required = Number(order.deposit_required);
  const due = depositDue({ deposit_required: required, deposit_amount: Number(order.deposit_amount) });
  return {
    ...vars,
    رقم_الطلب: order.order_number,
    المنتجات: order.items.map((i) => (i.quantity > 1 ? `${i.name} × ${i.quantity}` : i.name)).join('، '),
    الإجمالي: n.format(Number(order.customer_total_amount)),
    // A deposit that does not exist is left as a missing field, not written as 0.
    العربون: required > 0 ? n.format(required) : '',
    العربون_الناقص: due > 0 ? n.format(due) : '',
    المتبقي: n.format(remainingToCollect(order)),
    رقم_التتبع: order.bosta_tracking ?? '',
  };
}

/** The text with what is known filled in, and the fields that are still empty. */
export function fillTemplate(body: string, vars: Record<string, string>): { text: string; missing: string[]; used: Record<string, string> } {
  const missing = new Set<string>();
  const used: Record<string, string> = {};
  const text = body.replace(/\{([^{}\n]{1,40})\}/g, (whole, key: string) => {
    const value = vars[key];
    if (!value) {
      missing.add(key);
      return whole;
    }
    used[key] = value;
    return value;
  });
  return { text, missing: [...missing], used };
}

/** The values in the order their fields appear in the text, for a template with numbered fields. */
export function templateParameters(body: string, vars: Record<string, string>): string[] {
  // WhatsApp refuses new lines and long runs of spaces inside a field.
  return [...body.matchAll(/\{([^{}\n]{1,40})\}/g)].map((m) => (vars[m[1]!] ?? '').replace(/\s+/g, ' ').trim());
}

/** wa.me link with the text ready; the person presses send in their own WhatsApp. */
export const waLink = (phone: string, text?: string) => `https://wa.me/${phone.startsWith('0') ? `2${phone}` : phone}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
