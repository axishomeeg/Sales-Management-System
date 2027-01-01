'use server';
import { allowed } from '@/lib/auth';
import { labelOf, ORDER_STATUSES, type OrderStatus, type OrderType } from '@/lib/constants';
import { applyStatus } from '@/features/orders/data/status';
import { flexAnswerSchema, flexColumns, type FlexAnswer } from '@/lib/flex';
import { friendlyError } from '@/lib/form';
import { decideScan, orderNumberIn, trackingCandidates, type ExchangeAnswer, type ScanMode } from '@/features/scan/match';
import { cairoDate, fmtTime, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export type ScannedOrder = { id: string; orderNumber: string; name: string };
export type ScanResult =
  | { kind: 'done' | 'info' | 'error'; message: string; order?: ScannedOrder }
  | { kind: 'ask_flex'; order: ScannedOrder; suggested: number }
  | { kind: 'ask_exchange'; order: ScannedOrder; delivered: boolean };

type Row = {
  id: string;
  order_number: string;
  order_type: OrderType;
  order_status: OrderStatus;
  flex_paid: boolean | null;
  shipping_customer_charge: number;
  shipped_at: string | null;
  customers: { full_name: string | null } | null;
};
const COLUMNS = 'id,order_number,order_type,order_status,flex_paid,shipping_customer_charge,shipped_at,customers(full_name)';

type Db = Awaited<ReturnType<typeof createClient>>;

/** The log behind the scan report. Who and when are filled in by the database. */
async function logScan(db: Db, row: Row, mode: ScanMode, status: OrderStatus, code: string): Promise<boolean> {
  const { error } = await db.from('scan_events').insert({ order_id: row.id, order_number: row.order_number, action: mode, status_to: status, code: code.slice(0, 200) });
  return !error;
}

/** A parcel already marked (by hand, or by the carrier) is still logged the first time it passes the scanner. */
async function noteScan(db: Db, row: Row, mode: ScanMode, code: string): Promise<string> {
  const { data: before, error } = await db.from('scan_events').select('user_name,scanned_at').eq('order_id', row.id).eq('action', mode).order('scanned_at').limit(1);
  if (error) return '';
  const first = before?.[0] as { user_name: string | null; scanned_at: string } | undefined;
  if (first) return ` اتمسح قبل كده: ${first.user_name ?? '—'}، ${cairoDate(first.scanned_at) === today() ? '' : `${cairoDate(first.scanned_at)} `}${fmtTime(first.scanned_at)}.`;
  // An order shipped on an earlier day did not leave today.
  if (mode === 'ship' && row.shipped_at && cairoDate(row.shipped_at) !== today()) return '';
  return (await logScan(db, row, mode, row.order_status, code)) ? ' واتسجل في تقرير المسح.' : '';
}

export async function scanParcel(code: string, mode: ScanMode, answer: { flex?: FlexAnswer; exchange?: ExchangeAnswer } = {}): Promise<ScanResult> {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return { kind: 'error', message: 'ليس لديك صلاحية لتغيير حالة الطلب' };
  if (mode !== 'ship' && mode !== 'return') return { kind: 'error', message: 'إجراء غير معروف' };
  const codes = trackingCandidates(String(code));
  const orderNumber = orderNumberIn(String(code));
  if (!codes.length && !orderNumber) return { kind: 'error', message: `الكود ده مفيهوش رقم تتبع ولا رقم طلب: ${String(code).slice(0, 60)}` };
  let flexFields = {};
  if (answer.flex) {
    const parsed = flexAnswerSchema.safeParse(answer.flex);
    if (!parsed.success) return { kind: 'error', message: parsed.error.issues[0]?.message ?? 'راجع إجابة فليكس شيب' };
    flexFields = flexColumns(parsed.data);
  }

  const supabase = await createClient();
  // Our own label first; then the number printed on the carrier's waybill (from Bosta, or typed on the shipment).
  const typed = String(code).trim().toUpperCase().slice(0, 40);
  let found = await supabase.from('orders').select(COLUMNS).in('order_number', orderNumber ? [orderNumber, typed] : [typed]).limit(2);
  if (!found.error && !found.data.length && codes.length) found = await supabase.from('orders').select(COLUMNS).in('bosta_tracking', codes).limit(2);
  if (!found.error && !found.data.length && codes.length) {
    const ships = await supabase.from('shipments').select('order_id').in('tracking_number', codes).neq('shipment_type', 'return_to_sender').limit(10);
    if (ships.error) return { kind: 'error', message: friendlyError(ships.error) };
    const ids = [...new Set(ships.data.map((s) => s.order_id as string))];
    if (ids.length) found = await supabase.from('orders').select(COLUMNS).in('id', ids).limit(2);
  }
  // A second AWB linked to an exchange or a return.
  if (!found.error && !found.data.length && codes.length) {
    const extra = await supabase.from('order_awbs').select('order_id').in('tracking_number', codes).limit(10);
    if (extra.error) return { kind: 'error', message: friendlyError(extra.error) };
    const ids = [...new Set(extra.data.map((s) => s.order_id as string))];
    if (ids.length) found = await supabase.from('orders').select(COLUMNS).in('id', ids).limit(2);
  }
  if (found.error) return { kind: 'error', message: friendlyError(found.error) };
  const rows = found.data as unknown as Row[];
  if (!rows.length) return { kind: 'error', message: `مفيش طلب برقم ${orderNumber ?? codes.join(' / ')}` };
  if (rows.length > 1) return { kind: 'error', message: `رقم التتبع متسجل على أكتر من طلب (${rows.map((r) => r.order_number).join('، ')}). صلّح الرقم الأول.` };

  const row = rows[0]!;
  const order: ScannedOrder = { id: row.id, orderNumber: row.order_number, name: row.customers?.full_name ?? '' };
  let back = { pending: 0, total: 0 };
  if (row.order_type === 'exchange' && mode === 'return') {
    const lines = await supabase.from('order_return_items').select('received_at').eq('order_id', row.id);
    if (lines.error) return { kind: 'error', message: friendlyError(lines.error) };
    back = { pending: lines.data.filter((l) => !l.received_at).length, total: lines.data.length };
  }
  const decision = decideScan(row, mode, { flexGiven: Boolean(answer.flex), exchange: answer.exchange }, back);
  /** Puts the old item of an exchange back in stock (or records it as damaged). */
  const receive = async (condition: 'good' | 'damaged'): Promise<string | null> => {
    const { error } = await supabase.rpc('receive_return_items', { p_order: row.id, p_condition: condition });
    return error ? friendlyError(error) : null;
  };
  const arrived = (condition: 'good' | 'damaged') => (condition === 'good' ? 'القطعة القديمة وصلت سليمة واترجعت للمخزون.' : 'القطعة القديمة اتسجلت تالفة.');
  switch (decision.do) {
    case 'ask_flex':
      return { kind: 'ask_flex', order, suggested: Number(row.shipping_customer_charge) || 0 };
    case 'ask_exchange':
      return { kind: 'ask_exchange', order, delivered: decision.delivered };
    case 'receive': {
      const failed = await receive(decision.condition);
      if (failed) return { kind: 'error', order, message: failed };
      const logged = await logScan(supabase, row, mode, row.order_status, String(code));
      return { kind: 'done', order, message: `${arrived(decision.condition)}${logged ? '' : ' (بس ما اتضافش لتقرير المسح)'}` };
    }
    case 'info':
      return { kind: 'info', order, message: decision.message + (await noteScan(supabase, row, mode, String(code))) };
    case 'refuse':
      return { kind: 'error', order, message: decision.message };
    case 'set': {
      // `row.order_status` as the expected value: two people scanning the same parcel change it once.
      const res = await applyStatus(supabase, row.id, decision.status, { follow_up_date: null, status_source: 'scan', ...(row.order_type === 'normal' ? flexFields : {}) }, row.order_status);
      if (res && 'error' in res && res.error) return { kind: 'error', order, message: res.error };
      const failed = decision.receive ? await receive(decision.receive) : null;
      const logged = await logScan(supabase, row, mode, decision.status, String(code));
      const label = labelOf(ORDER_STATUSES, decision.status);
      const extra = failed ?? (decision.receive ? arrived(decision.receive) : decision.note);
      const message = extra ? `اتسجل «${label}». ${extra}` : `اتسجل «${label}».`;
      return { kind: 'done', order, message: logged ? message : `${message} (بس ما اتضافش لتقرير المسح)` };
    }
  }
}
