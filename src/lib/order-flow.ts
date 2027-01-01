// Deposit (عربون), order history and exchange / return stages. Pure: used by the server, the browser and the tests.
import { labelOf, ORDER_STATUSES, type OrderStatus, type OrderType } from '@/lib/constants';
import { round2 } from '@/lib/pricing';

export const LOG_SOURCES = [
  { value: 'manual', label: 'يدوي' },
  { value: 'scan', label: 'مسح البوليصة' },
  { value: 'bosta', label: 'بوسطة' },
  { value: 'system', label: 'تلقائي' },
  { value: 'external', label: 'نظام خارجي' },
] as const;

export const DEPOSIT_KINDS = [
  { value: 'received', label: 'استلام عربون' },
  { value: 'refund', label: 'رد للعميل' },
  { value: 'shipping_deduction', label: 'خصم مصاريف شحن' },
] as const;
export type DepositKind = (typeof DEPOSIT_KINDS)[number]['value'];

/** Why a deposit goes back (or part of it is kept). Only a refusal after dispatch allows a deduction. */
export const DEPOSIT_REASONS = [
  { value: 'company_cancel', label: 'الشركة لغت الطلب', deduct: false },
  { value: 'unavailable', label: 'المنتج غير متاح', deduct: false },
  { value: 'customer_before_ship', label: 'العميل لغى قبل خروج الشحنة', deduct: false },
  { value: 'customer_after_ship', label: 'العميل رفض أو ما استلمش بعد خروج الشحنة', deduct: true },
  { value: 'defect', label: 'عيب في المنتج', deduct: false },
  { value: 'company_error', label: 'خطأ من الشركة', deduct: false },
  { value: 'other', label: 'سبب تاني', deduct: false },
] as const;
export type DepositReason = (typeof DEPOSIT_REASONS)[number]['value'];

/** Orders in these states no longer need the deposit: whatever is held must be settled. */
export const DEAD_STATUSES: OrderStatus[] = ['cancelled', 'customer_refused', 'return_to_sender', 'returned'];

type Money = { deposit_required?: number | string | null; deposit_amount: number | string };
export const depositDue = (o: Money): number => Math.max(0, round2(Number(o.deposit_required ?? 0) - Number(o.deposit_amount)));
/** No Bosta shipment and no printing until the required deposit is recorded. */
export const isHeldForDeposit = (o: Money & { order_status: string }): boolean =>
  depositDue(o) > 0 && ['new', 'confirmed', 'awaiting_payment', 'postponed'].includes(o.order_status);
export const needsSettlement = (o: { order_status: string; deposit_amount: number | string }): boolean =>
  DEAD_STATUSES.includes(o.order_status as OrderStatus) && Number(o.deposit_amount) > 0;

/** What the settlement form suggests: everything back, or the agreed shipping taken out first. */
export function settlement(balance: number, reason: DepositReason, shippingCost = 0, returnCost = 0) {
  const canDeduct = DEPOSIT_REASONS.find((r) => r.value === reason)?.deduct ?? false;
  const deduction = canDeduct ? Math.min(balance, Math.max(0, round2(shippingCost + returnCost))) : 0;
  return { deduction, refund: Math.max(0, round2(balance - deduction)) };
}

export type ReturnCounts = { pending: number; received: number };

/** Where an exchange or a return stands, in words. The main order status stays one of the usual ones. */
export function returnStage(o: { order_type: OrderType; order_status: OrderStatus }, items: ReturnCounts = { pending: 0, received: 0 }): string {
  const s = o.order_status;
  if (o.order_type === 'return') {
    if (s === 'new') return 'طلب استرجاع جديد';
    if (s === 'confirmed') return 'مؤكد، لسه ما اتطلبش مندوب';
    if (s === 'preparing') return 'في انتظار استلام المندوب من العميل';
    if (s === 'shipped') return 'المندوب استلم من العميل، في الطريق للمخزن';
    if (s === 'returned' || s === 'delivered') return 'اتستلم في المخزن';
    if (s === 'return_to_sender') return 'راجع للمخزن';
  }
  if (o.order_type === 'exchange') {
    if (s === 'new') return 'طلب استبدال جديد';
    if (s === 'confirmed') return 'مؤكد، لسه ما اتبعتش';
    if (s === 'preparing') return 'بيتجهز، مستني المندوب';
    if (s === 'shipped') return 'القطعة الجديدة في الطريق للعميل';
    if (s === 'delivered') {
      if (items.pending > 0) return 'اتسلم للعميل، القديمة لسه ما وصلتش';
      return items.received > 0 ? 'اتقفل: القطعة القديمة وصلت المخزن' : 'اتسلم للعميل';
    }
    if (s === 'return_to_sender') return 'العميل رفض، القطعة في طريق الرجوع';
    if (s === 'returned') return 'العميل رفض، القطعة الجديدة رجعت المخزن';
  }
  return labelOf(ORDER_STATUSES, s);
}
