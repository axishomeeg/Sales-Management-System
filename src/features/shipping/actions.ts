'use server';
import { fetchAll } from '@/lib/fetch-all';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { numOr0, str } from '@/lib/formdata';
import { round2 } from '@/lib/pricing';

export async function addCarrier(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('shipping.edit');
  if (no) return no;
  const name = str(fd, 'name');
  if (!name) return { error: 'اسم الشركة مطلوب' };
  const { error } = await (await createClient()).from('shipping_carriers').insert({ name, notes: str(fd, 'notes'), return_standalone: fd.get('return_standalone') === 'on' });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/shipping');
  return { ok: true };
}

export async function setCarrierActive(id: string, active: boolean): Promise<FormState> {
  const no = await denied('shipping.edit');
  if (no) return no;
  const { error } = await (await createClient()).from('shipping_carriers').update({ active }).eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/shipping');
  return { ok: true };
}

export async function setCarrierReturnPolicy(id: string, standalone: boolean): Promise<FormState> {
  const no = await denied('shipping.edit');
  if (no) return no;
  const { error } = await (await createClient()).from('shipping_carriers').update({ return_standalone: standalone }).eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/shipping');
  return { ok: true };
}

export async function saveRate(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('shipping.edit');
  if (no) return no;
  const carrier = str(fd, 'carrier_id');
  const gov = Number(str(fd, 'governorate_id'));
  if (!carrier || !gov) return { error: 'اختر الشركة والمحافظة' };
  const taxPct = numOr0(fd, 'tax_percent');
  if (taxPct < 0 || taxPct > 100) return { error: 'نسبة الضريبة غير صحيحة' };
  const row = {
    carrier_id: carrier,
    governorate_id: gov,
    effective_from: str(fd, 'effective_from'),
    delivery_base_cost: numOr0(fd, 'delivery_base_cost'),
    opening_fee: numOr0(fd, 'opening_fee'),
    tax_rate: taxPct / 100,
    customer_shipping_price: numOr0(fd, 'customer_shipping_price'),
    return_base_cost: numOr0(fd, 'return_base_cost'),
    exchange_base_cost: numOr0(fd, 'exchange_base_cost'),
    pickup_base_cost: numOr0(fd, 'pickup_base_cost'),
    notes: str(fd, 'notes'),
  };
  const supabase = await createClient();
  const res = id ? await supabase.from('shipping_rates').update(row).eq('id', id) : await supabase.from('shipping_rates').insert(row);
  if (res.error) return { error: friendlyError(res.error) };
  revalidatePath('/shipping');
  redirect(`/shipping?carrier=${carrier}`);
}

export async function deleteRate(id: string, carrierId: string): Promise<FormState> {
  const no = await denied('shipping.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('shipping_rates').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/shipping');
  redirect(`/shipping?carrier=${carrierId}`);
}

/**
 * Copies the currently effective rates of a carrier to a new effective date, optionally raising every price by a percentage.
 * Old orders keep using the old rows because the rate is looked up by order date.
 */
export async function cloneRates(carrierId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('shipping.edit');
  if (no) return no;
  const date = str(fd, 'effective_from');
  const pct = numOr0(fd, 'increase_percent');
  if (!date) return { error: 'تاريخ السريان الجديد مطلوب' };
  const supabase = await createClient();
  const data = await fetchAll<any>((a, b) =>
    supabase.from('shipping_rates').select('*').eq('carrier_id', carrierId).lte('effective_from', date).order('effective_from', { ascending: false }).order('id').range(a, b),
  );
  const latest = new Map<number, any>();
  data.forEach((r) => {
    if (!latest.has(r.governorate_id)) latest.set(r.governorate_id, r);
  });
  if (latest.size === 0) return { error: 'لا توجد أسعار سابقة لنسخها' };
  // Skip governorates that already have a price on that date (pressing the button twice).
  for (const [gov, r] of latest) if (r.effective_from === date) latest.delete(gov);
  if (latest.size === 0) return { error: 'توجد أسعار بهذا التاريخ بالفعل' };
  const k = 1 + pct / 100;
  const rows = [...latest.values()].map((r) => ({
    carrier_id: r.carrier_id,
    governorate_id: r.governorate_id,
    effective_from: date,
    delivery_base_cost: round2(r.delivery_base_cost * k),
    opening_fee: r.opening_fee,
    tax_rate: r.tax_rate,
    customer_shipping_price: r.customer_shipping_price,
    return_base_cost: round2(r.return_base_cost * k),
    exchange_base_cost: round2(r.exchange_base_cost * k),
    pickup_base_cost: round2(r.pickup_base_cost * k),
    notes: pct ? `نسخة من السعر السابق بزيادة ${pct}%` : 'نسخة من السعر السابق',
  }));
  const { error: insErr } = await supabase.from('shipping_rates').insert(rows);
  if (insErr) return { error: friendlyError(insErr) };
  revalidatePath('/shipping');
  return { ok: true };
}
