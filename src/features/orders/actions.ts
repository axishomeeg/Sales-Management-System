'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { allowed, denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { RETURNED_STATUSES, type OrderStatus } from '@/lib/constants';
import { orderPayloadSchema, type OrderPayload, type SaveOrderResult } from '@/features/orders/schema';
import { allocateDiscount, computeShipping, computeTotals, effectivePrice, findRate, round2 } from '@/lib/pricing';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';
import { syncOrderShipments } from '@/features/shipments/data';
import { applyStatus, revalidateOrders, STALE } from '@/features/orders/data/status';
import { trackingOf } from '@/features/orders/data/tracking';
import { flexAnswerSchema, flexColumns, isReturned, type FlexAnswer } from '@/lib/flex';
import { districtInGovernorate } from '@/lib/data/areas';
import { monthRange, today } from '@/lib/format';
import { orderNumberIn } from '@/features/scan/match';
import type { Order, PriceHistory, Product, Shipment, ShippingRate } from '@/lib/types';

export type CustomerLookup = {
  customer: {
    id: string;
    full_name: string | null;
    secondary_phone: string | null;
    governorate_id: number | null;
    area: string | null;
    address: string | null;
    bosta_district_id: string | null;
    delivery_rating: string | null;
    carrier_delivery_probability: number | null;
    internal_delivery_rate: number | null;
  } | null;
  /** Orders of the same phone in the same month as the order date (visual alert only, never blocks saving). */
  sameMonth: { id: string; order_number: string; order_status: string; order_date: string }[];
  stats: { total: number; delivered: number; returned: number };
};

export async function lookupCustomer(phoneInput: string, orderDate: string, excludeOrderId?: string | null): Promise<CustomerLookup> {
  const empty: CustomerLookup = { customer: null, sameMonth: [], stats: { total: 0, delivered: 0, returned: 0 } };
  const phone = normalizePhone(phoneInput);
  if (!isValidEgyptianMobile(phone)) return empty;
  const supabase = await createClient();
  const { data: c } = await supabase
    .from('customers')
    .select('id,full_name,secondary_phone,governorate_id,area,address,bosta_district_id,delivery_rating,carrier_delivery_probability,internal_delivery_rate')
    .eq('primary_phone', phone)
    .maybeSingle();
  if (!c) return empty;
  const { data: orders } = await supabase.from('orders').select('id,order_number,order_status,order_date,order_type').eq('customer_id', c.id).order('order_date');
  const all = (orders ?? []) as { id: string; order_number: string; order_status: OrderStatus; order_date: string; order_type: string }[];
  const normal = all.filter((o) => o.order_type === 'normal' && o.id !== excludeOrderId);
  let sameMonth: CustomerLookup['sameMonth'] = [];
  if (/^\d{4}-\d{2}-\d{2}$/.test(orderDate)) {
    const [from, to] = monthRange(orderDate.slice(0, 7));
    sameMonth = all.filter((o) => o.id !== excludeOrderId && o.order_date >= from && o.order_date < to);
  }
  return {
    customer: c as CustomerLookup['customer'],
    sameMonth,
    stats: {
      total: normal.length,
      delivered: normal.filter((o) => o.order_status === 'delivered').length,
      returned: normal.filter((o) => RETURNED_STATUSES.includes(o.order_status)).length,
    },
  };
}

export type OriginalOrder = {
  id: string;
  order_number: string;
  order_date: string;
  order_status: OrderStatus;
  phone: string;
  full_name: string;
  secondary_phone: string;
  area: string;
  address: string;
  district_id: string;
  governorate_id: string;
  carrier_id: string;
  tracking: string;
  items: { product_id: string; name: string; quantity: number; unit_sale_price: number }[];
  /** Exchanges / returns already opened on this order. */
  previous: { id: string; order_number: string; order_type: string; order_status: string }[];
};

/** The order an exchange or a return is about, found by its number (AX26-12-035, or just 26-12-035). */
export async function lookupOriginal(input: string, excludeId?: string | null): Promise<OriginalOrder | null> {
  if (!(await allowed('orders.view')) && !(await allowed('orders.edit'))) return null;
  const typed = String(input).trim().slice(0, 40);
  const number = orderNumberIn(typed) ?? typed.toUpperCase();
  if (!number) return null;
  const supabase = await createClient();
  const { data: o } = await supabase
    .from('orders')
    .select('id,order_number,order_date,order_status,customers(full_name,primary_phone,secondary_phone,area,address,governorate_id,bosta_district_id)')
    .eq('order_number', number)
    .maybeSingle();
  if (!o || o.id === excludeId) return null;
  const [items, shipments, previous, tracking] = await Promise.all([
    supabase.from('order_items').select('product_id,quantity,unit_sale_price,products(product_name,variant_name)').eq('order_id', o.id).order('created_at'),
    supabase.from('shipments').select('carrier_id,governorate_id').eq('order_id', o.id).neq('shipment_type', 'return_to_sender').order('created_at').limit(1),
    supabase.from('orders').select('id,order_number,order_type,order_status').eq('original_order_id', o.id).order('created_at'),
    trackingOf(supabase, o.id),
  ]);
  const c = (o as any).customers;
  const ship = shipments.data?.[0] as { carrier_id: string | null; governorate_id: number | null } | undefined;
  const governorate = ship?.governorate_id ?? c?.governorate_id ?? null;
  return {
    id: o.id,
    order_number: o.order_number,
    order_date: o.order_date,
    order_status: o.order_status as OrderStatus,
    phone: c?.primary_phone ?? '',
    full_name: c?.full_name ?? '',
    secondary_phone: c?.secondary_phone ?? '',
    area: c?.area ?? '',
    address: c?.address ?? '',
    district_id: governorate === c?.governorate_id ? (c?.bosta_district_id ?? '') : '',
    governorate_id: governorate ? String(governorate) : '',
    carrier_id: ship?.carrier_id ?? '',
    tracking: tracking ?? '',
    items: ((items.data ?? []) as any[]).map((i) => ({
      product_id: i.product_id,
      name: [i.products?.product_name, i.products?.variant_name].filter(Boolean).join(' - '),
      quantity: Number(i.quantity),
      unit_sale_price: Number(i.unit_sale_price),
    })),
    previous: (previous.data ?? []).filter((x) => x.id !== excludeId),
  };
}

export async function saveOrder(raw: unknown): Promise<SaveOrderResult> {
  const no = await denied('orders.edit');
  if (no) return no;
  const parsed = orderPayloadSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue && /[\u0600-\u06FF]/.test(issue.message) ? issue.message : `تحقق من البيانات المُدخلة (${issue?.path.join('.') ?? ''})` };
  }
  const p = parsed.data;
  const supabase = await createClient();
  if (!p.inbound_id || p.id) return writeOrder(supabase, p);

  // A store order becomes one order only: it is taken out of the inbox first, and put back if saving fails.
  const { data: { user } } = await supabase.auth.getUser();
  const claim = await supabase.from('inbound_orders').update({ status: 'imported', handled_by: user?.id ?? null, handled_at: new Date().toISOString(), error: null })
    .eq('id', p.inbound_id).eq('status', 'pending').select('id');
  if (claim.error) return { error: friendlyError(claim.error) };
  if (!claim.data.length) return { error: 'طلب المتجر ده اتضاف أو اتشال من صندوق المتاجر بالفعل' };
  const release = (error: string | null) => supabase.from('inbound_orders').update({ status: 'pending', handled_by: null, handled_at: null, error }).eq('id', p.inbound_id!);
  let result: SaveOrderResult;
  try {
    result = await writeOrder(supabase, p);
  } catch (e) {
    await release(null);
    throw e;
  }
  if (result.id) await supabase.from('inbound_orders').update({ order_id: result.id }).eq('id', p.inbound_id);
  else await release('error' in result ? result.error : null);
  revalidatePath('/orders/inbox');
  return result;
}

async function writeOrder(supabase: Awaited<ReturnType<typeof createClient>>, p: OrderPayload): Promise<SaveOrderResult> {
  const phone = normalizePhone(p.customer.phone);
  if (!isValidEgyptianMobile(phone)) return { error: 'رقم الهاتف غير صحيح (مثال: 01012345678)' };
  if (p.items.length === 0) return { error: 'أضف منتجًا واحدًا على الأقل' };
  if (!p.id && !p.source) return { error: 'اختار مصدر الطلب (الويب سايت / واتساب / ميتا بيزنس)' };
  if (p.status === 'postponed' && !p.follow_up_date) return { error: 'حدد اليوم اللي العميل طلب التأجيل له' };

  // ---- products, price snapshot --------------------------------------------------------------------------------
  const productIds = [...new Set(p.items.map((i) => i.product_id))];
  const [{ data: prodRows }, { data: histRows }] = await Promise.all([
    supabase.from('products').select('id,base_sale_price,discounted_sale_price').in('id', productIds),
    supabase.from('product_price_history').select('product_id,effective_from,base_sale_price,discounted_sale_price').in('product_id', productIds),
  ]);
  const prodMap = new Map(((prodRows ?? []) as Product[]).map((x) => [x.id, x]));
  const history = (histRows ?? []) as PriceHistory[];
  let prevOrder: Order | null = null;
  if (p.id) {
    const { data: o } = await supabase.from('orders').select('*').eq('id', p.id).single();
    if (!o) return { error: 'تعذر قراءة الطلب، حاول مرة أخرى' };
    prevOrder = o as Order;
  }
  // The status was not touched on the form: keep what the order has now (a receipt or a scan may have moved it).
  const status: OrderStatus = prevOrder && p.previous_status === p.status ? prevOrder.order_status : p.status;
  const held = Number(prevOrder?.deposit_amount ?? 0);
  const receivingNow = p.id ? 0 : round2(p.deposit_received);
  const deposit = round2(held + receivingNow);
  const lines = [];
  for (const it of p.items) {
    const prod = prodMap.get(it.product_id);
    if (!prod) return { error: 'أحد المنتجات المختارة غير موجود' };
    const eff = effectivePrice(prod, history, p.order_date);
    lines.push({
      product_id: it.product_id,
      quantity: it.quantity,
      unit_sale_price: it.unit_sale_price,
      special_price: Math.abs(it.unit_sale_price - eff.price) > 0.005,
      gross: round2(it.quantity * it.unit_sale_price),
      line_notes: it.line_notes?.trim() || null,
    });
  }
  const itemsGross = round2(lines.reduce((a, l) => a + l.gross, 0));
  if (p.discount > itemsGross) return { error: 'قيمة الخصم أكبر من إجمالي المنتجات' };

  // ---- shipping and totals (authoritative server-side calculation) ----------------------------------------------
  let rate: ShippingRate | null = null;
  if (p.carrier_id && p.governorate_id) {
    const { data: rateRows } = await supabase.from('shipping_rates').select('*').eq('carrier_id', p.carrier_id).eq('governorate_id', p.governorate_id);
    rate = findRate((rateRows ?? []) as ShippingRate[], p.carrier_id, p.governorate_id, p.order_date);
  }
  let exceptionalCost: number | null = null;
  if (p.id) {
    const { data: ex } = await supabase.from('shipments').select('exceptional_shipping_cost').eq('order_id', p.id).not('exceptional_shipping_cost', 'is', null).limit(1);
    exceptionalCost = ex && ex[0] ? Number(ex[0].exceptional_shipping_cost) : null;
  }
  const ship = computeShipping({ orderType: p.order_type, offer: p.shipping_offer_type, rate, manualAmount: p.offer_amount, exceptionalCost });
  const totals = computeTotals({
    orderType: p.order_type,
    offer: p.shipping_offer_type,
    itemsGross,
    discount: p.discount,
    customerCharge: ship.customerCharge,
    deposit,
    partialAmount: p.offer_amount,
  });
  if (totals.remaining < 0) return { error: 'المدفوع مقدمًا (العربون + المبلغ المدفوع) أكبر من إجمالي المطلوب من العميل' };

  // ---- customer (one record per normalized primary phone) ------------------------------------------------------
  const { data: existing } = await supabase.from('customers').select('id,governorate_id,address').eq('primary_phone', phone).maybeSingle();
  const customerFields: Record<string, unknown> = {};
  if (p.customer.full_name) customerFields.full_name = p.customer.full_name;
  if (p.customer.secondary_phone) customerFields.secondary_phone = normalizePhone(p.customer.secondary_phone) || null;
  if (p.governorate_id) customerFields.governorate_id = p.governorate_id;
  if (p.customer.area) customerFields.area = p.customer.area;
  if (p.customer.address) customerFields.address = p.customer.address;
  if (p.customer_rating) customerFields.delivery_rating = p.customer_rating;
  if (p.carrier_delivery_probability != null) customerFields.carrier_delivery_probability = p.carrier_delivery_probability;
  if (p.customer.district_id && p.governorate_id) {
    const districtName = await districtInGovernorate(supabase, p.customer.district_id, p.governorate_id);
    if (!districtName) return { error: 'منطقة بوسطة المختارة مش تابعة للمحافظة' };
    customerFields.bosta_district_id = p.customer.district_id;
    if (!p.customer.area) customerFields.area = districtName;
  } else if (
    // No district chosen: drop the old one if it was cleared, or if it can no longer be right.
    p.id ||
    (existing && ((p.governorate_id && p.governorate_id !== existing.governorate_id) || (p.customer.address && p.customer.address !== existing.address)))
  ) {
    customerFields.bosta_district_id = null;
  }
  let customerId: string;
  if (existing) {
    customerId = existing.id;
    if (Object.keys(customerFields).length) {
      const { error } = await supabase.from('customers').update(customerFields).eq('id', customerId);
      if (error) return { error: friendlyError(error) };
    }
  } else {
    const { data: created, error } = await supabase.from('customers').insert({ primary_phone: phone, ...customerFields }).select('id').single();
    if (error) return { error: friendlyError(error) };
    customerId = created.id;
  }

  // ---- original order link (refund / exchange) -------------------------------------------------------------------
  let originalOrderId: string | null = null;
  const origNo = p.original_order_number?.trim();
  if (origNo) {
    const { data: orig } = await supabase.from('orders').select('id').ilike('order_number', origNo).maybeSingle();
    if (!orig) return { error: `رقم الطلب الأصلي (${origNo}) غير موجود` };
    originalOrderId = orig.id;
  }

  // Shipping costs are rebuilt only when something that affects them changed, so manual shipment edits survive.
  let shippingChanged = true;
  if (prevOrder) {
    const { data: sh } = await supabase.from('shipments').select('*').eq('order_id', prevOrder.id).neq('shipment_type', 'return_to_sender').limit(1);
    const s = sh?.[0] as Shipment | undefined;
    shippingChanged =
      !s ||
      s.carrier_id !== (p.carrier_id ?? null) ||
      s.governorate_id !== (p.governorate_id ?? null) ||
      prevOrder.order_date !== p.order_date ||
      prevOrder.order_type !== p.order_type ||
      prevOrder.shipping_offer_type !== p.shipping_offer_type ||
      (p.shipping_offer_type === 'partial' &&
        Number(p.order_type === 'normal' ? prevOrder.shipping_customer_paid_amount : prevOrder.shipping_customer_charge) !== p.offer_amount) ||
      RETURNED_STATUSES.includes(prevOrder.order_status) !== RETURNED_STATUSES.includes(status) ||
      Number(s.actual_delivery_cost) + Number(s.actual_exchange_cost) + Number(s.actual_pickup_cost) + Number(s.actual_return_cost) === 0;
  }

  // An exchange / return carries the first shipment's AWB; take it from the original order when not typed.
  let originalTracking = p.order_type === 'normal' ? null : p.original_tracking?.trim() || null;
  if (p.order_type !== 'normal' && !originalTracking && originalOrderId) originalTracking = await trackingOf(supabase, originalOrderId);

  // A normal order that comes back must say whether the customer paid the FlexShip fee.
  let flex = { flex_paid: null as boolean | null, flex_paid_amount: 0 };
  if (p.order_type === 'normal' && isReturned(status)) {
    if (p.flex_paid != null) {
      const answer = flexAnswerSchema.safeParse({ paid: p.flex_paid, amount: p.flex_paid_amount });
      if (!answer.success) return { error: answer.error.issues[0]?.message ?? 'راجع إجابة فليكس شيب' };
      flex = flexColumns(answer.data);
    } else if (!prevOrder || !isReturned(prevOrder.order_status) || prevOrder.flex_paid != null) {
      return { error: 'سجّل الأول: العميل دفع رسوم فليكس شيب ولا لأ؟' };
    }
  }

  // ---- order row ----------------------------------------------------------------------------------------------------
  const orderRow = {
    order_date: p.order_date,
    customer_id: customerId,
    order_type: p.order_type,
    original_order_id: originalOrderId,
    order_status: status,
    follow_up_date: status === 'postponed' ? p.follow_up_date : null,
    customer_service_classification: p.cs_classification || null,
    customer_service_notes: p.cs_notes || null,
    customer_note: p.customer_note || null,
    confirmation_calls: p.confirmation_calls,
    internal_delivery_rating: p.customer_rating || null,
    carrier_delivery_probability: p.carrier_delivery_probability ?? null,
    shipping_offer_type: p.shipping_offer_type,
    shipping_customer_charge: ship.customerCharge,
    shipping_customer_paid_amount: totals.advancePaid,
    discount_amount: p.discount,
    deposit_required: Math.max(p.deposit_required, receivingNow),
    customer_total_amount: totals.total,
    additional_adjustment: p.adjustment,
    additional_adjustment_note: p.adjustment_note || null,
    courier_note: p.courier_note || null,
    allow_open: p.allow_open ?? null,
    flex_fee: p.flex_fee ?? null,
    original_tracking: originalTracking,
    courier_cash: p.order_type === 'normal' ? null : p.courier_cash ?? null,
    return_description: p.order_type === 'exchange' ? p.return_description || null : null,
    return_count: p.order_type === 'exchange' ? p.return_count ?? null : null,
    ...(p.order_type === 'normal' ? {} : { return_reason: p.return_reason || null }),
    ...flex,
    notes: p.notes || null,
    // Left out when the screen didn't send it, so an edit never blanks a source set elsewhere.
    ...(p.source !== undefined ? { source: p.source } : {}),
  };
  let orderId = p.id ?? '';
  let orderNumber = '';
  if (p.id) {
    const { data, error } = await supabase.from('orders').update(orderRow).eq('id', p.id).select('id,order_number').single();
    if (error) return { error: friendlyError(error) };
    orderId = data.id;
    orderNumber = data.order_number;
  } else {
    const { data, error } = await supabase.from('orders').insert(orderRow).select('id,order_number').single();
    if (error) return { error: friendlyError(error) };
    orderId = data.id;
    orderNumber = data.order_number;
  }

  // ---- items (price/cost snapshot; the order-level discount is spread over the lines so reports stay correct) ----
  const disc = allocateDiscount(lines.map((l) => l.gross), p.discount);
  const { error: itemErr } = await supabase.rpc('replace_order_items', {
    p_order: orderId,
    // Costs are filled by the database; unchanged date = keep the costs already stored on this order.
    p_keep_cost: prevOrder?.order_date === p.order_date,
    p_items: lines.map(({ gross: _gross, ...l }, i) => ({ ...l, discount_amount: disc[i] })),
  });
  if (itemErr) {
    // A brand-new order without lines is useless and would be duplicated on retry: remove it.
    if (!p.id) await supabase.from('orders').delete().eq('id', orderId);
    return { error: friendlyError(itemErr) };
  }

  // ---- exchange: what comes back, and money received with a new order --------------------------------------------
  if (p.order_type === 'exchange' || prevOrder?.order_type === 'exchange') {
    const { error } = await supabase.rpc('set_return_items', { p_order: orderId, p_items: p.order_type === 'exchange' ? p.return_items : [] });
    if (error) return { error: `تم حفظ الطلب ${orderNumber} لكن تعذر حفظ القطع الراجعة: ${friendlyError(error)}`, id: orderId };
  }
  if (receivingNow > 0) {
    const { error } = await supabase.rpc('record_deposit', { p_order: orderId, p_kind: 'received', p_amount: receivingNow, p_date: today(), p_method: p.deposit_method || null });
    if (error) return { error: `تم حفظ الطلب ${orderNumber} لكن تعذر تسجيل العربون: ${friendlyError(error)}`, id: orderId };
  }

  // ---- shipments + stock -----------------------------------------------------------------------------------------
  const syncErr = await syncOrderShipments(supabase, orderId, {
    recalcCosts: shippingChanged,
    carrierId: p.carrier_id ?? null,
    governorateId: p.governorate_id ?? null,
    trackingNumber: p.tracking_number?.trim() || null,
  });
  // The order exists now: hand back its id so the form opens it instead of creating a second copy.
  if (syncErr) return { error: `تم حفظ الطلب ${orderNumber} لكن تعذر تحديث الشحنة: ${syncErr}`, id: orderId };

  revalidatePath('/orders');
  revalidatePath('/shipments');
  revalidatePath('/');
  return { ok: true, id: orderId, orderNumber };
}

export async function setOrderStatus(orderId: string, status: string, followUpDate?: string, flex?: FlexAnswer, note?: string): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية لتغيير حالة الطلب' };
  const parsed = orderPayloadSchema.shape.status.safeParse(status);
  if (!parsed.success) return { error: 'حالة غير صحيحة' };
  const date = orderPayloadSchema.shape.follow_up_date.safeParse(followUpDate || null);
  if (!date.success) return { error: 'يوم التأجيل غير صحيح' };
  if (parsed.data === 'postponed' && !date.data) return { error: 'حدد اليوم اللي العميل طلب التأجيل له' };
  let flexFields = {};
  if (flex && isReturned(parsed.data)) {
    const answer = flexAnswerSchema.safeParse(flex);
    if (!answer.success) return { error: answer.error.issues[0]?.message ?? 'راجع إجابة فليكس شيب' };
    flexFields = flexColumns(answer.data);
  }
  const reason = String(note ?? '').trim().slice(0, 500);
  return applyStatus(await createClient(), orderId, parsed.data, { follow_up_date: parsed.data === 'postponed' ? date.data : null, ...flexFields, ...(reason ? { status_note: reason } : {}) });
}

export type QuickAnswer = 'confirm' | 'refuse' | 'postpone' | 'no_answer';

/**
 * One-tap result of a customer-service call. `expected` is the status the person was looking at:
 * if a colleague changed the order in the meantime nothing is overwritten.
 */
export async function answerCall(orderId: string, answer: QuickAnswer, expected: 'new' | 'postponed', followUpDate?: string): Promise<FormState> {
  const no = await denied('orders.edit');
  if (no) return no;
  if (expected !== 'new' && expected !== 'postponed') return { error: 'حالة غير صحيحة' };
  if (answer === 'confirm') return applyStatus(await createClient(), orderId, 'confirmed', { customer_service_classification: 'العميل أكد الطلب', follow_up_date: null }, expected);
  if (answer === 'refuse') return applyStatus(await createClient(), orderId, 'customer_refused', { customer_service_classification: 'العميل طلب إلغاء الطلب', follow_up_date: null }, expected);
  if (answer === 'postpone') {
    const date = orderPayloadSchema.shape.follow_up_date.safeParse(followUpDate || null);
    if (!date.success || !date.data) return { error: 'حدد اليوم اللي العميل طلب التأجيل له' };
    if (date.data < today()) return { error: 'يوم التأجيل عدّى بالفعل، اختر يوم من النهارده' };
    return applyStatus(await createClient(), orderId, 'postponed', { customer_service_classification: 'العميل طلب تأجيل الطلب', follow_up_date: date.data }, expected);
  }
  if (answer !== 'no_answer') return { error: 'إجراء غير معروف' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('orders').select('confirmation_calls,order_status').eq('id', orderId).single();
  if (!cur || cur.order_status !== expected) return { error: STALE };
  const { error } = await supabase
    .from('orders')
    .update({ confirmation_calls: Math.min(99, Number(cur.confirmation_calls) + 1), customer_service_classification: 'العميل لا يرد على المكالمات' })
    .eq('id', orderId);
  if (error) return { error: friendlyError(error) };
  revalidateOrders();
  return { ok: true };
}

export async function deleteOrder(orderId: string): Promise<FormState> {
  const no = await denied('orders.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('orders').delete().eq('id', orderId);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/orders');
  revalidatePath('/');
  redirect('/orders');
}
