import Link from 'next/link';
import { EmptyRow } from '@/components/ui';
import type { FormState } from '@/lib/form';
import { fmtDate, money } from '@/lib/format';
import { VoidButton } from './VoidButton';

/** Money paid to a supplier and money they gave back. Cancelled lines stay, greyed, with the reason. */
export function PaymentsTable({
  rows,
  canVoid,
  voidAction,
  invoices,
}: {
  rows: any[];
  canVoid: boolean;
  voidAction: (purchaseId: string | null, paymentId: string, reason: string) => Promise<FormState>;
  /** When given, a column shows which invoice each movement belongs to. */
  invoices?: Map<string, string>;
}) {
  const cols = invoices ? 7 : 6;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th>{invoices && <th>الفاتورة</th>}<th>الطريقة</th><th>ملاحظة</th><th /></tr>
        </thead>
        <tbody>
          {rows.length === 0 && <EmptyRow cols={cols} text="مفيش دفعات" />}
          {rows.map((r) => (
            <tr key={r.id} className={r.voided_at ? 'opacity-60' : ''}>
              <td>{fmtDate(r.paid_on)}</td>
              <td>{r.kind === 'refund' ? 'استرداد من المورد' : 'دفعة'}</td>
              <td className={`font-semibold ${r.voided_at ? 'line-through' : ''}`}>{money(r.amount)}</td>
              {invoices && (
                <td>{r.purchase_id && invoices.has(r.purchase_id) ? <Link href={`/purchases/${r.purchase_id}`} dir="ltr">{invoices.get(r.purchase_id)}</Link> : 'على الحساب'}</td>
              )}
              <td>{r.method ?? '—'}</td>
              <td>
                {r.note}
                {r.user_name && <span className="block text-xs text-muted">{r.user_name}</span>}
                {r.voided_at && <span className="block text-xs">ملغي: {r.void_reason} ({r.voided_by_name})</span>}
              </td>
              <td>{!r.voided_at && canVoid && <VoidButton action={voidAction.bind(null, r.purchase_id, r.id)} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
