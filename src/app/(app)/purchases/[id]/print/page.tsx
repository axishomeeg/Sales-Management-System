import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { PrintButton } from '@/features/invoices/components/PrintButton';
import { allowed } from '@/lib/auth';
import { fmtDate, money, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function PrintPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('finance'))) return <NoAccess />;
  const { id } = await params;
  const db = await createClient();
  const [totals, head, itemRows] = await Promise.all([
    db.from('v_purchase_totals').select('*').eq('id', id).maybeSingle(),
    db.from('purchases').select('notes,suppliers(name,phone,email,address)').eq('id', id).maybeSingle(),
    db.from('purchase_items').select('id,quantity_received,quantity_returned,unit_cost,products(product_name,variant_name,sku)').eq('purchase_id', id).order('position'),
  ]);
  const p = totals.data as any;
  if (!p) notFound();
  const h = head.data as any;
  const s = h?.suppliers;
  const items = (itemRows.data ?? []) as any[];
  const line = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? 'border-t border-black pt-1 text-base font-bold' : ''}`}>
      <span>{label}</span><span className="tabular-nums">{value}</span>
    </div>
  );
  return (
    <>
      <style>{'@page { size: A4; margin: 10mm; }'}</style>
      <div className="no-print mb-4 flex flex-wrap gap-2">
        <PrintButton />
        <Link href={`/purchases/${id}`} className="btn hover:no-underline">رجوع للفاتورة</Link>
      </div>
      <article className="paper mx-auto max-w-[190mm] rounded-xl p-6 text-sm" style={{ color: '#000' }}>
        <header className="mb-4 flex items-start justify-between gap-4 border-b-2 border-black pb-3">
          <div>
            <h1 className="text-xl font-bold">فاتورة مشتريات</h1>
            <p dir="ltr" className="text-end font-semibold">{p.ref_number}</p>
            {p.status !== 'received' && <p className="font-bold">مسودة: البضاعة لم تُستلم</p>}
          </div>
          <div className="text-end">
            <p className="text-lg font-bold" dir="ltr">AXIS HOME</p>
            <p>التاريخ: {fmtDate(p.purchase_date)}</p>
            {p.invoice_number && <p>فاتورة المورد: {p.invoice_number}</p>}
          </div>
        </header>
        <section className="mb-4">
          <p className="font-bold">المورد: {s?.name ?? '—'}</p>
          {s?.phone && <p>الهاتف: <span dir="ltr">{s.phone}</span></p>}
          {s?.email && <p dir="ltr" className="text-end">{s.email}</p>}
          {s?.address && <p>العنوان: {s.address}</p>}
        </section>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-y border-black">
              {['#', 'المنتج', 'الكمية', 'سعر القطعة', 'الإجمالي'].map((t) => <th key={t} className="px-2 py-1.5 text-start">{t}</th>)}
            </tr>
          </thead>
          <tbody>
            {items.map((i, n) => (
              <tr key={i.id} className="border-b border-stone-300 align-top">
                <td className="px-2 py-1.5">{n + 1}</td>
                <td className="px-2 py-1.5">
                  {[i.products?.product_name, i.products?.variant_name].filter(Boolean).join(' - ')}
                  <span className="block text-xs" dir="ltr">{i.products?.sku}</span>
                  {Number(i.quantity_returned) > 0 && <span className="block text-xs">مرتجع للمورد: {num(i.quantity_returned)}</span>}
                </td>
                <td className="px-2 py-1.5">{num(i.quantity_received)}</td>
                <td className="px-2 py-1.5">{money(i.unit_cost)}</td>
                <td className="px-2 py-1.5">{money(Number(i.quantity_received) * Number(i.unit_cost))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ms-auto mt-4 max-w-xs space-y-1">
          {line('قيمة الأصناف', money(p.gross))}
          {Number(p.discount_amount) > 0 && line('الخصم', `- ${money(p.discount_amount)}`)}
          {Number(p.extra_costs) > 0 && p.extra_to_supplier && line('تكاليف إضافية', money(p.extra_costs))}
          {Number(p.returns_value) > 0 && line('مرتجع للمورد', `- ${money(p.returns_value)}`)}
          {line('الإجمالي', money(p.net_total), true)}
          {line('المدفوع', money(p.paid))}
          {line(Number(p.remaining) < 0 ? 'رصيد لنا' : 'المتبقي', money(Math.abs(Number(p.remaining))), true)}
          {p.payment_method && line('طريقة الدفع', p.payment_method)}
        </div>
        {h?.notes && <p className="mt-4">ملاحظات: {h.notes}</p>}
      </article>
    </>
  );
}
