import Link from 'next/link';
import { EmptyRow, PageHeader, StatCard, StatusBadge } from '@/components/ui';
import { CheckAll } from '@/components/ui/CheckAll';
import { Icon } from '@/components/ui/Icon';
import { NoAccess } from '@/components/ui/NoAccess';
import { getInvoices } from '@/features/invoices/data';
import { MAX_SELECTION } from '@/features/orders/data/selection';
import { allowed } from '@/lib/auth';
import { currentMonth, fmtDate, money, num } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ month?: string; q?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month ?? '') ? sp.month! : currentMonth();
  const { rows, total, pending } = await getInvoices(month, sp.q ?? '');
  return (
    <>
      <PageHeader title="الفواتير" subtitle="فواتير طلبات البيع حسب الشهر (بدون الملغاة والمرفوضة قبل الشحن)" />
      <div className="mb-4 grid gap-4 sm:grid-cols-3">
        <StatCard label="عدد الفواتير" value={num(rows.length)} />
        <StatCard label="إجمالي قيمة الفواتير" value={money(total)} hint="بدون المرتجعات" />
        <StatCard label="لسه ما اتحصلش" value={money(pending)} tone={pending > 0 ? 'warn' : 'default'} hint="طلبات لم تُسلّم بعد" />
      </div>
      <form className="card mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">الشهر<input type="month" name="month" defaultValue={month} className="input" /></label>
        <label className="min-w-56 flex-1 text-sm">بحث<input name="q" defaultValue={sp.q ?? ''} placeholder="رقم الطلب / اسم العميل / الهاتف" className="input" /></label>
        <button className="btn btn-primary">عرض</button>
      </form>
      {/* A plain form: the ticked orders open in the print page, without any script besides "tick all". */}
      <form action="/invoices/print" target="_blank">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th><CheckAll name="ids" label="تحديد كل الفواتير" /></th><th>رقم الفاتورة</th><th>التاريخ</th><th>العميل</th><th>حالة الطلب</th><th>الإجمالي</th><th><span className="sr-only">عرض</span></th></tr>
          </thead>
          <tbody>
            {!rows.length && <EmptyRow cols={7} text={sp.q ? 'لا توجد نتائج لهذا البحث في الشهر المختار' : 'لا توجد فواتير في هذا الشهر'} />}
            {rows.map((o) => (
              <tr key={o.id}>
                <td><input type="checkbox" name="ids" value={o.id} className="h-4 w-4 accent-[#231f20]" aria-label={`تحديد ${o.order_number}`} /></td>
                <td className="font-semibold" dir="ltr">{o.order_number}</td>
                <td>{fmtDate(o.order_date)}</td>
                <td>
                  {o.customers?.full_name}
                  <span className="block text-xs text-muted" dir="ltr">{o.customers?.primary_phone}</span>
                </td>
                <td><StatusBadge status={o.order_status} /></td>
                <td className="font-bold tabular-nums">{money(o.customer_total_amount)}</td>
                <td>
                  <Link href={`/invoices/${o.id}`} className="btn btn-sm hover:no-underline">
                    <Icon name="invoice" className="h-4 w-4" />
                    الفاتورة
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && (
        <div className="sticky bottom-3 z-10 mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lg">
          <button className="btn btn-primary">
            <Icon name="print" className="h-4 w-4" />
            طباعة الفواتير المحددة
          </button>
          <button className="btn" formAction="/invoices/labels">طباعة البوالص</button>
          <span className="text-xs text-muted">لحد {num(MAX_SELECTION)} في المرة</span>
        </div>
      )}
      </form>
    </>
  );
}
