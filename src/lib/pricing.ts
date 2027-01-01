// Pure business rules (no I/O) shared by the browser form preview and the server actions.
// They mirror the Axis Home workbook:
//   delivery / exchange cost  = (base price + opening fee) × (1 + tax)
//   return / pickup cost      =  base price × (1 + tax)
//   customer shipping charge  = customer price from the rate table (if set) otherwise the actual carrier cost
import type { OrderType, ShippingOffer } from './constants';
import type { PriceHistory, Product, ShippingRate } from './types';

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type RateLike = Pick<
  ShippingRate,
  | 'carrier_id'
  | 'governorate_id'
  | 'effective_from'
  | 'delivery_base_cost'
  | 'opening_fee'
  | 'tax_rate'
  | 'customer_shipping_price'
  | 'return_base_cost'
  | 'exchange_base_cost'
  | 'pickup_base_cost'
>;

/** Latest rate row of the carrier+governorate whose effective date is on/before the order date. */
export function findRate<T extends RateLike>(rates: T[], carrierId: string | null | undefined, governorateId: number | null | undefined, onDate: string): T | null {
  if (!carrierId || !governorateId) return null;
  let best: T | null = null;
  for (const r of rates) {
    if (r.carrier_id !== carrierId || r.governorate_id !== governorateId) continue;
    const eff = r.effective_from ?? '0000-01-01';
    if (eff > onDate) continue;
    if (!best || eff > (best.effective_from ?? '0000-01-01')) best = r;
  }
  return best;
}

export function rateCosts(rate: RateLike) {
  const t = 1 + Number(rate.tax_rate ?? 0);
  const fee = Number(rate.opening_fee ?? 0);
  return {
    delivery: round2((Number(rate.delivery_base_cost) + fee) * t),
    exchange: round2((Number(rate.exchange_base_cost) + fee) * t),
    pickup: round2(Number(rate.pickup_base_cost) * t),
    returnToSender: round2(Number(rate.return_base_cost) * t),
    customerPrice: round2(Number(rate.customer_shipping_price ?? 0)),
  };
}

export function actualShippingCost(rate: RateLike | null, orderType: OrderType): number {
  if (!rate) return 0;
  const c = rateCosts(rate);
  return orderType === 'exchange' ? c.exchange : orderType === 'return' ? c.pickup : c.delivery;
}

export type ShippingResult = {
  /** What the carrier charges us for this order's main shipment. */
  actual: number;
  /** What the customer bears ("مصاريف الشحن على العميل"). */
  customerCharge: number;
  /** actual − customerCharge: positive = we absorb it, negative = surplus. */
  support: number;
};

export function computeShipping(input: {
  orderType: OrderType;
  offer: ShippingOffer;
  rate: RateLike | null;
  /** Manual amount typed by staff; only used for exchange/return + "partial". */
  manualAmount?: number;
  /** Replaces the table cost when set (exceptional shipping cost). */
  exceptionalCost?: number | null;
}): ShippingResult {
  const actual = input.exceptionalCost != null ? round2(input.exceptionalCost) : actualShippingCost(input.rate, input.orderType);
  let customerCharge: number;
  if (input.offer === 'free') customerCharge = 0;
  else if (input.offer === 'partial' && input.orderType !== 'normal') customerCharge = round2(input.manualAmount ?? 0);
  else if (input.orderType === 'normal' && input.rate && rateCosts(input.rate).customerPrice > 0) customerCharge = rateCosts(input.rate).customerPrice;
  else customerCharge = actual;
  return { actual, customerCharge, support: round2(actual - customerCharge) };
}

export type TotalsInput = {
  orderType: OrderType;
  offer: ShippingOffer;
  itemsGross: number;
  discount: number;
  customerCharge: number;
  deposit: number;
  /** For normal orders + "partial": the amount already paid in advance. */
  partialAmount: number;
};

export function computeTotals(i: TotalsInput) {
  const net = round2(i.itemsGross - i.discount);
  // A refund (return) order only collects the shipping share from the customer.
  const total = i.orderType === 'return' ? round2(i.customerCharge) : round2(net + i.customerCharge);
  const advancePaid =
    i.offer === 'prepaid' ? total : i.offer === 'partial' && i.orderType === 'normal' ? round2(i.partialAmount) : 0;
  const remaining = i.offer === 'prepaid' ? 0 : round2(total - i.deposit - (i.offer === 'partial' && i.orderType === 'normal' ? i.partialAmount : 0));
  return { net, total, advancePaid, remaining };
}

/** Splits an order-level discount across lines pro-rata to their gross value (the last line takes the rounding remainder). */
export function allocateDiscount(lineGross: number[], discount: number): number[] {
  const totalGross = lineGross.reduce((a, b) => a + b, 0);
  if (discount <= 0 || totalGross <= 0) return lineGross.map(() => 0);
  let used = 0;
  return lineGross.map((g, idx) => {
    if (idx === lineGross.length - 1) return round2(discount - used);
    const part = round2((discount * g) / totalGross);
    used += part;
    return part;
  });
}

/** Sale price and purchase cost applicable to a product on a given date (price history first, product row as fallback). */
export function effectivePrice(
  product: Pick<Product, 'id' | 'purchase_cost' | 'base_sale_price' | 'discounted_sale_price'>,
  history: Pick<PriceHistory, 'product_id' | 'effective_from' | 'purchase_cost' | 'base_sale_price' | 'discounted_sale_price'>[],
  onDate: string,
): { price: number; cost: number } {
  let best: (typeof history)[number] | null = null;
  for (const h of history) {
    if (h.product_id !== product.id || h.effective_from > onDate) continue;
    if (!best || h.effective_from > best.effective_from) best = h;
  }
  const src = best ?? product;
  return {
    price: Number(src.discounted_sale_price ?? src.base_sale_price),
    cost: Number(src.purchase_cost ?? 0),
  };
}

/** What is still to be collected from the customer on delivery, from a saved order row. */
export function remainingToCollect(o: {
  order_type: string;
  shipping_offer_type: string | null;
  customer_total_amount: number | string;
  deposit_amount: number | string;
  shipping_customer_paid_amount: number | string;
}): number {
  if (o.shipping_offer_type === 'prepaid') return 0;
  const partial = o.shipping_offer_type === 'partial' && o.order_type === 'normal' ? Number(o.shipping_customer_paid_amount) : 0;
  return round2(Number(o.customer_total_amount) - Number(o.deposit_amount) - partial);
}
