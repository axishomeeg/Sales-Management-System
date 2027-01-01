import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { RateForm } from '@/features/shipping/components/RateForm';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import type { ShippingRate } from '@/lib/types';
import { saveRate } from '@/features/shipping/actions';

export const dynamic = 'force-dynamic';

export default async function EditRatePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('shipping.edit'))) return <NoAccess />;
  const { id } = await params;
  const { data } = await (await createClient()).from('shipping_rates').select('*').eq('id', id).maybeSingle();
  if (!data) notFound();
  const [carriers, governorates] = await Promise.all([getCarriers(), getGovernorates()]);
  return (
    <>
      <PageHeader title="تعديل سعر شحن" subtitle="تعديل سعر قديم يغيّر حساب الطلبات الجديدة فقط. لتغيير الأسعار من تاريخ معين أضف سعرًا جديدًا بتاريخ سريان." />
      <RateForm rate={data as ShippingRate} carriers={carriers} governorates={governorates} action={saveRate.bind(null, id)} />
    </>
  );
}
