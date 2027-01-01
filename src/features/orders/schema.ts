import { z } from 'zod';
import { ORDER_STATUS_VALUES } from '@/lib/constants';

const optText = z.string().trim().max(2000).nullish();

export const orderPayloadSchema = z.object({
  id: z.string().uuid().nullish(),
  order_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'تاريخ الطلب غير صحيح'),
  order_type: z.enum(['normal', 'exchange', 'return']),
  original_order_number: z.string().trim().max(40).nullish(),
  source: z.enum(['store', 'whatsapp', 'meta']).nullish(),
  /** The store order (inbox) this new order is made from. */
  inbound_id: z.string().uuid().nullish(),
  customer: z.object({
    phone: z.string().trim().min(1, 'رقم الهاتف مطلوب'),
    full_name: z.string().trim().max(120).nullish(),
    secondary_phone: z.string().trim().max(30).nullish(),
    area: z.string().trim().max(120).nullish(),
    address: z.string().trim().max(500).nullish(),
    district_id: z.string().trim().max(64).nullish(),
  }),
  governorate_id: z.number().int().positive().nullish(),
  carrier_id: z.string().uuid().nullish(),
  tracking_number: z.string().trim().max(80).nullish(),
  items: z
    .array(
      z.object({
        product_id: z.string().uuid('اختر المنتج في كل سطر'),
        quantity: z.number().positive('الكمية يجب أن تكون أكبر من صفر'),
        unit_sale_price: z.number().min(0, 'سعر البيع غير صحيح'),
        line_notes: optText,
      }),
    )
    .max(50),
  shipping_offer_type: z.enum(['cod', 'free', 'partial', 'prepaid']),
  offer_amount: z.number().min(0),
  discount: z.number().min(0),
  /** What the customer is asked to pay in advance (0 = no deposit). */
  deposit_required: z.number().min(0).max(10000000),
  /** New orders only: what was already received when the order was typed. */
  deposit_received: z.number().min(0).max(10000000).default(0),
  deposit_method: z.string().trim().max(60).nullish(),
  adjustment: z.number(),
  adjustment_note: optText,
  status: z.enum(ORDER_STATUS_VALUES),
  /** The status the form was opened with: an untouched status never overwrites a newer one. */
  previous_status: z.enum(ORDER_STATUS_VALUES).nullish(),
  follow_up_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'يوم التأجيل غير صحيح').nullish(),
  confirmation_calls: z.number().int().min(0).max(99),
  customer_rating: z.string().nullish(),
  carrier_delivery_probability: z.number().min(0).max(100).nullish(),
  cs_classification: optText,
  cs_notes: optText,
  customer_note: optText,
  notes: optText,
  courier_note: z.string().trim().max(400).nullish(),
  allow_open: z.boolean().nullish(),
  flex_fee: z.boolean().nullish(),
  original_tracking: z.string().trim().max(40).nullish(),
  courier_cash: z.number().min(-30000).max(30000).nullish(),
  return_description: z.string().trim().max(400).nullish(),
  return_count: z.number().int().min(1).max(1000).nullish(),
  return_reason: z.string().trim().max(400).nullish(),
  /** Exchange: what the customer gives back. */
  return_items: z.array(z.object({ product_id: z.string().uuid('اختر القطعة الراجعة في كل سطر'), quantity: z.number().positive().max(1000) })).max(50).default([]),
  flex_paid: z.boolean().nullish(),
  flex_paid_amount: z.number().min(0).max(100000).default(0),
});

export type OrderPayload = z.infer<typeof orderPayloadSchema>;
export type SaveOrderResult = { ok: true; id: string; orderNumber: string } | { ok?: false; error: string; id?: string };
