import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess } from '@/components/ui/NoAccess';
import { InvoiceDocument } from '@/features/invoices/components/InvoiceDocument';
import { PrintButton } from '@/features/invoices/components/PrintButton';
import { HeldForDeposit } from '@/features/invoices/components/HeldForDeposit';
import { isHeldForDeposit } from '@/lib/order-flow';
import { getInvoice } from '@/features/invoices/data';
import { allowed } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const { id } = await params;
  const invoice = await getInvoice(id);
  if (!invoice) notFound();
  const held = isHeldForDeposit(invoice.order);
  return (
    <div className="mx-auto max-w-3xl">
      <style>{'@page { size: A4; margin: 10mm; }'}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/invoices?month=${invoice.order.order_date.slice(0, 7)}`} className="btn hover:no-underline">كل الفواتير</Link>
        <div className="flex gap-2">
          <Link href={`/orders/${id}`} className="btn hover:no-underline">فتح الطلب</Link>
          {!held && <Link href={`/invoices/print?ids=${id}`} className="btn btn-primary hover:no-underline">طباعة حراري 10×15</Link>}
          {!held && <PrintButton label="طباعة A4" />}
        </div>
      </div>
      <HeldForDeposit orders={held ? [invoice.order] : []} />
      {/* The invoice stays readable on screen; only printing waits for the deposit. */}
      <div className={held ? 'print:hidden' : ''}>
        <InvoiceDocument invoice={invoice} />
      </div>
    </div>
  );
}
