// Hand-written row types matching supabase/migrations/20261224000001_schema.sql.
// (You can replace them with generated types: `npx supabase gen types typescript --project-id <ref>`.)
import type { OrderStatus, OrderType, ShippingOffer, ShipmentStatus, ShipmentType } from './constants';

export type Governorate = { id: number; name: string };
export type Carrier = { id: string; name: string; active: boolean; notes: string | null; return_standalone: boolean };
export type ExpenseCategory = { id: number; name: string; active: boolean; is_ads: boolean };

export type Customer = {
  id: string;
  customer_code: string | null;
  full_name: string | null;
  primary_phone: string;
  secondary_phone: string | null;
  governorate_id: number | null;
  area: string | null;
  address: string | null;
  bosta_district_id: string | null;
  delivery_rating: string | null;
  carrier_delivery_probability: number | null;
  internal_delivery_rate: number | null;
  customer_type: string | null;
  general_notes: string | null;
  first_order_at: string | null;
  last_order_at: string | null;
  created_at: string;
};

export type Product = {
  id: string;
  sku: string;
  product_name: string;
  variant_name: string | null;
  color: string | null;
  model_size: string | null;
  /** Readable only with the finance permission, through v_product_costs / v_price_history_costs. */
  purchase_cost?: number;
  base_sale_price: number;
  discounted_sale_price: number | null;
  opening_stock: number;
  minimum_stock: number;
  active: boolean;
  deduct_stock_on_fulfillment: boolean;
  description: string | null;
  /** Sent to Bosta when the customer may open the parcel. */
  image_url: string | null;
};

export type PriceHistory = {
  id: string;
  product_id: string;
  effective_from: string;
  /** Readable only with the finance permission, through v_product_costs / v_price_history_costs. */
  purchase_cost?: number;
  base_sale_price: number;
  discounted_sale_price: number | null;
  notes: string | null;
};

export type Order = {
  /** The number the online store gave this order, if it came from one. */
  store_ref?: string | null;
  source: import('./constants').OrderSource | null;
  id: string;
  order_number: string;
  order_date: string;
  customer_id: string;
  order_type: OrderType;
  original_order_id: string | null;
  order_status: OrderStatus;
  follow_up_date: string | null;
  shipped_at: string | null;
  customer_service_classification: string | null;
  customer_service_notes: string | null;
  customer_note: string | null;
  confirmation_calls: number;
  internal_delivery_rating: string | null;
  carrier_delivery_probability: number | null;
  shipping_offer_type: ShippingOffer | null;
  shipping_customer_charge: number;
  shipping_customer_paid_amount: number;
  discount_amount: number;
  deposit_amount: number;
  deposit_required: number;
  customer_total_amount: number;
  additional_adjustment: number;
  additional_adjustment_note: string | null;
  inventory_effect_applied: boolean;
  bosta_state: 'sending' | 'sent' | 'unknown' | null;
  bosta_tracking: string | null;
  bosta_claimed_at: string | null;
  bosta_sent_at: string | null;
  courier_note: string | null;
  allow_open: boolean | null;
  flex_fee: boolean | null;
  original_tracking: string | null;
  courier_cash: number | null;
  return_description: string | null;
  return_count: number | null;
  flex_paid: boolean | null;
  flex_paid_amount: number;
  notes: string | null;
  created_at: string;
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_sale_price: number;
  unit_purchase_cost: number;
  discount_amount: number;
  special_price: boolean;
  deduct_stock: boolean;
  line_notes: string | null;
};

export type Shipment = {
  id: string;
  order_id: string;
  carrier_id: string | null;
  tracking_number: string | null;
  shipment_type: ShipmentType;
  shipment_status: ShipmentStatus;
  shipped_at: string | null;
  delivered_at: string | null;
  returned_at: string | null;
  governorate_id: number | null;
  actual_delivery_cost: number;
  actual_return_cost: number;
  actual_exchange_cost: number;
  actual_pickup_cost: number;
  customer_shipping_charge: number;
  business_shipping_support: number;
  exceptional_shipping_cost: number | null;
  rate_snapshot: Record<string, unknown>;
  notes: string | null;
};

export type ShippingRate = {
  id: string;
  carrier_id: string;
  governorate_id: number;
  effective_from: string | null;
  delivery_base_cost: number;
  opening_fee: number;
  tax_rate: number;
  customer_shipping_price: number;
  return_base_cost: number;
  exchange_base_cost: number;
  pickup_base_cost: number;
  notes: string | null;
};

export type Expense = {
  /** Only for advertising expenses. */
  ad_platform: string | null;
  id: string;
  expense_date: string;
  category_id: number | null;
  description: string;
  amount: number;
  payment_method: string | null;
  notes: string | null;
};
