// Everything that happened to an order: status changes, money, waybills and notes (server component).
import { ActionForm } from '@/components/ui/forms';
import { StatusBadge } from '@/components/ui';
import { addOrderNote } from '@/features/orders/flow-actions';
import { labelOf } from '@/lib/constants';
import { cairoDate, fmtDate, fmtTime } from '@/lib/format';
import { LOG_SOURCES } from '@/lib/order-flow';

export type LogRow = {
  id: number;
  kind: string;
  old_status: string | null;
  new_status: string | null;
  tracking_number: string | null;
  note: string | null;
  source: string;
  user_name: string | null;
  happened_at: string;
};

const KINDS: Record<string, string> = { deposit: 'عربون', awb: 'بوليصة', return_item: 'قطعة راجعة', note: 'ملاحظة' };

export function OrderHistory({ orderId, rows, canNote }: { orderId: string; rows: LogRow[]; canNote: boolean }) {
  return (
    <section className="card mt-4">
      <h2 className="mb-3 font-bold text-brand">سجل الطلب</h2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>الوقت</th><th>التغيير</th><th>المصدر</th><th>مين</th><th>ملاحظة / سبب</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap text-xs">{fmtDate(cairoDate(r.happened_at))} {fmtTime(r.happened_at)}</td>
                <td>
                  {r.kind === 'status' ? (
                    <span className="flex flex-wrap items-center gap-1">
                      {r.old_status && <><StatusBadge status={r.old_status} /> ←</>}
                      {r.new_status && <StatusBadge status={r.new_status} />}
                    </span>
                  ) : (
                    <span><b>{KINDS[r.kind] ?? r.kind}</b>{r.tracking_number && <span className="ms-2" dir="ltr">{r.tracking_number}</span>}</span>
                  )}
                </td>
                <td className="text-xs">{labelOf(LOG_SOURCES, r.source)}</td>
                <td className="text-xs">{r.user_name ?? '—'}</td>
                <td className="text-xs">{r.note ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {canNote && (
        <ActionForm action={addOrderNote.bind(null, orderId)} submitLabel="أضف للسجل" resetOnSuccess successText="اتضافت" className="mt-3">
          <input name="note" required maxLength={500} className="input" placeholder="ملاحظة أو سبب (مثال: العميل طلب التأجيل لبعد العيد)" aria-label="ملاحظة على الطلب" />
        </ActionForm>
      )}
    </section>
  );
}
