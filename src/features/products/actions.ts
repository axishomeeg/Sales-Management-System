'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';
import { allowed, denied } from '@/lib/auth';
import { friendlyError, type FormState } from '@/lib/form';
import { bool, numOr0, numOrNull, str } from '@/lib/formdata';
import { today } from '@/lib/format';
import { MANUAL_MOVEMENTS } from '@/lib/constants';

const money = z.number().min(0, 'الأسعار لا يمكن أن تكون سالبة').max(10_000_000);
const IMAGE_ERROR = 'رابط الصورة لازم يبدأ بـ https:// ومن غير مسافات';
const imageUrl = z.string().trim().max(600).regex(/^(https:\/\/\S+)?$/, IMAGE_ERROR);
const variantsSchema = z.object({
  product_name: z.string().trim().min(1, 'اسم المنتج مطلوب').max(150),
  description: z.string().trim().max(2000),
  deduct_stock_on_fulfillment: z.boolean(),
  variants: z
    .array(
      z.object({
        sku: z.string().trim().min(1, 'كل موديل لازم له كود SKU').max(60),
        model: z.string().trim().max(120),
        color: z.string().trim().max(60),
        size: z.string().trim().max(60),
        purchase_cost: money,
        base_sale_price: money,
        discounted_sale_price: money.nullable(),
        opening_stock: z.number().int().min(-100_000).max(1_000_000),
        minimum_stock: z.number().int().min(0).max(1_000_000),
        image_url: imageUrl,
      }),
    )
    .min(1, 'ضيف موديل واحد على الأقل')
    .max(100),
});
export type VariantsPayload = z.infer<typeof variantsSchema>;

/** One product with all its models / colours: every row is its own SKU with its own cost, price and stock. */
export async function createVariants(payload: VariantsPayload): Promise<FormState> {
  const no = await denied('products.edit', 'finance');
  if (no) return no;
  const parsed = variantsSchema.safeParse(payload);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'راجع البيانات' };
  const p = parsed.data;
  const rows = p.variants.map((v) => ({
    sku: v.sku.toUpperCase(),
    product_name: p.product_name,
    // The name shown in orders and reports, so two colours never look the same.
    variant_name: [v.model, v.color, v.size].filter(Boolean).join(' - ') || null,
    color: v.color || null,
    model_size: v.size || null,
    purchase_cost: v.purchase_cost,
    base_sale_price: v.base_sale_price,
    discounted_sale_price: v.discounted_sale_price,
    opening_stock: v.opening_stock,
    minimum_stock: v.minimum_stock,
    active: true,
    deduct_stock_on_fulfillment: p.deduct_stock_on_fulfillment,
    description: p.description || null,
    image_url: v.image_url || null,
  }));
  const skus = rows.map((r) => r.sku);
  const repeated = skus.find((s, i) => skus.indexOf(s) !== i);
  if (repeated) return { error: `الكود ${repeated} متكرر، كل موديل لازم له كود مختلف` };

  const supabase = await createClient();
  const [taken, siblings] = await Promise.all([
    supabase.from('products').select('sku').in('sku', skus),
    supabase.from('products').select('variant_name').eq('product_name', p.product_name),
  ]);
  if (taken.data?.length) return { error: `الكود ${taken.data.map((t) => t.sku).join('، ')} مستخدم قبل كده` };
  const names = [...(siblings.data ?? []).map((s) => s.variant_name ?? ''), ...rows.map((r) => r.variant_name ?? '')];
  if (names.length > 1 && names.some((n, i) => names.indexOf(n) !== i)) return { error: 'كل موديل لازم يتميز بالموديل أو اللون أو المقاس عن الباقي' };

  // One insert: either every variant is saved or none of them.
  const { data, error } = await supabase.from('products').insert(rows).select('id,sku');
  if (error) return { error: friendlyError(error) };
  revalidatePath('/products');
  redirect(`/products/${data.find((d) => d.sku === rows[0]!.sku)!.id}`);
}

export async function saveProduct(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('products.edit');
  if (no) return no;
  const sku = str(fd, 'sku')?.toUpperCase();
  const name = str(fd, 'product_name');
  if (!sku || !name) return { error: 'كود المنتج (SKU) واسم المنتج مطلوبان' };
  const cost = numOr0(fd, 'purchase_cost');
  const price = numOr0(fd, 'base_sale_price');
  const disc = numOrNull(fd, 'discounted_sale_price');
  if (cost < 0 || price < 0 || (disc !== null && disc < 0)) return { error: 'الأسعار لا يمكن أن تكون سالبة' };
  const image = imageUrl.safeParse(str(fd, 'image_url') ?? '');
  if (!image.success) return { error: IMAGE_ERROR };
  const finance = await allowed('finance');
  if (!id && !finance) return { error: 'إضافة منتج جديد تحتاج صلاحية الأرباح والتكلفة' };
  const row = {
    sku,
    product_name: name,
    variant_name: str(fd, 'variant_name'),
    color: str(fd, 'color'),
    model_size: str(fd, 'model_size'),
    ...(finance ? { purchase_cost: cost } : {}),
    base_sale_price: price,
    discounted_sale_price: disc,
    opening_stock: numOr0(fd, 'opening_stock'),
    minimum_stock: numOr0(fd, 'minimum_stock'),
    active: bool(fd, 'active'),
    deduct_stock_on_fulfillment: bool(fd, 'deduct_stock_on_fulfillment'),
    description: str(fd, 'description'),
    image_url: image.data || null,
  };
  const supabase = await createClient();
  if (id) {
    const { data: before } = await supabase.from('products').select('product_name').eq('id', id).maybeSingle();
    const { error } = await supabase.from('products').update(row).eq('id', id);
    if (error) return { error: friendlyError(error) };
    if (bool(fd, 'apply_to_all') && before) {
      const all = await supabase.from('products').update({ product_name: name, description: row.description }).eq('product_name', before.product_name);
      if (all.error) return { error: friendlyError(all.error) };
    }
    revalidatePath('/products');
    revalidatePath(`/products/${id}`);
    return { ok: true };
  }
  const { data, error } = await supabase.from('products').insert(row).select('id').single();
  if (error) return { error: friendlyError(error) };
  revalidatePath('/products');
  redirect(`/products/${data.id}`);
}

export async function deleteProduct(id: string): Promise<FormState> {
  const no = await denied('products.edit', 'delete');
  if (no) return no;
  const { error } = await (await createClient()).from('products').delete().eq('id', id);
  if (error) return { error: error.code === '23503' ? 'المنتج مستخدم في طلبات أو حركات مخزون، يمكنك إيقافه بدل حذفه.' : friendlyError(error) };
  revalidatePath('/products');
  redirect('/products');
}

/** New effective-dated price: old orders keep the snapshot stored on their items. */
export async function addPriceChange(productId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('products.edit', 'finance');
  if (no) return no;
  const from = str(fd, 'effective_from');
  if (!from) return { error: 'تاريخ سريان السعر مطلوب' };
  const row = {
    product_id: productId,
    effective_from: from,
    purchase_cost: numOr0(fd, 'purchase_cost'),
    base_sale_price: numOr0(fd, 'base_sale_price'),
    discounted_sale_price: numOrNull(fd, 'discounted_sale_price'),
    notes: str(fd, 'notes'),
  };
  const supabase = await createClient();
  const { error } = await supabase.rpc('save_price_change', {
    p_product: row.product_id,
    p_from: row.effective_from,
    p_cost: row.purchase_cost,
    p_price: row.base_sale_price,
    p_discounted: row.discounted_sale_price,
    p_notes: row.notes,
  });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/products/${productId}`);
  return { ok: true };
}

export async function deletePriceChange(productId: string, id: string): Promise<FormState> {
  const no = await denied('products.edit', 'finance');
  if (no) return no;
  const { error } = await (await createClient()).from('product_price_history').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/products/${productId}`);
  return { ok: true };
}

export async function addMovement(productId: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('products.edit');
  if (no) return no;
  const kind = MANUAL_MOVEMENTS.find((m) => m.value === str(fd, 'kind'));
  const qty = numOr0(fd, 'quantity');
  if (!kind) return { error: 'اختر نوع الحركة' };
  if (!(qty > 0)) return { error: 'الكمية يجب أن تكون أكبر من صفر' };
  const { error } = await (await createClient())
    .from('inventory_transactions')
    .insert({
      product_id: productId,
      transaction_date: str(fd, 'transaction_date') ?? today(),
      movement_type: kind.type,
      quantity_change: kind.sign * qty,
      notes: str(fd, 'notes'),
    });
  if (error) return { error: friendlyError(error) };
  revalidatePath(`/products/${productId}`);
  revalidatePath('/products');
  return { ok: true };
}
