import { ActionForm } from '@/components/ui/forms';
import { Field } from '@/components/ui';
import type { FormState } from '@/lib/form';
import type { Product } from '@/lib/types';

export function ProductForm({ product, action, readOnly, showCost, hasSiblings }: { hasSiblings?: boolean; readOnly?: boolean; showCost: boolean; product?: Product | null; action: (prev: FormState, fd: FormData) => Promise<FormState> }) {
  return (
    <ActionForm action={action} submitLabel={product ? 'حفظ التعديلات' : 'إضافة المنتج'} className="card" readOnly={readOnly}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="كود المنتج (SKU) *">
          <input name="sku" required defaultValue={product?.sku ?? ''} className="input" dir="ltr" />
        </Field>
        <Field label="اسم المنتج *">
          <input name="product_name" required defaultValue={product?.product_name ?? ''} className="input" />
        </Field>
        <Field label="اسم النسخة (بيظهر في الطلبات)" hint="مثال: ميموري فوم - رمادي - كبير">
          <input name="variant_name" defaultValue={product?.variant_name ?? ''} className="input" />
        </Field>
        <Field label="اللون">
          <input name="color" defaultValue={product?.color ?? ''} className="input" />
        </Field>
        <Field label="المقاس / الموديل">
          <input name="model_size" defaultValue={product?.model_size ?? ''} className="input" />
        </Field>
        {showCost && (
          <Field label="تكلفة الشراء (للوحدة)">
            <input name="purchase_cost" type="number" step="0.01" min={0} defaultValue={product?.purchase_cost ?? 0} className="input" />
          </Field>
        )}
        <Field label="سعر البيع الأساسي">
          <input name="base_sale_price" type="number" step="0.01" min={0} defaultValue={product?.base_sale_price ?? 0} className="input" />
        </Field>
        <Field label="سعر البيع بعد الخصم" hint="يُستخدم بدل الأساسي إن وُجد">
          <input name="discounted_sale_price" type="number" step="0.01" min={0} defaultValue={product?.discounted_sale_price ?? ''} className="input" />
        </Field>
        <Field label="رصيد أول المدة">
          <input name="opening_stock" type="number" step="1" defaultValue={product?.opening_stock ?? 0} className="input" />
        </Field>
        <Field label="حد إعادة الطلب (أقل رصيد)">
          <input name="minimum_stock" type="number" step="1" min={0} defaultValue={product?.minimum_stock ?? 0} className="input" />
        </Field>
        <label className="flex items-center gap-2 pt-6 text-sm">
          <input type="checkbox" name="active" defaultChecked={product?.active ?? true} /> منتج نشط
        </label>
        <label className="flex items-center gap-2 pt-6 text-sm">
          <input type="checkbox" name="deduct_stock_on_fulfillment" defaultChecked={product?.deduct_stock_on_fulfillment ?? true} /> يخصم من المخزون عند الشحن
        </label>
        {hasSiblings && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-4">
            <input type="checkbox" name="apply_to_all" defaultChecked /> طبّق «اسم المنتج» و«الوصف» على كل الموديلات والألوان
          </label>
        )}
        <Field label="رابط صورة المنتج" hint="رابط https مباشر للصورة، بيتبعت لبوسطة لما العميل يكون مسموح له يفتح الشحنة" className="sm:col-span-2 lg:col-span-4">
          <input name="image_url" type="url" defaultValue={product?.image_url ?? ''} className="input" dir="ltr" placeholder="https://" />
        </Field>
        <Field label="وصف" className="sm:col-span-2 lg:col-span-4">
          <textarea name="description" rows={2} defaultValue={product?.description ?? ''} className="input" />
        </Field>
      </div>
    </ActionForm>
  );
}
