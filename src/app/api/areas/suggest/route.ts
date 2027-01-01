import { z } from 'zod';
import { aiPickDistrict } from '@/lib/ai';
import { isConfident, matchDistricts } from '@/lib/area-match';
import { allowed } from '@/lib/auth';
import { getDistrictOptions } from '@/lib/data/areas';
import { DEFAULT_AI_MODEL, getIntegration, readKey } from '@/lib/integrations';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const body = z.object({ address: z.string().trim().min(4).max(500), governorate: z.number().int().positive() });

/** Suggests the district written in an address: plain matching first, the AI only when that is not sure. */
export async function POST(request: Request) {
  if (!(await allowed('orders.edit')) && !(await allowed('customers.edit'))) return Response.json({ error: 'forbidden' }, { status: 403 });
  // A JSON content type cannot be sent by another site's plain form.
  if (!request.headers.get('content-type')?.includes('application/json')) return Response.json({ error: 'bad request' }, { status: 400 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ suggestions: [] });
  const { address, governorate } = parsed.data;

  const supabase = await createClient();
  const districts = await getDistrictOptions(supabase, governorate);
  if (!districts.length) return Response.json({ suggestions: [] });
  const local = matchDistricts(address, districts, 3);
  const pick = (ids: string[], by: 'text' | 'ai', note?: string) => ({
    suggestions: ids.flatMap((id) => {
      const d = districts.find((x) => x.id === id);
      return d ? [{ id: d.id, name: d.alt || d.name, zone: d.zoneAlt || d.zone }] : [];
    }),
    by,
    note,
  });
  if (isConfident(local)) return Response.json(pick([local[0]!.id], 'text'));

  const ai = await getIntegration(supabase, 'ai');
  let note: string | undefined;
  if (ai.hasKey) {
    const key = readKey(ai, 'ai');
    if ('error' in key) note = key.error;
    else {
      const { data: gov } = await supabase.from('governorates').select('name').eq('id', governorate).maybeSingle();
      const res = await aiPickDistrict(key.key, ai.config.model || DEFAULT_AI_MODEL, address, gov?.name ?? '', districts);
      if ('error' in res) note = res.error;
      else if (res.id) return Response.json(pick([res.id, ...local.map((m) => m.id).filter((id) => id !== res.id)].slice(0, 3), 'ai'));
    }
  }
  return Response.json(pick(local.map((m) => m.id), 'text', note));
}
