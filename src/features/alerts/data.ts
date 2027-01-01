import { cache } from 'react';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

/** Alerts the signed-in person should act on today: due postponements + shipments without a result for 7+ days. */
export const countAlerts = cache(async (): Promise<number> => {
  const [orders, shipments] = await Promise.all([allowed('orders.view'), allowed('shipments.view')]);
  const kinds = [...(orders ? ['followup'] : []), ...(orders || shipments ? ['overdue'] : [])];
  if (!kinds.length) return 0;
  const supabase = await createClient();
  const { count } = await supabase.from('v_order_alerts').select('id', { count: 'exact', head: true }).eq('is_due', true).in('kind', kinds);
  return count ?? 0;
});
