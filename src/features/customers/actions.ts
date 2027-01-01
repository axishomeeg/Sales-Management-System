'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { denied } from '@/lib/auth';
import { districtInGovernorate } from '@/lib/data/areas';
import { friendlyError, type FormState } from '@/lib/form';
import { numOrNull, str } from '@/lib/formdata';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';

export async function saveCustomer(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('customers.edit');
  if (no) return no;
  const phone = normalizePhone(str(fd, 'primary_phone'));
  if (!phone) return { error: 'رقم الهاتف الأساسي مطلوب' };
  if (!isValidEgyptianMobile(phone)) return { error: 'رقم الهاتف غير صحيح (مثال: 01012345678)' };
  const secondary = normalizePhone(str(fd, 'secondary_phone')) || null;
  const prob = numOrNull(fd, 'carrier_delivery_probability');
  if (prob !== null && (prob < 0 || prob > 100)) return { error: 'نسبة احتمال الاستلام يجب أن تكون بين 0 و100' };

  const row = {
    full_name: str(fd, 'full_name'),
    primary_phone: phone,
    secondary_phone: secondary,
    governorate_id: numOrNull(fd, 'governorate_id'),
    area: str(fd, 'area'),
    address: str(fd, 'address'),
    delivery_rating: str(fd, 'delivery_rating'),
    carrier_delivery_probability: prob,
    general_notes: str(fd, 'general_notes'),
  };
  const supabase = await createClient();
  const district = str(fd, 'bosta_district_id');
  const districtName = district && row.governorate_id ? await districtInGovernorate(supabase, district, row.governorate_id) : null;
  if (district && !districtName) return { error: 'منطقة بوسطة المختارة مش تابعة للمحافظة' };
  Object.assign(row, { bosta_district_id: district || null, area: row.area || districtName });
  if (id) {
    const { error } = await supabase.from('customers').update(row).eq('id', id);
    if (error) return { error: friendlyError(error) };
    revalidatePath('/customers');
    revalidatePath(`/customers/${id}`);
    return { ok: true };
  }
  const { data, error } = await supabase.from('customers').insert(row).select('id').single();
  if (error) return { error: friendlyError(error) };
  revalidatePath('/customers');
  redirect(`/customers/${data.id}`);
}

export async function addCustomerNote(customerId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('customers.edit');
  if (no) return no;
  const note = str(fd, 'note');
  if (!note) return { error: 'اكتب الملاحظة أولًا' };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { error } = await supabase.from('customer_notes').insert({ customer_id: customerId, note, created_by: user?.id ?? null });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/customers/${customerId}`);
  return { ok: true };
}

export async function deleteCustomerNote(customerId: string, noteId: string): Promise<FormState> {
  const no = await denied('customers.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('customer_notes').delete().eq('id', noteId);
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/customers/${customerId}`);
  return { ok: true };
}

export async function deleteCustomer(id: string): Promise<FormState> {
  const no = await denied('customers.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('customers').delete().eq('id', id);
  if (error) {
    return { error: error.code === '23503' ? 'لا يمكن حذف عميل لديه طلبات. احذف طلباته أولًا أو احتفظ به.' : friendlyError(error) };
  }
  revalidatePath('/customers');
  redirect('/customers');
}
