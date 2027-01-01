'use server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { allowed } from '@/lib/auth';
import { createDelivery, NEEDS_IMAGES, uploadPackageImage, type CreateResult } from '@/lib/bosta/client';
import { BOSTA_MAX_IMAGES, buildDelivery, OPEN_PACKAGE_IMAGE, type Line, type SendInput } from '@/lib/bosta/payload';
import { syncOrderShipments } from '@/features/shipments/data';
import { trackingOf } from '@/features/orders/data/tracking';
import { friendlyError, type FormState } from '@/lib/form';
import { getIntegration, readKey } from '@/lib/integrations';
import { remainingToCollect } from '@/lib/pricing';
import { depositDue } from '@/lib/order-flow';
import { downloadImage } from '@/lib/safe-fetch';
import { createClient } from '@/lib/supabase/server';

export type SendResult = { id: string; orderNumber: string; ok: boolean; message: string };
export type SendResponse = { error: string; stop?: boolean } | { results: SendResult[]; stop?: boolean };

const canSend = async () => (await allowed('orders.edit')) || (await allowed('shipments.edit'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function revalidate() {
  for (const p of ['/orders', '/orders/confirm', '/shipments', '/alerts', '/']) revalidatePath(p);
}

/**
 * Sends a few orders to Bosta, one at a time (the screen calls this in small batches, so a long
 * selection shows progress and never hits the server time limit).
 */
export async function sendToBosta(orderIds: string[]): Promise<SendResponse> {
  if (!(await canSend())) return { error: 'ليس لديك صلاحية لإرسال الطلبات', stop: true };
  if (!Array.isArray(orderIds) || orderIds.length === 0 || orderIds.length > 5 || !orderIds.every((id) => UUID.test(id))) return { error: 'اختيار غير صحيح' };
  const supabase = await createClient();
  const bosta = await getIntegration(supabase, 'bosta');
  const key = readKey(bosta, 'bosta');
  if ('error' in key) return { error: key.error, stop: true };
  let carrierId = bosta.config.carrier_id ?? null;
  if (!carrierId) {
    const { data } = await supabase.from('shipping_carriers').select('id').eq('name', 'بوسطة').maybeSingle();
    carrierId = data?.id ?? null;
  }
  if (!carrierId) return { error: 'حدد شركة الشحن الخاصة ببوسطة من إعدادات الربط', stop: true };

  const results: SendResult[] = [];
  let stop = false;
  for (const id of orderIds) {
    const r = await sendOne(supabase, id, key.key, carrierId, bosta.config);
    results.push(r.result);
    if (r.authFailed) {
      stop = true; // every other order would fail the same way
      break;
    }
  }
  revalidate();
  return { results, stop };
}

async function sendOne(
  supabase: SupabaseClient,
  id: string,
  key: string,
  carrierId: string,
  config: SendInput['config'],
): Promise<{ result: SendResult; authFailed?: boolean }> {
  let orderNumber = '—';
  const fail = (message: string, authFailed = false) => ({ result: { id, orderNumber, ok: false, message }, authFailed });

  const [orderRes, shipRes, itemsRes] = await Promise.all([
    supabase
      .from('orders')
      .select(
        'order_number,order_type,order_status,courier_note,allow_open,flex_fee,original_order_id,original_tracking,courier_cash,return_description,return_count,bosta_state,shipping_offer_type,shipping_customer_charge,customer_total_amount,deposit_amount,deposit_required,shipping_customer_paid_amount,customers(full_name,primary_phone,secondary_phone,address,governorate_id,bosta_districts(id,zone_id,drop_off,bosta_cities(name,governorate_id)))',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.from('shipments').select('carrier_id,governorate_id,shipment_type,created_at').eq('order_id', id).neq('shipment_type', 'return_to_sender').order('created_at').limit(1),
    readLines(supabase, id),
  ]);
  const order = orderRes.data as any;
  if (!order) return fail('الطلب غير موجود');
  orderNumber = order.order_number;
  if (order.bosta_state === 'sent') return fail('اتبعت لبوسطة قبل كده');
  if (order.bosta_state) return fail('محاولة إرسال سابقة نتيجتها مش مؤكدة، افتح الطلب وراجعها');
  if (depositDue(order) > 0) return fail(`مستني العربون (ناقص ${depositDue(order)}). سجّل استلامه الأول`);
  if (shipRes.error || !itemsRes) return fail('تعذر قراءة بيانات الطلب');

  const shipment = (shipRes.data ?? [])[0] as { carrier_id: string | null; governorate_id: number | null } | undefined;
  // Without a carrier the customer's shipping price was never added to the order, so the amount to collect would be short.
  if (!shipment?.carrier_id) return fail('الطلب من غير شركة شحن، فسعر الشحن مش محسوب. افتحه واختار بوسطة واحفظ');
  if (shipment.carrier_id !== carrierId) return fail('الطلب متحدد له شركة شحن تانية');
  const customer = order.customers;
  const district = customer?.bosta_districts;
  const governorateId = shipment.governorate_id ?? customer?.governorate_id ?? null;
  let original: SendInput['original'] = null;
  let originalNumber: string | null = null;
  if (order.order_type !== 'normal' && order.original_order_id) {
    const [tracking, items, first, back] = await Promise.all([
      trackingOf(supabase, order.original_order_id),
      readLines(supabase, order.original_order_id),
      supabase.from('orders').select('order_number').eq('id', order.original_order_id).maybeSingle(),
      order.order_type === 'exchange' ? readLines(supabase, id, 'order_return_items') : Promise.resolve([] as Line[]),
    ]);
    originalNumber = first.data?.order_number ?? null;
    // An exchange tells Bosta exactly what to bring back; without chosen pieces, the first order's lines.
    original = { tracking, items: back?.length ? back : (items ?? []) };
  }
  const built = buildDelivery({
    order,
    remaining: remainingToCollect(order),
    customer,
    governorateId,
    district: district
      ? { id: district.id, zone_id: district.zone_id, drop_off: district.drop_off, city_name: district.bosta_cities?.name, city_governorate_id: district.bosta_cities?.governorate_id ?? null }
      : null,
    items: itemsRes,
    original,
    originalNumber,
    config,
  });
  if ('error' in built) return fail(built.error);

  // Reserve the order first: a second click or a colleague can't create a duplicate shipment.
  const claim = await supabase.rpc('bosta_claim', { p_order: id });
  if (claim.error) return fail(friendlyError(claim.error));
  if (!claim.data) return fail('الطلب اتغير أو بيتبعت دلوقتي من حد تاني');

  let sent: CreateResult = await createDelivery(key, built.payload);
  let imageError = '';
  const pictures = (built.payload.deliveryImages as { images: string[] }[] | undefined)?.[0]?.images;
  if (sent.kind === 'rejected' && sent.code === NEEDS_IMAGES && pictures) {
    // Bosta did not take the public links: copy the pictures to Bosta and try once more.
    try {
      const paths: string[] = [];
      for (const url of pictures.slice(0, BOSTA_MAX_IMAGES)) paths.push(await uploadPackageImage(key, await downloadImage(url)));
      sent = await createDelivery(key, { ...built.payload, deliveryImages: [{ type: OPEN_PACKAGE_IMAGE, images: paths }] });
    } catch (e) {
      // Only our own (Arabic) explanations are shown; network errors come in English.
      imageError = e instanceof Error && /[\u0600-\u06FF]/.test(e.message) ? e.message : 'تعذر تنزيل صورة المنتج من الرابط أو رفعها لبوسطة';
    }
  }
  if (sent.kind === 'rejected') {
    await supabase.rpc('bosta_finish', { p_order: id, p_result: 'failed' });
    return fail(`بوسطة: ${sent.message}${imageError ? ` — ${imageError}` : ''}`, sent.authFailed);
  }
  if (sent.kind === 'unknown') {
    await supabase.rpc('bosta_finish', { p_order: id, p_result: 'unknown' });
    return fail(`${sent.message}. دوّر على رقم الطلب في لوحة بوسطة قبل ما تعيد الإرسال`);
  }

  const args = { p_order: id, p_result: 'sent', p_delivery: sent.deliveryId, p_tracking: sent.tracking };
  let saved = await supabase.rpc('bosta_finish', args);
  if (saved.error) saved = await supabase.rpc('bosta_finish', args);
  if (saved.error) return fail(`الشحنة اتعملت في بوسطة برقم ${sent.tracking} لكن تعذر تسجيلها هنا، سجّل الرقم يدويًا`);

  // Put the tracking number on the shipment.
  const syncErr = await syncOrderShipments(supabase, id, { recalcCosts: false, trackingNumber: sent.tracking });
  const notes = [syncErr ? 'تعذر تحديث سجل الشحنة' : '', ...built.warnings].filter(Boolean).join('، ');
  return { result: { id, orderNumber, ok: true, message: `رقم التتبع ${sent.tracking}${notes ? ` (${notes})` : ''}` } };
}

/** Order lines with what Bosta needs: SKU, name, quantity and picture. */
async function readLines(supabase: SupabaseClient, orderId: string, table: 'order_items' | 'order_return_items' = 'order_items'): Promise<Line[] | null> {
  const { data, error } = await supabase.from(table).select('quantity,products(sku,product_name,variant_name,image_url)').eq('order_id', orderId).order('created_at');
  if (error) return null;
  return ((data ?? []) as any[]).map((x) => ({
    sku: x.products?.sku ?? '—',
    name: x.products ? `${x.products.product_name}${x.products.variant_name ? ' - ' + x.products.variant_name : ''}` : 'منتج',
    quantity: Number(x.quantity),
    image_url: x.products?.image_url ?? null,
  }));
}

export async function resetBosta(orderId: string): Promise<FormState> {
  if (!(await canSend())) return { error: 'ليس لديك صلاحية' };
  const { data, error } = await (await createClient()).rpc('bosta_reset', { p_order: orderId });
  if (error) return { error: friendlyError(error) };
  if (!data) return { error: 'الإرسال لسه شغال، استنى دقيقتين وحاول تاني' };
  revalidate();
  revalidatePath(`/orders/${orderId}`);
  return { ok: true };
}
