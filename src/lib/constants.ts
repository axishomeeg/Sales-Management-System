// Labels, colours and enumerations shared by the whole app. Values match the CHECK constraints / views in supabase/migrations.

export const ORDER_STATUSES = [
  { value: 'new', label: 'جديد', color: '#E5EEF7' },
  { value: 'confirmed', label: 'تم التأكيد', color: '#CDEBEC' },
  { value: 'awaiting_payment', label: 'في انتظار الدفع', color: '#FBEFB8' },
  { value: 'preparing', label: 'قيد التجهيز', color: '#E6DFF1' },
  { value: 'shipped', label: 'تم الشحن', color: '#CFE2F6' },
  { value: 'delivered', label: 'تم التسليم', color: '#D3EBD5' },
  { value: 'postponed', label: 'مؤجل', color: '#FBE8CF' },
  { value: 'cancelled', label: 'ملغي', color: '#E2E0DE' },
  { value: 'customer_refused', label: 'رفض العميل الطلب', color: '#E6DCD7' },
  { value: 'return_to_sender', label: 'رفض الاستلام', color: '#F8D3C4' },
  { value: 'returned', label: 'مرتجع', color: '#F5CFCF' },
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number]['value'];
export const ORDER_STATUS_VALUES = ORDER_STATUSES.map((s) => s.value) as [OrderStatus, ...OrderStatus[]];

export const ORDER_TYPES = [
  { value: 'normal', label: 'طلب عادي', color: '' },
  { value: 'exchange', label: 'استبدال', color: '#FADDB2' },
  { value: 'return', label: 'استرجاع', color: '#E4CBEA' },
] as const;
export type OrderType = (typeof ORDER_TYPES)[number]['value'];

export const SHIPPING_OFFERS = [
  { value: 'cod', label: 'على العميل عند الاستلام' },
  { value: 'free', label: 'شحن مجاني' },
  { value: 'partial', label: 'مدفوع جزئيًا' },
  { value: 'prepaid', label: 'مدفوع بالكامل (دفع إلكتروني)' },
] as const;
export type ShippingOffer = (typeof SHIPPING_OFFERS)[number]['value'];

export const SHIPMENT_TYPES = [
  { value: 'delivery', label: 'توصيل' },
  { value: 'exchange', label: 'استبدال' },
  { value: 'return_pickup', label: 'استلام استرجاع من العميل' },
  { value: 'return_to_sender', label: 'مرتجع للمرسل' },
] as const;
export type ShipmentType = (typeof SHIPMENT_TYPES)[number]['value'];

export const SHIPMENT_STATUSES = [
  { value: 'pending', label: 'قيد الانتظار', color: '#E5EEF7' },
  { value: 'in_transit', label: 'في الطريق', color: '#CFE2F6' },
  { value: 'delivered', label: 'تم التسليم', color: '#D3EBD5' },
  { value: 'returned', label: 'مرتجع', color: '#F5CFCF' },
  { value: 'cancelled', label: 'ملغي', color: '#E2E0DE' },
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number]['value'];

export const RATINGS = [
  { value: 'new', label: 'عميل جديد', color: '#E9E7E5' },
  { value: 'excellent', label: 'ممتازة', color: '#D3EBD5' },
  { value: 'average', label: 'متوسطة', color: '#FBF0B5' },
  { value: 'low', label: 'منخفضة', color: '#F5CFCF' },
] as const;

export const CS_CLASSIFICATIONS = [
  'العميل أكد الطلب',
  'العميل لا يرد على المكالمات',
  'الرقم غير متاح',
  'العميل يرفض استلام الطلب',
  'العميل طلب إلغاء الطلب',
  'العميل طلب تأجيل الطلب',
  'العميل يريد معرفة تفاصيل المنتج',
  'العميل يحتاج إعادة اتصال',
] as const;

/** Where an order came from (orders.source). */
export const ORDER_SOURCES = [
  { value: 'store', label: 'الويب سايت' },
  { value: 'whatsapp', label: 'واتساب' },
  { value: 'meta', label: 'ميتا بيزنس' },
] as const;
export type OrderSource = (typeof ORDER_SOURCES)[number]['value'];
export const AD_PLATFORMS = ['Meta', 'TikTok', 'Google', 'أخرى'] as const;

export const PAYMENT_METHODS = ['نقدي', 'تحويل بنكي', 'فودافون كاش', 'إنستاباي', 'بطاقة بنكية'] as const;

export const MANUAL_MOVEMENTS = [
  { value: 'manual_in', type: 'manual_in', label: 'وارد (توريد)', sign: 1 },
  { value: 'return_ok', type: 'order_return', label: 'مرتجع سليم للمخزون', sign: 1 },
  { value: 'adjust_up', type: 'adjustment', label: 'تسوية جرد بالزيادة', sign: 1 },
  { value: 'adjust_down', type: 'adjustment', label: 'تسوية جرد بالنقص', sign: -1 },
  { value: 'damaged', type: 'damaged', label: 'تالف', sign: -1 },
  { value: 'manual_out', type: 'manual_out', label: 'منصرف آخر (عينات/هدايا)', sign: -1 },
  { value: 'defective_return', type: 'defective_return', label: 'مرتجع تالف للمورد', sign: -1 },
] as const;

export const statusMeta = (v: string | null | undefined) => ORDER_STATUSES.find((s) => s.value === v);
export const typeMeta = (v: string | null | undefined) => ORDER_TYPES.find((s) => s.value === v);
export const ratingMeta = (v: string | null | undefined) => RATINGS.find((s) => s.value === v);
export const shipmentStatusMeta = (v: string | null | undefined) => SHIPMENT_STATUSES.find((s) => s.value === v);
export const labelOf = <T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? v ?? '';

/** Statuses that count as "returned after shipping" / "cancelled before shipping" in reports. */
export const RETURNED_STATUSES: OrderStatus[] = ['returned', 'return_to_sender'];
export const CANCELLED_STATUSES: OrderStatus[] = ['cancelled', 'customer_refused'];
