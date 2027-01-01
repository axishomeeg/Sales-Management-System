import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { draftFrom, holdReason, matchGovernorate, matchProduct, shippingOfferFor } from '@/features/channels/draft';
import { normalizeStoreOrder } from '@/features/channels/normalize';
import { verifyStore } from '@/features/channels/verify';

const governorates = ['القاهرة', 'الجيزة', 'الشرقية', 'كفر الشيخ', 'الإسكندرية'].map((name, i) => ({ id: i + 1, name })) as never;
const products = [
  { id: 'p1', sku: 'CH-01', product_name: 'كرسي مكتب', variant_name: 'أسود' },
  { id: 'p2', sku: null, product_name: 'ترابيزة قهوة', variant_name: null },
  { id: 'p3', sku: 'X', product_name: 'رف', variant_name: null },
  { id: 'p4', sku: 'x', product_name: 'رف كبير', variant_name: null },
];

describe('store orders', () => {
  it('reads an EasyOrders order', () => {
    const order = normalizeStoreOrder('easyorders', {
      id: 'a1b2c3d4-9999', full_name: 'منى علي', phone: '+201012345678', government: 'القاهرة', address: 'شارع ٩', payment_method: 'cod',
      shipping_cost: 60, total_cost: 1260,
      cart_items: [{ price: 600, quantity: 2, product: { name: 'كرسي مكتب', sku: 'CH-01' }, variant: { variation_props: [{ variation: 'اللون', variation_prop: 'أسود' }] } }],
    });
    expect(order).toMatchObject({ external_id: 'a1b2c3d4-9999', external_number: 'a1b2c3d4', governorate: 'القاهرة', total: 1260, paid: false });
    expect(order?.items).toEqual([{ sku: 'CH-01', name: 'كرسي مكتب', variant: 'أسود', quantity: 2, price: 600 }]);
  });

  it('reads a Shopify order and ignores other topics', () => {
    const body = {
      id: 5551234, name: '#1001', financial_status: 'paid', total_price: '950.00', total_discounts: '50.00', shipping_lines: [{ price: '60.00' }],
      shipping_address: { name: 'Ahmed Samir', phone: '010 1234 5678', address1: '12 St', city: 'Zagazig', province: 'Al Sharqia' },
      line_items: [{ sku: '', title: 'ترابيزة قهوة', variant_title: 'Default Title', quantity: 1, price: '940.00' }],
    };
    expect(normalizeStoreOrder('shopify', body, 'orders/create')).toMatchObject({ external_id: '5551234', external_number: '#1001', shipping: 60, discount: 50, paid: true });
    expect(normalizeStoreOrder('shopify', body, 'orders/updated')).toBeNull();
    expect(normalizeStoreOrder('easyorders', { event_type: 'order-status-update', order_id: 'x', new_status: 'paid' })).toBeNull();
  });

  it('matches products by code, then by name, and never guesses', () => {
    expect(matchProduct({ sku: 'ch-01', name: 'اسم تاني', variant: '' }, products)).toBe('p1');
    expect(matchProduct({ sku: '', name: 'كرسى مكتب', variant: 'اسود' }, products)).toBe('p1');
    expect(matchProduct({ sku: '', name: 'ترابيزه قهوه', variant: '' }, products)).toBe('p2');
    expect(matchProduct({ sku: 'x', name: 'حاجة', variant: '' }, products)).toBeNull(); // two products share the code
    expect(matchProduct({ sku: '', name: 'كرسي', variant: '' }, products)).toBeNull();
  });

  it('matches governorates in Arabic and in store English', () => {
    expect(matchGovernorate('Al Sharqia', governorates)).toBe(3);
    expect(matchGovernorate('Kafr el-Sheikh', governorates)).toBe(4);
    expect(matchGovernorate('الاسكندريه', governorates)).toBe(5);
    expect(matchGovernorate('6th of October', governorates)).toBe(2);
    expect(matchGovernorate('نيويورك', governorates)).toBeNull();
  });

  it('lists what still needs a person', () => {
    const ready = draftFrom({ full_name: 'م', phone: '+20 101 234 5678', governorate: 'Cairo', city: '', items: [{ sku: 'CH-01', name: '', variant: '', quantity: 1, price: 1 }] }, products, governorates);
    expect(ready).toMatchObject({ phone: '01012345678', governorate_id: 1, problems: [] });
    const broken = draftFrom({ full_name: null, phone: '123', governorate: '', city: '', items: [{ sku: '', name: 'مجهول', variant: '', quantity: 1, price: 1 }] }, products, governorates);
    expect(broken.problems).toHaveLength(3);
  });

  it('accepts only messages proved to come from the store', () => {
    const body = '{"id":1}';
    const secret = 'shhh-secret-1234';
    const good = createHmac('sha256', secret).update(body).digest('base64');
    expect(verifyStore('shopify', new Headers({ 'x-shopify-hmac-sha256': good }), body, secret)).toBe(true);
    expect(verifyStore('shopify', new Headers({ 'x-shopify-hmac-sha256': good }), '{"id":2}', secret)).toBe(false);
    expect(verifyStore('shopify', new Headers(), body, secret)).toBe(false);
    expect(verifyStore('easyorders', new Headers({ secret }), body, secret)).toBe(true);
    expect(verifyStore('easyorders', new Headers({ secret: 'wrong' }), body, secret)).toBe(false);
    expect(verifyStore('easyorders', new Headers({ secret: '' }), body, '')).toBe(false);
  });
});

describe('adding store orders by themselves', () => {
  const rate = { carrier_id: 'c1', governorate_id: 1, effective_from: null, delivery_base_cost: 50, opening_fee: 0, tax_rate: 0, customer_shipping_price: 60, return_base_cost: 0, exchange_base_cost: 0, pickup_base_cost: 0 };
  const draft = { governorate_id: 1, lines: [{ quantity: 2, price: 600 }] };
  const opts = { carrierId: 'c1', rates: [rate], today: '2027-01-01' };
  const row = { total: 1260, shipping: 60, discount: 0, paid: false };

  it('lets through an order whose total is the one the customer saw', () => {
    expect(holdReason(row, draft, opts)).toBeNull();
    expect(holdReason({ ...row, total: '1260.00' }, draft, opts)).toBeNull();
    expect(holdReason({ total: 1150, shipping: 60, discount: 110, paid: false }, draft, opts)).toBeNull();
  });

  it('charges no shipping when the store showed it as free', () => {
    expect(shippingOfferFor({ paid: false, shipping: 0 })).toBe('free');
    expect(shippingOfferFor({ paid: false, shipping: null })).toBe('cod');
    expect(shippingOfferFor({ paid: true, shipping: 0 })).toBe('prepaid');
    expect(holdReason({ total: 1200, shipping: 0, discount: 0, paid: false }, draft, opts)).toBeNull();
  });

  it('holds what a person has to look at', () => {
    expect(holdReason({ ...row, total: 1300 }, draft, opts)).toContain('1260');
    expect(holdReason(row, draft, { ...opts, rates: [] })).toContain('1200');
    expect(holdReason(row, draft, { ...opts, carrierId: null })).toContain('شركة الشحن');
    expect(holdReason(row, draft, { ...opts, duplicateOf: 'AH-7' })).toContain('AH-7');
  });
});
