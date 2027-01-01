'use server';
// Deposit movements, order notes, received exchange items and extra AWBs. The rules live in the database.
import { revalidatePath } from 'next/cache';
import { allowed, denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { numOr0, str } from '@/lib/formdata';
import { DEPOSIT_REASONS } from '@/lib/order-flow';
import { today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refresh(orderId: string) {
  for (const p of [`/orders/${orderId}`, '/orders', '/orders/confirm', '/alerts', '/']) revalidatePath(p);
}

async function call(orderId: string, fn: string, args: Record<string, unknown>): Promise<FormState> {
  if (!UUID.test(orderId)) return { error: 'طلب غير صحيح' };
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: friendlyError(error) };
  refresh(orderId);
  return { ok: true };
}

export async function receiveDeposit(orderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('orders.edit');
  if (no) return no;
  return call(orderId, 'record_deposit', {
    p_order: orderId,
    p_kind: 'received',
    p_amount: numOr0(fd, 'amount'),
    p_date: str(fd, 'date') ?? today(),
    p_method: str(fd, 'method'),
    p_note: str(fd, 'note'),
  });
}

export async function settleDeposit(orderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('orders.edit');
  if (no) return no;
  const reason = str(fd, 'reason');
  if (!DEPOSIT_REASONS.some((r) => r.value === reason)) return { error: 'اختار السبب' };
  return call(orderId, 'settle_deposit', {
    p_order: orderId,
    p_reason: reason,
    p_deduction: numOr0(fd, 'deduction'),
    p_refund: numOr0(fd, 'refund'),
    p_date: str(fd, 'date') ?? today(),
    p_method: str(fd, 'method'),
    p_note: str(fd, 'note'),
  });
}

export async function voidDeposit(orderId: string, txId: string, reason: string): Promise<FormState> {
  const no = await denied('orders.edit', 'delete');
  if (no) return no;
  return call(orderId, 'void_deposit', { p_id: txId, p_reason: String(reason).slice(0, 300) });
}

export async function logDepositRequest(orderId: string, message: string): Promise<FormState> {
  const no = await denied('orders.edit');
  if (no) return no;
  const logged = await call(orderId, 'log_deposit_request', { p_order: orderId });
  if (logged && 'error' in logged && logged.error) return logged;
  // The same text also goes into the customer's conversation. The request itself is already recorded, so a
  // problem here (an odd phone number, a database not updated yet) is not reported as a failure.
  const db = await createClient();
  const { data } = await db.from('orders').select('customers(primary_phone)').eq('id', orderId).maybeSingle();
  const phone = (data as unknown as { customers: { primary_phone: string } | null } | null)?.customers?.primary_phone;
  if (phone) {
    await db.rpc('wa_log_message', { p_phone: phone, p_direction: 'out', p_body: String(message).slice(0, 1000), p_order: orderId, p_mode: 'whatsapp' });
    revalidatePath('/conversations', 'layout');
  }
  return logged;
}

export async function addOrderNote(orderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية' };
  return call(orderId, 'add_order_note', { p_order: orderId, p_note: str(fd, 'note') ?? '' });
}

export async function receiveReturnItems(orderId: string, condition: 'good' | 'damaged'): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية' };
  if (condition !== 'good' && condition !== 'damaged') return { error: 'حدد حالة القطعة' };
  return call(orderId, 'receive_return_items', { p_order: orderId, p_condition: condition });
}

export async function addAwb(orderId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية' };
  if (!UUID.test(orderId)) return { error: 'طلب غير صحيح' };
  const number = (str(fd, 'tracking_number') ?? '').replace(/\s/g, '');
  const leg = str(fd, 'leg') === 'pickup' ? 'pickup' : 'send';
  if (!/^[0-9A-Za-z-]{5,40}$/.test(number)) return { error: 'رقم التتبع أرقام أو حروف إنجليزي (5 على الأقل)' };
  const { error } = await (await createClient()).from('order_awbs').insert({ order_id: orderId, tracking_number: number, leg });
  if (error) return { error: friendlyError(error) };
  refresh(orderId);
  return { ok: true };
}

export async function removeAwb(orderId: string, awbId: string): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { error: 'ليس لديك صلاحية' };
  if (!UUID.test(awbId)) return { error: 'غير صحيح' };
  const { error } = await (await createClient()).from('order_awbs').delete().eq('id', awbId).eq('order_id', orderId);
  if (error) return { error: friendlyError(error) };
  refresh(orderId);
  return { ok: true };
}
