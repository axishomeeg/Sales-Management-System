'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { allowed, denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { numOr0, numOrNull, str } from '@/lib/formdata';
import { orderStatusFromShipment, syncOrderShipments } from '@/features/shipments/data';
import { round2 } from '@/lib/pricing';
import { flexAnswerSchema, flexColumns, isReturned, needsFlexAnswer } from '@/lib/flex';
import { RETURNED_STATUSES, SHIPMENT_STATUSES, SHIPMENT_TYPES, type OrderStatus, OrderType, ShipmentStatus } from '@/lib/constants';

const toTs = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toISOString() : null);

export async function updateShipment(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('shipments.edit');
  if (no) return no;
  const supabase = await createClient();
  const { data: cur, error: curErr } = await supabase.from('shipments').select('*').eq('id', id).single();
  if (curErr || !cur) return { error: 'الشحنة غير موجودة' };

  const type = (str(fd, 'shipment_type') ?? cur.shipment_type) as string;
  const status = (str(fd, 'shipment_status') ?? 'pending') as ShipmentStatus;
  if (!SHIPMENT_TYPES.some((t) => t.value === type) || !SHIPMENT_STATUSES.some((s) => s.value === status)) return { error: 'بيانات الشحنة غير صحيحة' };
  // Without the finance permission the cost fields are not on the form: keep what is stored.
  const finance = await allowed('finance');
  const exceptional = finance ? numOrNull(fd, 'exceptional_shipping_cost') : cur.exceptional_shipping_cost;
  const costs = !finance ? {
    actual_delivery_cost: Number(cur.actual_delivery_cost),
    actual_exchange_cost: Number(cur.actual_exchange_cost),
    actual_pickup_cost: Number(cur.actual_pickup_cost),
    actual_return_cost: Number(cur.actual_return_cost),
  } : {
    actual_delivery_cost: numOr0(fd, 'actual_delivery_cost'),
    actual_exchange_cost: numOr0(fd, 'actual_exchange_cost'),
    actual_pickup_cost: numOr0(fd, 'actual_pickup_cost'),
    actual_return_cost: numOr0(fd, 'actual_return_cost'),
  };
  // An exceptional cost replaces the table price of the main leg of this shipment.
  if (finance && exceptional !== null) {
    if (type === 'delivery') costs.actual_delivery_cost = exceptional;
    else if (type === 'exchange') costs.actual_exchange_cost = exceptional;
    else if (type === 'return_pickup') costs.actual_pickup_cost = exceptional;
    else if (type === 'return_to_sender') costs.actual_return_cost = exceptional;
  }
  // The order follows the shipment. A normal parcel coming back needs the FlexShip answer before anything is saved.
  const { data: order } = await supabase.from('orders').select('order_status,order_type,flex_paid').eq('id', cur.order_id).single();
  const next = order && cur.shipment_type !== 'return_to_sender' ? orderStatusFromShipment(status, order.order_type as OrderType) : null;
  // The goods are counted back in only when the parcel itself is scanned.
  if (next === 'returned' && order && order.order_status !== 'returned') return { error: '«مرتجع» بتتسجل من «مسح البوليصة ← استلام المرتجعات» لما المنتج يوصل' };
  const paid = str(fd, 'flex_paid');
  let flexFields = {};
  if (order && order.order_type === 'normal' && paid && isReturned(next ?? order.order_status)) {
    const answer = flexAnswerSchema.safeParse({ paid: paid === 'yes', amount: numOr0(fd, 'flex_paid_amount') });
    if (!answer.success) return { error: answer.error.issues[0]?.message ?? 'راجع إجابة فليكس شيب' };
    flexFields = flexColumns(answer.data);
  } else if (order && next && needsFlexAnswer(order, next) && !isReturned(order.order_status)) {
    return { error: 'سجّل الأول: العميل دفع رسوم فليكس شيب ولا لأ؟' };
  }

  const charge = numOr0(fd, 'customer_shipping_charge');
  const total = costs.actual_delivery_cost + costs.actual_exchange_cost + costs.actual_pickup_cost + costs.actual_return_cost;
  const { error } = await supabase
    .from('shipments')
    .update({
      carrier_id: str(fd, 'carrier_id'),
      governorate_id: numOrNull(fd, 'governorate_id'),
      shipment_type: type,
      shipment_status: status,
      tracking_number: str(fd, 'tracking_number'),
      shipped_at: toTs(str(fd, 'shipped_at')),
      delivered_at: toTs(str(fd, 'delivered_at')),
      returned_at: toTs(str(fd, 'returned_at')),
      exceptional_shipping_cost: exceptional,
      customer_shipping_charge: charge,
      business_shipping_support: round2(total - charge),
      notes: str(fd, 'notes'),
      ...costs,
    })
    .eq('id', id);
  if (error) return { error: friendlyError(error) };

  if (order && next && next !== (order.order_status as OrderStatus)) {
    const { error: oErr } = await supabase.from('orders').update({ order_status: next, status_note: 'من صفحة الشحنة', ...flexFields }).eq('id', cur.order_id);
    if (oErr) return { error: friendlyError(oErr) };
    const syncErr = await syncOrderShipments(supabase, cur.order_id, {
      // Leaving "returned" restores the table costs; entering it applies the carrier's return policy.
      recalcCosts: order.order_status !== next && RETURNED_STATUSES.includes(order.order_status as OrderStatus),
      applyReturnPolicy: RETURNED_STATUSES.includes(next),
    });
    if (syncErr) return { error: syncErr };
  } else if (Object.keys(flexFields).length) {
    const { error: oErr } = await supabase.from('orders').update(flexFields).eq('id', cur.order_id);
    if (oErr) return { error: friendlyError(oErr) };
  }
  revalidatePath('/shipments');
  revalidatePath(`/shipments/${id}`);
  revalidatePath('/orders');
  revalidatePath('/');
  return { ok: true };
}

/** Recalculates carrier cost, customer charge and support from the rate table valid on the order date. */
export async function recalcShipment(id: string): Promise<FormState> {
  const no = await denied('shipments.edit');
  if (no) return no;
  const supabase = await createClient();
  const { data: cur } = await supabase.from('shipments').select('order_id').eq('id', id).single();
  if (!cur) return { error: 'الشحنة غير موجودة' };
  const err = await syncOrderShipments(supabase, cur.order_id, { recalcCosts: true });
  if (err) return { error: err };
  revalidatePath('/shipments');
  revalidatePath(`/shipments/${id}`);
  revalidatePath('/orders');
  return { ok: true };
}

export async function deleteShipment(id: string): Promise<FormState> {
  const no = await denied('shipments.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('shipments').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/shipments');
  redirect('/shipments');
}
