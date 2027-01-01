import { fetchAll } from '@/lib/fetch-all';
import { createClient } from '@/lib/supabase/server';
import type { ProductOption } from './components/PurchaseForm';

/** Suppliers and products for the invoice form. Stopped ones stay only if the invoice already uses them. */
export async function getPurchaseOptions(keep: { supplier?: string | null; products?: string[] } = {}) {
  const db = await createClient();
  const [suppliers, products, costs] = await Promise.all([
    db.from('suppliers').select('id,name,active').order('name'),
    fetchAll<any>((a, b) => db.from('products').select('id,sku,product_name,variant_name,active').order('product_name').order('id').range(a, b)),
    fetchAll<any>((a, b) => db.from('v_product_costs').select('product_id,purchase_cost').order('product_id').range(a, b)),
  ]);
  const cost = new Map(costs.map((c) => [c.product_id, Number(c.purchase_cost)]));
  const used = new Set(keep.products ?? []);
  return {
    suppliers: ((suppliers.data ?? []) as any[]).filter((s) => s.active || s.id === keep.supplier).map((s) => ({ id: s.id as string, name: s.name as string })),
    products: products
      .filter((p) => p.active || used.has(p.id))
      .map((p): ProductOption => ({ id: p.id, label: `${p.product_name}${p.variant_name ? ` - ${p.variant_name}` : ''} (${p.sku})`, cost: cost.get(p.id) ?? 0 })),
  };
}
