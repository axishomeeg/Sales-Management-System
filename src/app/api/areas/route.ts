import { allowed } from '@/lib/auth';
import { getDistrictOptions } from '@/lib/data/areas';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/** Districts of one governorate, for the hierarchical area selector. */
export async function GET(request: Request) {
  if (!(await allowed('orders.view')) && !(await allowed('customers.view'))) return Response.json({ error: 'forbidden' }, { status: 403 });
  const governorate = Number(new URL(request.url).searchParams.get('governorate'));
  if (!Number.isInteger(governorate) || governorate <= 0) return Response.json({ districts: [] });
  try {
    return Response.json({ districts: await getDistrictOptions(await createClient(), governorate) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ error: 'تعذر قراءة المناطق' }, { status: 500 });
  }
}
