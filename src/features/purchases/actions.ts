'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { bool, numOr0, numOrNull, str } from '@/lib/formdata';
import { today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { COST_METHODS, MAX_ATTACHMENT_BYTES } from './constants';

const refresh = (id?: string) => {
  revalidatePath('/purchases');
  revalidatePath('/suppliers', 'layout');
  revalidatePath('/products', 'layout');
  if (id) revalidatePath(`/purchases/${id}`);
};

type Line = {
  product_id: string;
  quantity_received: number;
  quantity_defective: number;
  unit_cost: number;
  units_per_carton: number | null;
  line_notes: string;
};

function readLines(raw: string | null): Line[] | null {
  try {
    const list = JSON.parse(raw ?? '[]') as Record<string, unknown>[];
    if (!Array.isArray(list) || list.length > 200) return null;
    return list.map((l) => ({
      product_id: String(l.product_id ?? ''),
      quantity_received: Number(l.quantity_received) || 0,
      quantity_defective: Number(l.quantity_defective) || 0,
      unit_cost: Number(l.unit_cost),
      units_per_carton: Number(l.units_per_carton) > 0 ? Number(l.units_per_carton) : null,
      line_notes: String(l.line_notes ?? '').slice(0, 300),
    }));
  } catch {
    return null;
  }
}

/** Creates or edits an invoice. A new one can also be received and part-paid in the same step. */
export async function savePurchase(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const lines = readLines(str(fd, 'items'));
  if (!lines) return { error: 'أصناف الفاتورة مش مقروءة، حدّث الصفحة وجرّب تاني' };
  if (lines.some((l) => !l.product_id || !Number.isFinite(l.unit_cost))) {
    // A received invoice posts no lines, so this only catches a half-filled draft.
    return { error: 'كل صنف محتاج منتج وكمية وسعر شراء' };
  }
  const header = {
    supplier_id: str(fd, 'supplier_id'),
    purchase_date: str(fd, 'purchase_date'),
    invoice_number: str(fd, 'invoice_number'),
    payment_method: str(fd, 'payment_method'),
    discount_amount: numOr0(fd, 'discount_amount'),
    extra_costs: numOr0(fd, 'extra_costs'),
    extra_to_supplier: bool(fd, 'extra_to_supplier'),
    notes: str(fd, 'notes'),
  };
  const paid = id ? 0 : numOr0(fd, 'paid_now');
  if (paid < 0) return { error: 'المدفوع لا يمكن أن يكون بالسالب' };
  if (paid > 0) {
    const gross = lines.reduce((s, l) => s + Math.round(l.quantity_received * l.unit_cost * 100) / 100, 0);
    const total = gross - header.discount_amount + (header.extra_to_supplier ? header.extra_costs : 0);
    if (paid > total + 0.001) return { error: 'المدفوع أكبر من إجمالي الفاتورة' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('purchase_save', { p_id: id, p_header: header, p_items: lines });
  if (error) return { error: friendlyError(error) };
  if (id) {
    refresh(id);
    return { ok: true };
  }

  const newId = data as string;
  const problems: string[] = [];
  if (bool(fd, 'receive_now')) {
    const r = await supabase.rpc('purchase_receive', { p_id: newId });
    if (r.error) problems.push(friendlyError(r.error));
  }
  if (paid > 0) {
    const r = await supabase.rpc('supplier_pay', {
      p_supplier: header.supplier_id,
      p_purchase: newId,
      p_kind: 'payment',
      p_amount: paid,
      p_date: header.purchase_date ?? today(),
      p_method: header.payment_method === 'آجل' ? null : header.payment_method,
      p_note: null,
    });
    if (r.error) problems.push(friendlyError(r.error));
  }
  refresh(newId);
  redirect(problems.length ? `/purchases/${newId}?warn=${encodeURIComponent(problems.join(' — '))}` : `/purchases/${newId}`);
}

async function run(fn: string, args: Record<string, unknown>, id?: string): Promise<FormState> {
  const { error } = await (await createClient()).rpc(fn, args);
  if (error) return { error: friendlyError(error) };
  refresh(id);
  return { ok: true };
}

export async function receivePurchase(id: string): Promise<FormState> {
  return (await denied('finance')) ?? run('purchase_receive', { p_id: id }, id);
}

export async function unreceivePurchase(id: string): Promise<FormState> {
  return (await denied('finance')) ?? run('purchase_unreceive', { p_id: id }, id);
}

export async function deletePurchase(id: string): Promise<FormState> {
  const no = await denied('finance', 'delete');
  if (no) return no;
  const res = await run('purchase_delete', { p_id: id });
  if (res?.error) return res;
  redirect('/purchases');
}

export async function returnToSupplier(id: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const item = str(fd, 'item_id');
  if (!item) return { error: 'اختار الصنف' };
  return run('purchase_return', { p_item: item, p_quantity: numOrNull(fd, 'quantity'), p_date: str(fd, 'returned_on'), p_reason: str(fd, 'reason') }, id);
}

export async function voidReturn(id: string, returnId: string, reason: string): Promise<FormState> {
  return (await denied('finance', 'delete')) ?? run('purchase_return_void', { p_return: returnId, p_reason: reason }, id);
}

/** purchaseId = null records money on the supplier's account, not against one invoice. */
export async function paySupplier(supplierId: string, purchaseId: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  return run(
    'supplier_pay',
    {
      p_supplier: supplierId,
      p_purchase: purchaseId,
      p_kind: str(fd, 'kind') === 'refund' ? 'refund' : 'payment',
      p_amount: numOrNull(fd, 'amount'),
      p_date: str(fd, 'paid_on'),
      p_method: str(fd, 'method'),
      p_note: str(fd, 'note'),
    },
    purchaseId ?? undefined,
  );
}

export async function voidPayment(purchaseId: string | null, paymentId: string, reason: string): Promise<FormState> {
  return (await denied('finance', 'delete')) ?? run('supplier_payment_void', { p_id: paymentId, p_reason: reason }, purchaseId ?? undefined);
}

/** The first bytes decide the file type: the browser's word for it is not trusted. */
function sniff(b: Buffer): string | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (b.length > 4 && b.toString('ascii', 0, 4) === '%PDF') return 'application/pdf';
  return null;
}

export async function addAttachment(purchaseId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const data = str(fd, 'data');
  if (!data) return { error: 'اختار صورة أو ملف PDF' };
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES) return { error: 'الملف أكبر من المسموح (1.4 ميجا)' };
  const mime = sniff(bytes);
  if (!mime) return { error: 'المسموح صور (JPG أو PNG أو WEBP) أو PDF بس' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: me } = user ? await supabase.from('staff_members').select('full_name,email').eq('user_id', user.id).maybeSingle() : { data: null };
  const { error } = await supabase.from('purchase_attachments').insert({
    purchase_id: purchaseId,
    file_name: (str(fd, 'file_name') ?? 'مستند').slice(0, 120),
    mime,
    size_bytes: bytes.length,
    data: bytes.toString('base64'),
    created_by_name: me?.full_name ?? me?.email ?? null,
  });
  if (error) return { error: friendlyError(error) };
  refresh(purchaseId);
  return { ok: true };
}

export async function deleteAttachment(purchaseId: string, attachmentId: string): Promise<FormState> {
  const no = await denied('finance', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('purchase_attachments').delete().eq('id', attachmentId).eq('purchase_id', purchaseId);
  if (error) return { error: friendlyError(error) };
  refresh(purchaseId);
  return { ok: true };
}

export async function saveSupplier(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const name = str(fd, 'name');
  if (!name) return { error: 'اسم المورد مطلوب' };
  const row = { name, phone: str(fd, 'phone'), email: str(fd, 'email'), address: str(fd, 'address'), notes: str(fd, 'notes') };
  const supabase = await createClient();
  const { error } = id ? await supabase.from('suppliers').update(row).eq('id', id) : await supabase.from('suppliers').insert(row);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function setSupplierActive(id: string, active: boolean): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const { error } = await (await createClient()).from('suppliers').update({ active }).eq('id', id);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

export async function deleteSupplier(id: string): Promise<FormState> {
  const no = await denied('finance', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('suppliers').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  refresh();
  redirect('/suppliers');
}

export async function saveCostMethod(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('finance');
  if (no) return no;
  const method = str(fd, 'cost_method');
  if (!COST_METHODS.some((m) => m.value === method)) return { error: 'اختار طريقة حساب التكلفة' };
  const { error } = await (await createClient()).from('purchase_settings').update({ cost_method: method }).eq('id', true);
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}
