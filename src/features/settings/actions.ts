'use server';
import { revalidatePath } from 'next/cache';
import { denied } from '@/lib/auth';
import { fetchAreas, testKey } from '@/lib/bosta/client';
import { governorateFor } from '@/lib/bosta/governorates';
import { encryptSecret, hasMasterKey } from '@/lib/crypto';
import { getGovernorates } from '@/lib/data/refs';
import { friendlyError, type FormState } from '@/lib/form';
import { bool, str } from '@/lib/formdata';
import { getIntegration, PACKAGE_TYPES, readKey, type IntegrationConfig, type Provider } from '@/lib/integrations';
import { createClient } from '@/lib/supabase/server';

const NO_MASTER = 'ضيف متغير SETTINGS_ENCRYPTION_KEY (32 حرف أو أكتر) في Vercel واعمل Redeploy الأول';

/** Keeps the stored key when the field is left empty. */
async function save(provider: Provider, newKey: string, config: IntegrationConfig): Promise<FormState> {
  const supabase = await createClient();
  const current = await getIntegration(supabase, provider);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const row: Record<string, unknown> = { provider, config: { ...current.config, ...config }, updated_at: new Date().toISOString(), updated_by: user?.id ?? null };
  if (newKey) {
    if (!hasMasterKey()) return { error: NO_MASTER };
    if (newKey.length < 16 || /\s/.test(newKey)) return { error: 'المفتاح شكله ناقص، انسخه كامل من غير مسافات' };
    row.secret_enc = encryptSecret(newKey, provider);
    row.secret_hint = newKey.slice(-4);
  }
  const { error } = await supabase.from('integration_settings').upsert(row, { onConflict: 'provider' });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function saveBostaSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const packageType = str(fd, 'package_type') ?? '';
  const location = str(fd, 'business_location_id') ?? '';
  const carrier = str(fd, 'carrier_id') ?? '';
  if (!PACKAGE_TYPES.some((p) => p.value === packageType)) return { error: 'اختر حجم الطرد' };
  if (location && !/^[\w-]{3,64}$/.test(location)) return { error: 'معرّف مكان الاستلام غير صحيح' };
  return save('bosta', str(fd, 'api_key') ?? '', {
    package_type: packageType,
    business_location_id: location,
    carrier_id: carrier,
    allow_open: bool(fd, 'allow_open'),
    flex_fee: bool(fd, 'flex_fee'),
  });
}

export async function saveAiSettings(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const model = str(fd, 'model') ?? '';
  if (model && !/^claude-[a-z0-9-]{3,60}$/.test(model)) return { error: 'اسم الموديل غير صحيح' };
  return save('ai', str(fd, 'api_key') ?? '', { model });
}

export async function removeKey(provider: Provider): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (provider !== 'bosta' && provider !== 'ai') return { error: 'غير معروف' };
  const { error } = await (await createClient()).from('integration_settings').update({ secret_enc: null, secret_hint: null }).eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function testBostaKey(_prev: FormState, _fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const key = readKey(await getIntegration(await createClient(), 'bosta'), 'bosta');
  if ('error' in key) return { error: key.error };
  const res = await testKey(key.key);
  return 'error' in res ? { error: res.error } : { ok: true };
}

/** Copies Bosta's cities and districts into the database. Governorate links chosen by hand are kept. */
export async function syncBostaAreas(_prev: FormState, _fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  let areas: Awaited<ReturnType<typeof fetchAreas>>;
  try {
    areas = await fetchAreas();
  } catch {
    return { error: 'تعذر سحب القائمة من بوسطة، حاول تاني' };
  }
  if (!areas.cities.length || !areas.districts.length) return { error: 'بوسطة رجعت قائمة فاضية، القائمة المحفوظة زي ما هي' };

  const supabase = await createClient();
  const stamp = new Date().toISOString();
  const governorates = await getGovernorates();
  const { data: existing, error: readErr } = await supabase.from('bosta_cities').select('id,governorate_id');
  if (readErr) return { error: friendlyError(readErr) };
  const linked = new Map((existing ?? []).map((c) => [c.id as string, c.governorate_id as number | null]));
  const cityRows = areas.cities.map((c) => ({ id: c.id, name: c.name, name_ar: c.nameAr, governorate_id: linked.get(c.id) ?? governorateFor(c, governorates), updated_at: stamp }));
  const cities = await supabase.from('bosta_cities').upsert(cityRows, { onConflict: 'id' });
  if (cities.error) return { error: friendlyError(cities.error) };

  const rows = areas.districts.map((d) => ({
    id: d.id,
    city_id: d.cityId,
    zone_id: d.zoneId,
    zone_name: d.zoneName,
    zone_name_ar: d.zoneNameAr,
    name: d.name,
    name_ar: d.nameAr,
    drop_off: d.dropOff,
    updated_at: stamp,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const res = await supabase.from('bosta_districts').upsert(rows.slice(i, i + 500), { onConflict: 'id' });
    if (res.error) return { error: friendlyError(res.error) };
  }
  // Districts Bosta no longer lists stay (old addresses point to them) but can't be chosen.
  const gone = await supabase.from('bosta_districts').update({ drop_off: false }).lt('updated_at', stamp);
  if (gone.error) return { error: friendlyError(gone.error) };
  const saved = await save('bosta', '', { synced_at: stamp });
  if (saved?.error) return saved;
  return { ok: true };
}

export async function linkCity(cityId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const governorate = Number(fd.get('governorate_id')) || null;
  const { error } = await (await createClient()).from('bosta_cities').update({ governorate_id: governorate }).eq('id', cityId);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}
