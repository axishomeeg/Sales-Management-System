import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { VariantsForm } from '@/features/products/components/VariantsForm';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function NewProductPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  if (!(await allowed('products.edit')) || !(await allowed('finance'))) return <NoAccess />;
  const { from } = await searchParams;
  // "Add a model / colour" to an existing product keeps its name.
  const { data: base } = from
    ? await (await createClient()).from('products').select('product_name,description,deduct_stock_on_fulfillment').eq('id', from).maybeSingle()
    : { data: null };
  return (
    <>
      <PageHeader
        title={base ? `موديل / لون جديد — ${base.product_name}` : 'منتج جديد'}
        subtitle="ضيف كل الموديلات والألوان مرة واحدة. كل سطر له كود وتكلفة وسعر ومخزون لوحده."
      />
      <VariantsForm
        key={from ?? 'new'}
        adding={Boolean(base)}
        name={base?.product_name ?? ''}
        description={base?.description ?? ''}
        deduct={base?.deduct_stock_on_fulfillment ?? true}
      />
    </>
  );
}
