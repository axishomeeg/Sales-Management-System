import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { CustomerForm } from '@/features/customers/components/CustomerForm';
import { PageHeader } from '@/components/ui';
import { getGovernorates } from '@/lib/data/refs';
import { saveCustomer } from '@/features/customers/actions';

export const dynamic = 'force-dynamic';

export default async function NewCustomerPage() {
  if (!(await allowed('customers.edit'))) return <NoAccess />;
  const governorates = await getGovernorates();
  return (
    <>
      <PageHeader title="عميل جديد" />
      <CustomerForm governorates={governorates} action={saveCustomer.bind(null, null)} />
    </>
  );
}
