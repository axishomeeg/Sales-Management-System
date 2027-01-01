// A parcel that comes back: did the customer pay the FlexShip fee at the door?
import { z } from 'zod';
import { RETURNED_STATUSES, type OrderStatus } from './constants';

export const flexAnswerSchema = z
  .object({ paid: z.boolean(), amount: z.number().min(0).max(100_000) })
  .refine((a) => !a.paid || a.amount > 0, 'اكتب المبلغ اللي العميل دفعه');
export type FlexAnswer = z.infer<typeof flexAnswerSchema>;

export const isReturned = (status: string) => RETURNED_STATUSES.includes(status as OrderStatus);

/** True when saving `next` needs the answer first (mirrors trg_orders_require_flex in the database). */
export function needsFlexAnswer(order: { order_type: string; flex_paid?: boolean | null }, next: string): boolean {
  return order.order_type === 'normal' && isReturned(next) && order.flex_paid == null;
}

export const flexColumns = (a: FlexAnswer) => ({ flex_paid: a.paid, flex_paid_amount: a.paid ? a.amount : 0 });
