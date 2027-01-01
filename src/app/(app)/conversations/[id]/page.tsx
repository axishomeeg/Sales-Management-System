import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { Contact } from '@/components/ui/Contact';
import { NoAccess } from '@/components/ui/NoAccess';
import { ConversationPanel } from '@/features/messaging/components/ConversationPanel';
import { getConversation, nameOf } from '@/features/messaging/data';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('orders.view')) && !(await allowed('customers.view'))) return <NoAccess />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = await createClient();
  const conversation = await getConversation(db, id);
  if (!conversation) notFound();
  const customer = conversation.customer_id
    ? ((await db.from('customers').select('id,full_name,primary_phone,secondary_phone').eq('id', conversation.customer_id).maybeSingle()).data as
        | { id: string; full_name: string | null; primary_phone: string; secondary_phone: string | null }
        | null)
    : null;
  // The number of the opened conversation goes first, so replies go to it.
  const phones = [...new Set([conversation.phone, customer?.primary_phone, customer?.secondary_phone].filter((p): p is string => Boolean(p)))];

  return (
    <>
      <PageHeader
        title={nameOf(conversation)}
        actions={
          <>
            {customer && <Link href={`/customers/${customer.id}`} className="btn hover:no-underline">ملف العميل</Link>}
            <Link href="/conversations" className="btn hover:no-underline">كل المحادثات</Link>
          </>
        }
      />
      <div className="mb-3">
        <Contact phone={conversation.phone} />
      </div>
      <ConversationPanel customerId={customer?.id ?? null} customerName={customer?.full_name ?? conversation.display_name} phones={phones} only={conversation} />
    </>
  );
}
