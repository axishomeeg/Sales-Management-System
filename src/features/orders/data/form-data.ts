import { createClient } from '@/lib/supabase/server';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { fetchAll } from '@/lib/fetch-all';
import type { PriceHistory, Product, ShippingRate } from '@/lib/types';

type OrderProduct = Pick<Product, 'id' | 'sku' | 'product_name' | 'variant_name' | 'base_sale_price' | 'discounted_sale_price'>;
type OrderPrice = Pick<PriceHistory, 'product_id' | 'effective_from' | 'base_sale_price' | 'discounted_sale_price'>;

/** Everything the order form needs on the client for instant price / shipping preview. */
export async function getOrderFormData() {
  const supabase = await createClient();
  const [carriers, governorates, products, history, rates] = await Promise.all([
    getCarriers(),
    getGovernorates(),
    fetchAll<OrderProduct>((a, b) => supabase.from('products').select('id,sku,product_name,variant_name,base_sale_price,discounted_sale_price,active').eq('active', true).order('product_name').order('variant_name').order('id').range(a, b)),
    fetchAll<OrderPrice>((a, b) => supabase.from('product_price_history').select('product_id,effective_from,base_sale_price,discounted_sale_price').order('id').range(a, b)),
    fetchAll<ShippingRate>((a, b) => supabase.from('shipping_rates').select('*').order('id').range(a, b)),
  ]);
  return { carriers, governorates, products, history, rates };
}
