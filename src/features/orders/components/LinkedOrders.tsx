// The exchanges and returns opened on an order (server component).
import Link from 'next/link';
import { StatusBadge, TypeBadge } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import { returnStage } from '@/lib/order-flow';
import type { OrderStatus, OrderType } from '@/lib/constants';

export type LinkedOrder = { id: string; order_number: string; order_type: OrderType; order_status: OrderStatus; order_date: string; bosta_tracking: string | null; pending: number; received: number };

export function LinkedOrders({ orderNumber, orders, canCreate }: { orderNumber: string; orders: LinkedOrder[]; canCreate: boolean }) {
  if (!orders.length && !canCreate) return null;
  const create = (type: 'exchange' | 'return', label: string) => (
    <Link href={`/orders/new?type=${type}&original=${encodeURIComponent(orderNumber)}`} className="btn btn-sm hover:no-underline">{label}</Link>
  );
  return (
    <section className="card mt-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold text-brand">الاستبدال والاسترجاع على الطلب ده</h2>
        {canCreate && <div className="flex gap-2">{create('exchange', '+ استبدال')}{create('return', '+ استرجاع')}</div>}
      </div>
      {orders.length === 0 ? (
        <p className="text-sm text-stone-500">مفيش عمليات مربوطة بالطلب.</p>
      ) : (
        <ul className="space-y-2 text-sm">
          {orders.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-2">
              <Link href={`/orders/${o.id}`} dir="ltr" className="font-semibold">{o.order_number}</Link>
              <TypeBadge type={o.order_type} />
              <StatusBadge status={o.order_status} />
              <span>{returnStage(o, o)}</span>
              <span className="text-stone-500">{fmtDate(o.order_date)}</span>
              {o.bosta_tracking && <span className="text-stone-500" dir="ltr">{o.bosta_tracking}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
