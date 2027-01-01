// Turns one of our orders into Bosta's "create delivery" request. Pure: no I/O.
// Field names follow Bosta's API definition (https://docs.bosta.co).
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';
import { round2 } from '@/lib/pricing';

export type Line = { sku: string; name: string; quantity: number; image_url?: string | null };

export type SendInput = {
  order: {
    order_number: string;
    order_type: 'normal' | 'exchange' | 'return';
    order_status: string;
    courier_note: string | null;
    allow_open: boolean | null;
    flex_fee: boolean | null;
    original_tracking: string | null;
    courier_cash: number | string | null;
    return_description: string | null;
    return_count: number | null;
    shipping_offer_type: string | null;
    shipping_customer_charge: number | string;
    shipping_customer_paid_amount: number | string;
  };
  /** What our system says is still to be collected from the customer. */
  remaining: number;
  customer: { full_name: string | null; primary_phone: string; secondary_phone: string | null; address: string | null };
  /** Governorate chosen on the order (falls back to the customer's). */
  governorateId: number | null;
  district: { id: string; zone_id: string | null; drop_off: boolean; city_name: string; city_governorate_id: number | null } | null;
  items: Line[];
  /** The first shipment, for an exchange or a return. */
  original: { tracking: string | null; items: Line[] } | null;
  /** Our number of the first order, for the courier and for searching in Bosta. */
  originalNumber?: string | null;
  config: { package_type?: string; business_location_id?: string; allow_open?: boolean; flex_fee?: boolean };
};

export const BOSTA_MAX_COD = 30000;
export const BOSTA_MAX_IMAGES = 10;
export const BOSTA_TYPES = { normal: 10, exchange: 30, return: 25 } as const;
export const OPEN_PACKAGE_IMAGE = 'ALLOW_TO_OPEN_THE_PACKAGE';

/** Every SKU is always listed; product names are dropped first when the text gets too long. */
export function describe(items: Line[], max = 500): string {
  const full = items.map((x) => `${x.sku} × ${x.quantity} (${x.name})`).join(' + ');
  return full.length <= max ? full : items.map((x) => `${x.sku} × ${x.quantity}`).join(' + ');
}

export const countPieces = (items: Line[]) => Math.max(1, items.reduce((a, x) => a + Math.ceil(x.quantity), 0));

// Bosta takes the package kind and the size in two separate fields.
function packageSpec(packageType: string | undefined) {
  if (packageType === 'Light Bulky' || packageType === 'Heavy Bulky') return { packageType };
  return { packageType: 'Parcel', size: (packageType || 'Medium').toUpperCase() };
}

/** The request Bosta expects, or the reason this order cannot be sent yet. */
export function buildDelivery(i: SendInput): { payload: Record<string, unknown>; warnings: string[] } | { error: string } {
  const o = i.order;
  if (o.order_status !== 'confirmed' && o.order_status !== 'preparing') return { error: 'لازم الطلب يكون «تم التأكيد» أو «قيد التجهيز»' };
  const name = (i.customer.full_name ?? '').trim();
  if (!name) return { error: 'اسم العميل ناقص' };
  const phone = normalizePhone(i.customer.primary_phone);
  if (!isValidEgyptianMobile(phone)) return { error: 'رقم الهاتف غير صحيح' };
  const address = (i.customer.address ?? '').trim();
  if (address.length <= 5) return { error: 'العنوان التفصيلي ناقص أو قصير' };
  if (!i.governorateId) return { error: 'المحافظة غير محددة' };
  if (!i.district) return { error: 'منطقة بوسطة غير محددة' };
  if (i.district.city_governorate_id !== i.governorateId) return { error: 'المنطقة المختارة مش تابعة لمحافظة الطلب، اختارها من جديد' };
  if (o.order_type !== 'return' && !i.district.drop_off) return { error: 'بوسطة مبتوصلش للمنطقة دي حاليًا' };
  if (!i.items.length) return { error: 'الطلب من غير منتجات' };

  const warnings: string[] = [];
  const original = (o.original_tracking || i.original?.tracking || '').trim();
  if (o.order_type !== 'normal' && !original) return { error: 'اكتب رقم تتبع الشحنة الأصلية في الطلب (مطلوب للاستبدال والاسترجاع)' };

  // ---- money ------------------------------------------------------------------------------------
  const typed = o.courier_cash === null || o.courier_cash === '' ? null : Number(o.courier_cash);
  let cod = i.remaining;
  if (o.order_type === 'exchange' && typed !== null) cod = typed;
  if (o.order_type === 'return') {
    if (typed !== null && typed > 0) return { error: 'بوسطة مبتحصّلش فلوس في الاسترجاع. سيب المبلغ فاضي أو اكتبه بالسالب لو هيترد للعميل' };
    cod = typed ?? 0;
    if (i.remaining > 0) warnings.push(`المبلغ ${i.remaining} مش هيتحصّل مع المندوب في الاسترجاع`);
  }
  if (o.order_type === 'normal' && cod < 0) return { error: 'المبلغ المدفوع أكبر من إجمالي الطلب' };
  if (Math.abs(cod) > BOSTA_MAX_COD) return { error: `مبلغ التحصيل أكبر من حد بوسطة (${BOSTA_MAX_COD})` };

  // ---- open the package + FlexShip -------------------------------------------------------------
  const allow = o.order_type !== 'return' && (o.allow_open ?? i.config.allow_open ?? false);
  let images: string[] = [];
  if (allow) {
    const missing = i.items.filter((x) => !x.image_url).map((x) => x.sku);
    if (missing.length) return { error: `السماح بفتح الشحنة محتاج رابط صورة للمنتج: ${missing.join('، ')}` };
    images = [...new Set(i.items.map((x) => x.image_url as string))].slice(0, BOSTA_MAX_IMAGES);
  }
  // Only a normal delivery carries the fee, and it is what the customer bears, not what Bosta costs us.
  // A part already paid in advance is not asked for a second time at the door.
  const paidAhead = o.shipping_offer_type === 'partial' ? Number(o.shipping_customer_paid_amount) : 0;
  const fee = o.shipping_offer_type === 'prepaid' ? 0 : round2(Math.max(0, Number(o.shipping_customer_charge) - paidAhead));
  const flex = o.order_type === 'normal' && (o.flex_fee ?? i.config.flex_fee ?? false) && fee > 0;
  if (flex && !allow) return { error: 'فليكس شيب بيشتغل بس مع «السماح بفتح الشحنة». فعّله أو اقفل فليكس شيب' };

  // ---- the request -----------------------------------------------------------------------------
  const [firstName, ...rest] = name.split(/\s+/);
  const secondary = normalizePhone(i.customer.secondary_phone);
  const place = { city: i.district.city_name, districtId: i.district.id, ...(i.district.zone_id ? { zoneId: i.district.zone_id } : {}), firstLine: address };
  const originalNote = o.order_type === 'normal' ? '' : [`تتبع الشحنة الأصلية: ${original}`, i.originalNumber && `الطلب الأصلي: ${i.originalNumber}`].filter(Boolean).join(' - ');
  const notes = [o.courier_note?.trim(), originalNote].filter(Boolean).join(' - ');
  const parcel = (count: number, description: string) => ({ ...packageSpec(i.config.package_type), packageDetails: { itemsCount: count, description } });

  const payload: Record<string, unknown> = {
    type: BOSTA_TYPES[o.order_type],
    cod,
    businessReference: o.order_number,
    // Bosta refuses a second shipment with the same value, which blocks accidental duplicates.
    uniqueBusinessReference: o.order_number,
    ...(notes ? { notes: notes.slice(0, 500) } : {}),
    receiver: {
      firstName,
      lastName: rest.join(' ') || '-',
      phone,
      ...(isValidEgyptianMobile(secondary) && secondary !== phone ? { secondPhone: secondary } : {}),
    },
    flexShippingInfo: flex ? { isOrderEligible: true, amountToBeCollected: fee } : { isOrderEligible: false },
    ...(i.config.business_location_id ? { businessLocationId: i.config.business_location_id } : {}),
  };

  if (o.order_type === 'return') {
    // Bosta collects from the customer and brings the goods back to us.
    payload.pickupAddress = place;
    payload.returnSpecs = parcel(countPieces(i.items), describe(i.items));
    payload.returnNotes = originalNote;
  } else {
    payload.dropOffAddress = place;
    payload.specs = parcel(countPieces(i.items), describe(i.items));
    payload.allowToOpenPackage = allow;
    if (allow) payload.deliveryImages = [{ type: OPEN_PACKAGE_IMAGE, images }];
  }
  if (o.order_type === 'exchange') {
    const back = i.original?.items ?? [];
    const description = o.return_description?.trim() || (back.length ? describe(back) : 'قطعة مرتجعة من العميل');
    payload.returnSpecs = parcel(o.return_count ?? (back.length ? countPieces(back) : 1), description.slice(0, 500));
    payload.returnNotes = originalNote;
  }
  return { payload, warnings };
}
