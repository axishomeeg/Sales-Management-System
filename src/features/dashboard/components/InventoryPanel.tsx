// Loads on its own, so the figures on top appear first (wrapped in <Suspense> by the page).
import { InventoryGauge } from '@/features/dashboard/components/InventoryGauge';
import { getInventory } from '@/features/dashboard/data';
import { createClient } from '@/lib/supabase/server';

export async function InventoryPanel() {
  return <InventoryGauge data={await getInventory(await createClient())} />;
}
