import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { RateForm } from '@/features/shipping/components/RateForm';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { saveRate } from '@/features/shipping/actions';

export const dynamic = 'force-dynamic';

export default async function NewRatePage({ searchParams }: { searchParams: Promise<{ carrier?: string }> }) {
  if (!(await allowed('shipping.edit'))) return <NoAccess />;
  const sp = await searchParams;
  const [carriers, governorates] = await Promise.all([getCarriers(), getGovernorates()]);
  return (
    <>
      <PageHeader title="سعر شحن جديد" />
      <RateForm carriers={carriers} governorates={governorates} defaultCarrierId={sp.carrier} action={saveRate.bind(null, null)} />
    </>
  );
}
