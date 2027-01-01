'use server';
// The same change on many orders at once. Each order is checked on its own, so one problem never stops the rest.
import type { SupabaseClient } from '@supabase/supabase-js';
import { applyStatus, revalidateOrders } from '@/features/orders/data/status';
import { BULK_STATUSES } from '@/features/orders/bulk';
import { syncOrderShipments } from '@/features/shipments/data';
import { allowed } from '@/lib/auth';
import { ORDER_SOURCES, type OrderStatus } from '@/lib/constants';
import { friendlyError } from '@/lib/form';
import { computeShipping, computeTotals, findRate, round2 } from '@/lib/pricing';
import { createClient } from '@/lib/supabase/server';
import type { ShippingRate } from '@/lib/types';

export type BulkResult = { id: string; orderNumber: string; ok: boolean; message: string };
export type BulkResponse = { error: string } | { results: BulkResult[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The screen sends long selections in small groups, so a request never hits the server time limit. */
const PER_CALL = 20;
const valid = (ids: unknown): ids is string[] => Array.isArray(ids) && ids.length > 0 && ids.length <= PER_CALL && ids.every((id) => typeof id === 'string' && UUID.test(id));

/** Finished orders are changed one at a time, from the order itself. */
const LOCKED: OrderStatus[] = ['delivered', 'returned', 'return_to_sender'];

export async function bulkSetStatus(ids: string[], status: string): Promise<BulkResponse> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية لتغيير حالة الطلب' };
  if (!valid(ids) || !(BULK_STATUSES as string[]).includes(status)) return { error: 'اختيار غير صحيح' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('orders').select('id,order_number,order_status').in('id', ids);
  if (error) return { error: friendlyError(error) };
  const results: BulkResult[] = [];
  for (const o of (data ?? []) as { id: string; order_number: string; order_status: OrderStatus }[]) {
    const push = (ok: boolean, message: string) => results.push({ id: o.id, orderNumber: o.order_number, ok, message });
    if (o.order_status === status) push(true, 'متسجل كده من قبل');
    else if (LOCKED.includes(o.order_status)) push(false, 'طلب متسلّم أو مرتجع: غيّره من صفحة الطلب');
    else {
      const res = await applyStatus(supabase, o.id, status as OrderStatus, { follow_up_date: null, status_note: 'تغيير جماعي' }, o.order_status);
      if (res && 'error' in res && res.error) push(false, res.error);
      else push(true, 'اتغيرت');
    }
  }
  revalidateOrders();
  return { results };
}

export async function bulkSetSource(ids: string[], source: string): Promise<BulkResponse> {
  if (!(await allowed('orders.edit'))) return { error: 'ليس لديك صلاحية لتعديل الطلبات' };
  if (!valid(ids) || !ORDER_SOURCES.some((s) => s.value === source)) return { error: 'اختيار غير صحيح' };
  const { data, error } = await (await createClient()).from('orders').update({ source }).in('id', ids).select('id,order_number');
  if (error) return { error: friendlyError(error) };
  revalidateOrders();
  return { results: (data ?? []).map((o) => ({ id: o.id, orderNumber: o.order_number, ok: true, message: 'اتحدد المصدر' })) };
}

export async function bulkSetCarrier(ids: string[], carrierId: string): Promise<BulkResponse> {
  if (!(await allowed('orders.edit'))) return { error: 'ليس لديك صلاحية لتعديل الطلبات' };
  if (!valid(ids) || !UUID.test(carrierId)) return { error: 'اختيار غير صحيح' };
  const supabase = await createClient();
  const results: BulkResult[] = [];
  for (const id of ids) results.push(await setCarrier(supabase, id, carrierId));
  revalidateOrders();
  return { results };
}

/**
 * A price the customer already agreed to is never changed: only the company and our cost move.
 * An order that had no company yet gets the customer's shipping price now.
 */
async function setCarrier(supabase: SupabaseClient, id: string, carrierId: string): Promise<BulkResult> {
  const [{ data: order }, { data: shipments }, { data: items }] = await Promise.all([
    supabase.from('orders').select('order_number,order_status,order_type,order_date,shipping_offer_type,shipping_customer_charge,shipping_customer_paid_amount,discount_amount,deposit_amount,bosta_state,customers(governorate_id)').eq('id', id).maybeSingle(),
    supabase.from('shipments').select('carrier_id,governorate_id,shipment_type,exceptional_shipping_cost').eq('order_id', id).neq('shipment_type', 'return_to_sender').limit(1),
    supabase.from('order_items').select('quantity,unit_sale_price').eq('order_id', id),
  ]);
  const o = order as any;
  const result = (ok: boolean, message: string) => ({ id, orderNumber: (o?.order_number as string) ?? '—', ok, message });
  if (!o) return result(false, 'الطلب غير موجود');
  if (o.bosta_state) return result(false, 'اتبعت لبوسطة بالفعل');
  if (!['new', 'confirmed', 'awaiting_payment', 'preparing', 'postponed'].includes(o.order_status)) return result(false, 'الطلب خرج للشحن أو اتقفل');
  const shipment = (shipments ?? [])[0] as { carrier_id: string | null; governorate_id: number | null; exceptional_shipping_cost: number | null } | undefined;
  if (shipment?.carrier_id === carrierId) return result(true, 'متحدد كده من قبل');
  const governorateId: number | null = shipment?.governorate_id ?? o.customers?.governorate_id ?? null;
  if (!governorateId) return result(false, 'من غير محافظة');
  const { data: rates } = await supabase.from('shipping_rates').select('*').eq('carrier_id', carrierId).eq('governorate_id', governorateId);
  const rate = findRate((rates ?? []) as ShippingRate[], carrierId, governorateId, o.order_date);
  if (!rate) return result(false, 'مفيش سعر للشركة دي في المحافظة دي');

  let charge = Number(o.shipping_customer_charge);
  const priced = Boolean(shipment?.carrier_id) || charge > 0;
  if (!priced) {
    const offer = o.shipping_offer_type ?? 'cod';
    const ship = computeShipping({ orderType: o.order_type, offer, rate, manualAmount: charge, exceptionalCost: shipment?.exceptional_shipping_cost ?? null });
    charge = ship.customerCharge;
    const gross = round2(((items ?? []) as any[]).reduce((s, i) => s + Number(i.quantity) * Number(i.unit_sale_price), 0));
    const totals = computeTotals({
      orderType: o.order_type, offer, itemsGross: gross, discount: Number(o.discount_amount), customerCharge: charge,
      deposit: Number(o.deposit_amount), partialAmount: Number(o.shipping_customer_paid_amount),
    });
    const { error } = await supabase.from('orders').update({ shipping_customer_charge: charge, shipping_customer_paid_amount: totals.advancePaid, customer_total_amount: totals.total }).eq('id', id);
    if (error) return result(false, friendlyError(error));
  }
  const failed = await syncOrderShipments(supabase, id, { recalcCosts: true, carrierId, governorateId });
  if (failed) return result(false, failed);
  // The shipment row carries the same customer price as the order.
  const { data: row } = await supabase.from('shipments').select('id,actual_delivery_cost,actual_exchange_cost,actual_pickup_cost').eq('order_id', id).neq('shipment_type', 'return_to_sender').limit(1).maybeSingle();
  if (row) {
    const actual = Number(row.actual_delivery_cost) + Number(row.actual_exchange_cost) + Number(row.actual_pickup_cost);
    const { error } = await supabase.from('shipments').update({ customer_shipping_charge: charge, business_shipping_support: round2(actual - charge) }).eq('id', row.id);
    if (error) return result(false, friendlyError(error));
  }
  return result(true, priced ? 'اتغيرت الشركة (سعر العميل زي ما هو)' : 'اتحددت الشركة واتحسب الشحن');
}
