import Link from 'next/link';
import { FitSheet } from '@/components/ui/FitSheet';
import { NoAccess } from '@/components/ui/NoAccess';
import { InvoiceDocument } from '@/features/invoices/components/InvoiceDocument';
import { LabelPrintHelp } from '@/features/invoices/components/LabelPrintHelp';
import { HeldForDeposit } from '@/features/invoices/components/HeldForDeposit';
import { isHeldForDeposit } from '@/lib/order-flow';
import { PrintButton } from '@/features/invoices/components/PrintButton';
import { ThermalInvoice } from '@/features/invoices/components/ThermalInvoice';
import { getInvoicesByIds } from '@/features/invoices/data';
import { MAX_SELECTION, selectedIds } from '@/features/orders/data/selection';
import { allowed } from '@/lib/auth';
import { num } from '@/lib/format';

export const dynamic = 'force-dynamic';

export default async function PrintInvoicesPage({ searchParams }: { searchParams: Promise<{ ids?: string | string[]; size?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const ids = selectedIds(sp.ids);
  const all = await getInvoicesByIds(ids);
  // No waybill before the required deposit is recorded.
  const held = all.filter((i) => isHeldForDeposit(i.order)).map((i) => i.order);
  const invoices = all.filter((i) => !isHeldForDeposit(i.order));
  const a4 = sp.size === 'a4';
  const link = (size: string) => `/invoices/print?ids=${ids.join(',')}&size=${size}`;
  return (
    <div className="mx-auto max-w-3xl">
      {/* The paper size of this page only. */}
      <style>{a4 ? '@page { size: A4; margin: 10mm; }' : '@page { size: 100mm 150mm; margin: 2mm; }'}</style>
      <div className="no-print mb-4 space-y-3">
        <p className="font-bold text-ink">{invoices.length ? `${num(invoices.length)} فاتورة جاهزة للطباعة، كل فاتورة في ${a4 ? 'صفحة' : 'ملصق'}` : `مفيش طلبات محددة (أقصى عدد في المرة ${MAX_SELECTION})`}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={link('label')} className={`btn hover:no-underline ${a4 ? '' : 'btn-primary'}`}>حراري 10×15</Link>
          <Link href={link('a4')} className={`btn hover:no-underline ${a4 ? 'btn-primary' : ''}`}>ورقة A4</Link>
          {invoices.length > 0 && <PrintButton />}
          <Link href="/invoices" className="btn hover:no-underline">كل الفواتير</Link>
        </div>
        <HeldForDeposit orders={held} />
        {!a4 && <LabelPrintHelp />}
      </div>
      {invoices.map((invoice) => (
        <div key={invoice.order.id} className="print-page mb-4 print:mb-0">
          {a4 ? <InvoiceDocument invoice={invoice} /> : <FitSheet><ThermalInvoice invoice={invoice} /></FitSheet>}
        </div>
      ))}
    </div>
  );
}
