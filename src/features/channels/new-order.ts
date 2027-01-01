// A store order, ready to be saved as a «new» order by the webhook itself. Pure: no reading or writing.
import { allocateDiscount, computeShipping, computeTotals, findRate, rateCosts, round2, type RateLike } from '@/lib/pricing';
import type { Governorate } from '@/lib/types';
import { draftFrom, shippingOfferFor, type CatalogProduct } from './draft';
import { channelLabel, type ChannelProvider, type InboundPayload } from './types';

/** What `channel_context` returns. */
export type ChannelContext = {
  products: CatalogProduct[];
  governorates: Governorate[];
  carriers: string[];
  default_carrier: string | null;
  rates: RateLike[];
};

/**
 * Only two things stop an order: a line whose product is unknown, and a mobile that is not a mobile.
 * Everything else that looks doubtful is saved and written on the order for whoever confirms it.
 * The total is always the store's total: it is the amount the customer saw and the courier will collect.
 */
export function newStoreOrder(provider: ChannelProvider, payload: InboundPayload, context: ChannelContext, today: string) {
  const draft = draftFrom(payload, context.products, context.governorates);
  const blockers: string[] = [];
  if (!/^01[0125]\d{8}$/.test(draft.phone)) blockers.push('phone');
  const unknown = draft.lines.filter((l) => !l.product_id).length;
  if (unknown || !draft.lines.length) blockers.push(`${unknown} unknown product(s)`);
  if (blockers.length) return { blockers };

  const carrierId = context.carriers.length === 1 ? context.carriers[0]! : context.carriers.find((c) => c === context.default_carrier) ?? null;
  const rate = findRate(context.rates, carrierId, draft.governorate_id, today);
  let offer: 'cod' | 'free' | 'prepaid' = shippingOfferFor(payload);
  const table = computeShipping({ orderType: 'normal', offer, rate });

  const gross = draft.lines.map((l) => round2(l.quantity * l.price));
  const itemsGross = round2(gross.reduce((a, b) => a + b, 0));
  let discount = Math.min(payload.discount, itemsGross);
  let charge = offer === 'free' ? 0 : payload.shipping ?? table.customerCharge;
  if (payload.total != null) {
    // A coupon shows up only as a smaller total, an extra fee only as a bigger one.
    discount = Math.min(itemsGross, Math.max(0, round2(itemsGross + (payload.shipping ?? table.customerCharge) - payload.total)));
    charge = round2(payload.total - (itemsGross - discount));
  }
  if (offer === 'free' && charge > 0) offer = 'cod';
  const total = round2(itemsGross - discount + charge);

  const byTable = computeTotals({ orderType: 'normal', offer, itemsGross, discount, customerCharge: table.customerCharge, deposit: 0, partialAmount: 0 }).total;
  const notes = [
    `طلب ${channelLabel(provider)} رقم ${payload.external_number || payload.external_id}`,
    payload.total != null ? `الإجمالي في المتجر: ${payload.total}` : '',
    !draft.governorate_id ? `راجع: المحافظة مش معروفة («${payload.governorate || payload.city || 'فاضية'}»)` : '',
    !carrierId ? 'راجع: شركة الشحن مش محددة' : '',
    draft.governorate_id && carrierId && Math.abs(byTable - total) > 0.5 ? `راجع: الإجمالي حسب جدول الشحن ${byTable} والمحفوظ ${total}` : '',
  ];
  const discounts = allocateDiscount(gross, discount);

  return {
    order: {
      phone: draft.phone,
      governorate_id: draft.governorate_id,
      area: payload.city || (draft.governorate_id ? '' : payload.governorate),
      shipping_offer_type: offer,
      shipping_customer_charge: charge,
      advance_paid: offer === 'prepaid' ? total : 0,
      discount,
      total,
      notes: notes.filter(Boolean).join(' — '),
      items: draft.lines.map((l, i) => ({ product_id: l.product_id!, quantity: l.quantity, unit_sale_price: l.price, discount_amount: discounts[i]! })),
      shipment: carrierId
        ? {
            carrier_id: carrierId,
            actual_delivery_cost: table.actual,
            customer_shipping_charge: charge,
            business_shipping_support: round2(table.actual - charge),
            rate_snapshot: rate ? { ...rate, computed: rateCosts(rate) } : {},
          }
        : null,
    },
  };
}
