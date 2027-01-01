import { PageHeader } from '@/components/ui';
import { NoAccess } from '@/components/ui/NoAccess';
import { savePurchase } from '@/features/purchases/actions';
import { PurchaseForm } from '@/features/purchases/components/PurchaseForm';
import { getPurchaseOptions } from '@/features/purchases/data';
import { allowed } from '@/lib/auth';
import { today } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function NewPurchasePage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const { supplier } = await searchParams;
  const { suppliers, products } = await getPurchaseOptions();
  return (
    <>
      <PageHeader title="فاتورة شراء جديدة" subtitle="المرجع بيتحدد تلقائي، وصورة فاتورة المورد بترفعها بعد الحفظ." />
      <PurchaseForm action={savePurchase.bind(null, null)} suppliers={suppliers} products={products} today={today()} supplierId={supplier} />
    </>
  );
}
