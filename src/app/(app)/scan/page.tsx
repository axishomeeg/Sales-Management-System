import Link from 'next/link';
import { NoAccess } from '@/components/ui/NoAccess';
import { ScanStation } from '@/features/scan/components/ScanStation';
import { PageHeader } from '@/components/ui';
import { allowed } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function ScanPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  if (!(await allowed('orders.edit')) && !(await allowed('shipments.edit'))) return <NoAccess />;
  const { mode } = await searchParams;
  return (
    <>
      <PageHeader title="مسح البوليصة" subtitle="امسح بوليصة شركة الشحن أو الملصق المطبوع من السيستم، بقارئ الباركود أو بكاميرا الموبايل"
        actions={<Link href="/scan/report" className="btn hover:no-underline">تقرير المسح</Link>} />
      <ScanStation initialMode={mode === 'return' ? 'return' : 'ship'} />
    </>
  );
}
