// Changing an order's status from a button, the orders table or a scanned AWB. Server code only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import type { OrderStatus } from '@/lib/constants';
import { syncOrderShipments } from '@/features/shipments/data';
import { isReturned } from '@/lib/flex';
import { friendlyError, type FormState } from '@/lib/form';

export const STALE = 'الطلب اتغيرت حالته من حد تاني، حدّث الصفحة';

export function revalidateOrders() {
  for (const p of ['/orders', '/orders/confirm', '/alerts', '/shipments', '/']) revalidatePath(p);
}

/** `expected` is the status the person was looking at: nothing is overwritten if it changed meanwhile. */
export async function applyStatus(
  supabase: SupabaseClient,
  orderId: string,
  status: OrderStatus,
  extra: Record<string, unknown> = {},
  expected?: OrderStatus,
): Promise<FormState> {
  const { data: before } = await supabase.from('orders').select('order_status').eq('id', orderId).single();
  if (!before) return { error: 'الطلب غير موجود' };
  let update = supabase.from('orders').update({ order_status: status, ...extra }).eq('id', orderId);
  if (expected) update = update.eq('order_status', expected);
  const { data: changed, error } = await update.select('id');
  if (error) return { error: friendlyError(error) };
  if (!changed?.length) return { error: expected ? STALE : 'لم يتم التعديل' };
  const crossesReturn = isReturned(before.order_status) !== isReturned(status);
  const syncErr = await syncOrderShipments(supabase, orderId, { recalcCosts: crossesReturn });
  if (syncErr) return { error: syncErr };
  revalidateOrders();
  return { ok: true };
}
