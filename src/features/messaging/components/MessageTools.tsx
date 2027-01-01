'use client';
import { useTransition } from 'react';
import { ConfirmButton } from '@/components/ui/forms';
import { linkOrder, removeMessage } from '@/features/messaging/actions';

export function MessageTools({ id, orderId, orders, removable }: { id: string; orderId: string | null; orders: { id: string; order_number: string }[]; removable: boolean }) {
  const [pending, start] = useTransition();
  if (!orders.length && !removable) return null;
  return (
    <details className="mt-1 text-xs">
      <summary className="cursor-pointer select-none opacity-70">خيارات</summary>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {orders.length > 0 && (
          <select
            className="input !w-auto !py-1 !text-xs"
            aria-label="ربط الرسالة بطلب"
            defaultValue={orderId ?? ''}
            disabled={pending}
            onChange={(e) => {
              const value = e.target.value || null;
              start(async () => {
                const r = await linkOrder(id, value);
                if (r && 'error' in r && r.error) window.alert(r.error);
              });
            }}
          >
            <option value="">من غير طلب</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.order_number}</option>)}
          </select>
        )}
        {removable && <ConfirmButton action={removeMessage.bind(null, id)} label="مسح" confirmText="تمسح الرسالة دي من السجل؟" />}
      </div>
    </details>
  );
}
