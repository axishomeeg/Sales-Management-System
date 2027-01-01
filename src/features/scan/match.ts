// A waybill (the carrier's or our own label): what a barcode / QR reader hands us, and what scanning it is allowed to do.
import { labelOf, ORDER_STATUSES, type OrderStatus, type OrderType } from '@/lib/constants';

export type ScanMode = 'ship' | 'return';
/** Exchange parcel coming back: the old item (good or damaged), or the new one the customer refused. */
export type ExchangeAnswer = 'good' | 'damaged' | 'refused';
export type ReturnLines = { pending: number; total: number };

const AR_DIGITS = /[٠-٩۰-۹]/g;

/** Every number in the scanned text that can be a tracking number (a QR may hold a link or other fields). */
export function trackingCandidates(text: string): string[] {
  const t = text.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) & 15)).trim();
  if (t.length > 2000) return [];
  return [...new Set((t.match(/\d+/g) ?? []).filter((n) => n.length >= 5 && n.length <= 20))].slice(0, 6);
}

/**
 * Our own label carries the order number (AX26-12-035). Only the digits are relied on: a handheld reader
 * types like a keyboard, so with an Arabic layout the two letters arrive as something else.
 */
export function orderNumberIn(text: string): string | null {
  const t = text.replace(AR_DIGITS, (d) => String(d.charCodeAt(0) & 15));
  if (t.length > 2000) return null;
  const m = t.match(/(?<!\d)(\d{2})-(\d{2})-(\d{3,6})(?!\d)/);
  return m ? `AX${m[1]}-${m[2]}-${m[3]}` : null;
}

export type ScanDecision =
  | { do: 'set'; status: OrderStatus; note?: string; receive?: 'good' | 'damaged' }
  | { do: 'receive'; condition: 'good' | 'damaged' }
  | { do: 'ask_flex' }
  | { do: 'ask_exchange'; delivered: boolean }
  | { do: 'info'; message: string }
  | { do: 'refuse'; message: string };

const OLD_ITEM = 'الطلب مش محدد عليه القطع الراجعة: سجّلها في المخزون من صفحة المنتجات (مرتجع سليم للمخزون).';

/** What one scan means for this order. Nothing is written here. */
export function decideScan(
  order: { order_type: OrderType; order_status: OrderStatus; flex_paid: boolean | null },
  mode: ScanMode,
  answer: { flexGiven?: boolean; exchange?: ExchangeAnswer } = {},
  back: ReturnLines = { pending: 0, total: 0 },
): ScanDecision {
  const { order_type: type, order_status: status } = order;
  const current = `الطلب حالته «${labelOf(ORDER_STATUSES, status)}»`;

  if (mode === 'ship') {
    if (type === 'return') return { do: 'refuse', message: 'ده طلب استرجاع من العميل: امسحه في «استلام المرتجعات» لما البضاعة توصلك.' };
    if (status === 'preparing') return { do: 'set', status: 'shipped' };
    if (status === 'shipped') return { do: 'info', message: 'متسجل «تم الشحن» من قبل.' };
    return { do: 'refuse', message: `${current}. المسح هنا بيشحن الطلبات اللي «قيد التجهيز» بس.` };
  }

  if (status === 'returned') return { do: 'info', message: 'متسجل «مرتجع» من قبل.' };

  if (type === 'return') {
    if (status === 'delivered') return { do: 'info', message: 'متسجل إن البضاعة رجعت من قبل.' };
    if (status === 'confirmed' || status === 'preparing' || status === 'shipped' || status === 'return_to_sender') return { do: 'set', status: 'returned' };
    return { do: 'refuse', message: `${current}. أكّد طلب الاسترجاع الأول.` };
  }

  if (status === 'return_to_sender') {
    return type === 'normal' && order.flex_paid == null && !answer.flexGiven ? { do: 'ask_flex' } : { do: 'set', status: 'returned' };
  }

  if (type === 'exchange') {
    const came = answer.exchange === 'good' || answer.exchange === 'damaged' ? answer.exchange : null;
    if (status === 'delivered') {
      if (back.pending > 0) return came ? { do: 'receive', condition: came } : { do: 'ask_exchange', delivered: true };
      return { do: 'info', message: back.total > 0 ? 'القطعة القديمة متسجلة إنها وصلت من قبل.' : `الاستبدال متسجل «تم التسليم». ${OLD_ITEM}` };
    }
    if (status !== 'shipped') return { do: 'refuse', message: `${current}. لسه متسجلش إنه اتشحن.` };
    if (came) return back.pending > 0 ? { do: 'set', status: 'delivered', receive: came } : { do: 'set', status: 'delivered', note: back.total ? undefined : OLD_ITEM };
    if (answer.exchange === 'refused') return { do: 'set', status: 'returned' };
    return { do: 'ask_exchange', delivered: false };
  }

  if (status === 'delivered') return { do: 'refuse', message: 'متسجل «تم التسليم». لو العميل رجّعه بعد الاستلام اعمل طلب جديد نوعه «استرجاع» وامسح بوليصته.' };
  if (status !== 'shipped') return { do: 'refuse', message: `${current}. لسه متسجلش إنه اتشحن، امسحه في «الشحن» الأول.` };
  return order.flex_paid == null && !answer.flexGiven ? { do: 'ask_flex' } : { do: 'set', status: 'returned' };
}
