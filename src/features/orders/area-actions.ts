'use server';
import { revalidatePath } from 'next/cache';
import { allowed } from '@/lib/auth';
import { districtInGovernorate } from '@/lib/data/areas';
import { friendlyError, type FormState } from '@/lib/form';
import { createClient } from '@/lib/supabase/server';

export async function setCustomerDistrict(customerId: string, districtId: string, governorateId: number): Promise<FormState> {
  if (!(await allowed('orders.edit')) && !(await allowed('customers.edit'))) return { error: 'ليس لديك صلاحية لتعديل العنوان' };
  const supabase = await createClient();
  const name = await districtInGovernorate(supabase, districtId, governorateId);
  if (!name) return { error: 'المنطقة دي مش تابعة للمحافظة' };
  const { data, error } = await supabase.from('customers').update({ bosta_district_id: districtId, area: name, governorate_id: governorateId }).eq('id', customerId).select('id');
  if (error) return { error: friendlyError(error) };
  if (!data?.length) return { error: 'لم يتم التعديل' };
  revalidatePath('/orders');
  revalidatePath('/orders/confirm');
  return { ok: true };
}
