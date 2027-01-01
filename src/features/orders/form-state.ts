// Plain (non-client) module: server pages call emptyOrderForm() directly.
// It must NOT live in components/OrderForm.tsx ('use client'): functions exported from a client module
// become opaque references on the server and calling them throws "... is not a function".
import type { OrderSource, OrderStatus, OrderType, ShippingOffer } from '@/lib/constants';
import { today } from '@/lib/format';

export type OrderLineState = { product_id: string; quantity: string; unit_sale_price: string; line_notes: string; touched: boolean };
export type OrderFormState = {
  id?: string;
  /** Set when the form was filled from a store order. */
  inbound_id?: string;
  order_date: string;
  source: '' | OrderSource;
  order_type: OrderType;
  original_order_number: string;
  phone: string;
  full_name: string;
  secondary_phone: string;
  area: string;
  address: string;
  district_id: string;
  governorate_id: string;
  carrier_id: string;
  tracking_number: string;
  items: OrderLineState[];
  shipping_offer_type: ShippingOffer;
  offer_amount: string;
  discount: string;
  deposit_required: string;
  deposit_received: string;
  deposit_method: string;
  /** Already received (read only here; changed from the deposit panel). */
  deposit_held: number;
  adjustment: string;
  adjustment_note: string;
  status: OrderStatus;
  follow_up_date: string;
  confirmation_calls: string;
  customer_rating: string;
  carrier_delivery_probability: string;
  cs_classification: string;
  cs_notes: string;
  customer_note: string;
  notes: string;
  courier_note: string;
  /** '' = follow the default in settings. */
  allow_open: '' | 'yes' | 'no';
  flex_fee: '' | 'yes' | 'no';
  original_tracking: string;
  courier_cash: string;
  return_description: string;
  return_count: string;
  return_reason: string;
  return_items: { product_id: string; quantity: string }[];
  flex_paid: '' | 'yes' | 'no';
  flex_paid_amount: string;
};

export const emptyOrderForm = (): OrderFormState => ({
  order_date: today(),
  source: '',
  order_type: 'normal',
  original_order_number: '',
  phone: '',
  full_name: '',
  secondary_phone: '',
  area: '',
  address: '',
  district_id: '',
  governorate_id: '',
  carrier_id: '',
  tracking_number: '',
  items: [{ product_id: '', quantity: '1', unit_sale_price: '', line_notes: '', touched: false }],
  shipping_offer_type: 'cod',
  offer_amount: '',
  discount: '',
  deposit_required: '',
  deposit_received: '',
  deposit_method: '',
  deposit_held: 0,
  adjustment: '',
  adjustment_note: '',
  status: 'new',
  follow_up_date: '',
  confirmation_calls: '0',
  customer_rating: '',
  carrier_delivery_probability: '',
  cs_classification: '',
  cs_notes: '',
  customer_note: '',
  notes: '',
  courier_note: '',
  allow_open: '',
  flex_fee: '',
  original_tracking: '',
  courier_cash: '',
  return_description: '',
  return_count: '',
  return_reason: '',
  return_items: [],
  flex_paid: '',
  flex_paid_amount: '',
});
