import type { SupabaseClient } from '@supabase/supabase-js';
import type { DistrictOption } from '@/lib/area-match';
import { fetchAll } from '@/lib/fetch-all';

type Row = { id: string; name: string; name_ar: string | null; zone_name: string | null; zone_name_ar: string | null };

/** Districts Bosta delivers to inside one of our governorates. */
export async function getDistrictOptions(supabase: SupabaseClient, governorateId: number): Promise<DistrictOption[]> {
  const rows = await fetchAll<Row>((a, b) =>
    supabase
      .from('bosta_districts')
      .select('id,name,name_ar,zone_name,zone_name_ar,bosta_cities!inner(governorate_id)')
      .eq('bosta_cities.governorate_id', governorateId)
      .eq('drop_off', true)
      .order('zone_name_ar')
      .order('name_ar')
      .order('id')
      .range(a, b),
  );
  return rows.map((r) => ({ id: r.id, name: r.name, alt: r.name_ar, zone: r.zone_name, zoneAlt: r.zone_name_ar }));
}

/** The district's display name if it really belongs to that governorate, otherwise null. */
export async function districtInGovernorate(supabase: SupabaseClient, districtId: string, governorateId: number): Promise<string | null> {
  const { data } = await supabase
    .from('bosta_districts')
    .select('name,name_ar,bosta_cities!inner(governorate_id)')
    .eq('id', districtId)
    .eq('bosta_cities.governorate_id', governorateId)
    .maybeSingle();
  return data ? (data.name_ar ?? data.name) : null;
}
