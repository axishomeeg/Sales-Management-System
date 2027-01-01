import { describe, expect, it } from 'vitest';
import { newStoreOrder, type ChannelContext } from '@/features/channels/new-order';
import type { InboundPayload } from '@/features/channels/types';

const rate = { carrier_id: 'c1', governorate_id: 1, effective_from: null, delivery_base_cost: 50, opening_fee: 0, tax_rate: 0, customer_shipping_price: 60, return_base_cost: 0, exchange_base_cost: 0, pickup_base_cost: 0 };
const context: ChannelContext = {
  products: [{ id: 'p1', sku: 'CH-01', product_name: 'كرسي مكتب', variant_name: null }],
  governorates: [{ id: 1, name: 'القاهرة' }],
  carriers: ['c1'],
  default_carrier: null,
  rates: [rate],
};
const payload: InboundPayload = {
  external_id: 'a1', external_number: 'a1', full_name: 'منى', phone: '+201012345678', governorate: 'القاهرة', city: '', address: 'x', note: '',
  items: [{ sku: 'CH-01', name: '', variant: '', quantity: 2, price: 600 }], total: 1260, shipping: 60, discount: 0, paid: false,
};
const build = (over: Partial<InboundPayload> = {}, ctx = context) => newStoreOrder('easyorders', { ...payload, ...over }, ctx, '2027-01-02');

describe('the webhook adds the order itself', () => {
  it('builds a complete order', () => {
    expect(build().order).toMatchObject({ phone: '01012345678', total: 1260, discount: 0, shipping_customer_charge: 60, shipping_offer_type: 'cod', shipment: { actual_delivery_cost: 50, business_shipping_support: -10 } });
  });

  it('always keeps the total the customer saw', () => {
    expect(build({ total: 1300, shipping: 100 }).order).toMatchObject({ total: 1300, shipping_customer_charge: 100 });
    expect(build({ total: 1160 }).order).toMatchObject({ total: 1160, discount: 100, shipping_customer_charge: 60 });
    expect(build({ total: 1300, shipping: 100 }).order?.notes).toContain('1260');
    expect(build({ total: 1200, shipping: 0 }).order).toMatchObject({ total: 1200, shipping_offer_type: 'free', shipping_customer_charge: 0 });
    expect(build({ paid: true }).order).toMatchObject({ shipping_offer_type: 'prepaid', advance_paid: 1260 });
  });

  it('does not wait for a governorate or a carrier', () => {
    const unknown = build({ governorate: 'مكان تاني' }).order;
    expect(unknown).toMatchObject({ governorate_id: null, area: 'مكان تاني', total: 1260 });
    expect(unknown?.notes).toContain('المحافظة');
    expect(build({}, { ...context, carriers: [] }).order?.shipment).toBeNull();
  });

  it('leaves in the inbox only what cannot be an order', () => {
    expect(build({ phone: '123' }).blockers).toEqual(['phone']);
    expect(build({ items: [{ sku: 'NO', name: 'مجهول', variant: '', quantity: 1, price: 1 }] }).blockers).toEqual(['1 unknown product(s)']);
  });
});
