import { describe, expect, it } from 'vitest';
import { allocateDiscount, computeShipping, computeTotals, effectivePrice, findRate, rateCosts, type RateLike } from '@/lib/pricing';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';

const rate = (over: Partial<RateLike> = {}): RateLike => ({
  carrier_id: 'c1',
  governorate_id: 1,
  effective_from: '2027-01-01',
  delivery_base_cost: 87,
  opening_fee: 5,
  tax_rate: 0.14,
  customer_shipping_price: 55,
  return_base_cost: 75,
  exchange_base_cost: 103,
  pickup_base_cost: 98,
  ...over,
});

describe('shipping costs', () => {
  it('adds opening fee and tax for delivery and exchange, tax only for return/pickup', () => {
    const c = rateCosts(rate());
    expect(c.delivery).toBe(104.88); // (87+5)*1.14
    expect(c.exchange).toBe(123.12); // (103+5)*1.14
    expect(c.pickup).toBe(111.72); // 98*1.14
    expect(c.returnToSender).toBe(85.5); // 75*1.14
  });

  it('picks the latest rate effective on the order date', () => {
    const rates = [rate({ effective_from: '2027-01-01', delivery_base_cost: 80 }), rate({ effective_from: '2027-06-01', delivery_base_cost: 90 })];
    expect(findRate(rates, 'c1', 1, '2027-05-31')?.delivery_base_cost).toBe(80);
    expect(findRate(rates, 'c1', 1, '2027-06-01')?.delivery_base_cost).toBe(90);
    expect(findRate(rates, 'c1', 1, '2026-12-31')).toBeNull();
    expect(findRate(rates, 'c1', 2, '2027-06-01')).toBeNull();
  });

  it('charges the customer price from the table, falls back to actual cost, supports free/partial', () => {
    const r = rate();
    expect(computeShipping({ orderType: 'normal', offer: 'cod', rate: r })).toEqual({ actual: 104.88, customerCharge: 55, support: 49.88 });
    expect(computeShipping({ orderType: 'normal', offer: 'free', rate: r })).toEqual({ actual: 104.88, customerCharge: 0, support: 104.88 });
    expect(computeShipping({ orderType: 'normal', offer: 'prepaid', rate: r }).customerCharge).toBe(55);
    expect(computeShipping({ orderType: 'normal', offer: 'cod', rate: rate({ customer_shipping_price: 0 }) }).customerCharge).toBe(104.88);
    // exchange: customer bears the whole carrier cost unless "partial" with a manual share
    expect(computeShipping({ orderType: 'exchange', offer: 'cod', rate: r }).customerCharge).toBe(123.12);
    expect(computeShipping({ orderType: 'exchange', offer: 'partial', rate: r, manualAmount: 30 }).customerCharge).toBe(30);
    expect(computeShipping({ orderType: 'normal', offer: 'cod', rate: r, exceptionalCost: 150 }).actual).toBe(150);
  });
});

describe('order totals', () => {
  it('cod: total = products - discount + shipping; remaining = total - deposit', () => {
    const t = computeTotals({ orderType: 'normal', offer: 'cod', itemsGross: 640, discount: 40, customerCharge: 55, deposit: 100, partialAmount: 0 });
    expect(t).toEqual({ net: 600, total: 655, advancePaid: 0, remaining: 555 });
  });
  it('free shipping: customer pays products only', () => {
    expect(computeTotals({ orderType: 'normal', offer: 'free', itemsGross: 640, discount: 0, customerCharge: 0, deposit: 0, partialAmount: 0 }).total).toBe(640);
  });
  it('prepaid: nothing left to collect', () => {
    const t = computeTotals({ orderType: 'normal', offer: 'prepaid', itemsGross: 640, discount: 0, customerCharge: 55, deposit: 0, partialAmount: 0 });
    expect(t.total).toBe(695);
    expect(t.remaining).toBe(0);
    expect(t.advancePaid).toBe(695);
  });
  it('partial advance on a normal order reduces the amount to collect', () => {
    const t = computeTotals({ orderType: 'normal', offer: 'partial', itemsGross: 640, discount: 0, customerCharge: 55, deposit: 100, partialAmount: 300 });
    expect(t.remaining).toBe(295);
    expect(t.advancePaid).toBe(300);
  });
  it('return (refund) orders only collect the shipping share', () => {
    expect(computeTotals({ orderType: 'return', offer: 'cod', itemsGross: 640, discount: 0, customerCharge: 111.72, deposit: 0, partialAmount: 0 }).total).toBe(111.72);
  });
});

describe('helpers', () => {
  it('allocates the discount pro-rata and sums exactly', () => {
    const parts = allocateDiscount([300, 100, 200], 50);
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(50, 2);
    expect(parts[0]).toBe(25);
    expect(allocateDiscount([100], 0)).toEqual([0]);
  });
  it('uses price history by date', () => {
    const p = { id: 'p', purchase_cost: 100, base_sale_price: 250, discounted_sale_price: null };
    const h = [{ product_id: 'p', effective_from: '2027-07-01', purchase_cost: 120, base_sale_price: 300, discounted_sale_price: 280 }];
    expect(effectivePrice(p, h, '2027-06-30')).toEqual({ price: 250, cost: 100 });
    expect(effectivePrice(p, h, '2027-07-01')).toEqual({ price: 280, cost: 120 });
  });
  it('normalizes Egyptian phone numbers', () => {
    expect(normalizePhone('+20 101-234-5678')).toBe('01012345678');
    expect(normalizePhone('٠١٠١٢٣٤٥٦٧٨')).toBe('01012345678');
    expect(normalizePhone('1012345678')).toBe('01012345678');
    expect(normalizePhone('00201012345678')).toBe('01012345678');
    expect(isValidEgyptianMobile('01012345678')).toBe(true);
    expect(isValidEgyptianMobile('0212345678')).toBe(false);
  });
});
