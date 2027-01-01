// Messages + reply box. Used by the conversation page and by the «واتساب» tab of an order.
import Link from 'next/link';
import { conversationsOf, connectedProviders, getMessages, getTemplates, ordersOf, type ConversationRow } from '@/features/messaging/data';
import { getApiConnection, senderOf } from '@/features/messaging/connection';
import { windowOpen } from '@/features/messaging/send';
import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Composer } from './Composer';
import { Live } from './Live';
import { Thread } from './Thread';

type Props = {
  customerId: string | null;
  customerName: string | null;
  phones: string[];
  /** A conversation with no customer record yet. */
  only?: ConversationRow;
  orderId?: string;
};

export async function ConversationPanel({ customerId, customerName, phones, only, orderId }: Props) {
  const db = await createClient();
  const found = customerId ? await conversationsOf(db, customerId, phones) : only ? [only] : [];
  const [{ messages, more, error }, templates, orders, connected, api, canOrders, canCustomers, canDelete] = await Promise.all([
    getMessages(db, found.map((c) => c.id)),
    getTemplates(db),
    ordersOf(db, customerId),
    connectedProviders(db),
    getApiConnection(db),
    allowed('orders.edit'),
    allowed('customers.edit'),
    allowed('delete'),
  ]);
  const canEdit = canOrders || canCustomers;
  if (error) return <p className="alert-error">تعذر تحميل المحادثة. لو لسه ما شغّلتش تحديث المحادثات في Supabase، شغّل upgrade_conversations.sql.</p>;
  // The customer's main number first, then any other number that already wrote.
  const numbers = [...new Set([...phones, ...found.map((c) => c.phone)])].filter((p) => /^\d{8,15}$/.test(p));
  return (
    <div>
      <Live unreadIds={canEdit ? found.filter((c) => c.unread_count > 0).map((c) => c.id) : []} refresh={connected.length > 0} count={messages.length} />
      {connected.length === 0 && (
        <p className="alert-warn mb-3">
          مفيش ربط متفعّل: الرسائل هنا هي اللي اتسجلت من السيستم بس. اللي بيتبعت أو بيوصل على الموبايل مباشرة مش بيظهر لوحده.
        </p>
      )}
      {more && <p className="mb-2 text-xs text-muted">معروض آخر 300 رسالة.</p>}
      <Thread
        messages={messages}
        orders={orders.map((o) => ({ id: o.id, order_number: o.order_number }))}
        canEdit={canEdit}
        canDelete={canDelete}
        files={api !== null}
        phoneOf={found.length > 1 ? new Map(found.map((c) => [c.id, c.phone])) : undefined}
        orderId={orderId}
      />
      {canEdit && numbers.length > 0 && (
        <Composer phones={numbers} customerName={customerName} orders={orders} templates={templates} defaultOrderId={orderId} canSend={senderOf(api) !== null} openPhones={found.filter((c) => windowOpen(c.last_inbound_at)).map((c) => c.phone)} />
      )}
      {!canEdit && <p className="text-sm text-muted">عندك صلاحية عرض بس.</p>}
      {orders.length > 0 && !orderId && (
        <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted">
          <span>طلبات العميل:</span>
          {orders.map((o) => <Link key={o.id} href={`/orders/${o.id}`} className="whitespace-nowrap">{o.order_number}</Link>)}
        </p>
      )}
    </div>
  );
}
