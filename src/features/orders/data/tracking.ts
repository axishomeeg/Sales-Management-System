import type { SupabaseClient } from '@supabase/supabase-js';

/** The AWB number of an order: the one Bosta gave, otherwise the one typed on its shipment. */
export async function trackingOf(supabase: SupabaseClient, orderId: string): Promise<string | null> {
  const [order, shipment] = await Promise.all([
    supabase.from('orders').select('bosta_tracking').eq('id', orderId).maybeSingle(),
    supabase.from('shipments').select('tracking_number').eq('order_id', orderId).neq('shipment_type', 'return_to_sender').not('tracking_number', 'is', null).order('created_at').limit(1),
  ]);
  return order.data?.bosta_tracking ?? shipment.data?.[0]?.tracking_number ?? null;
}
