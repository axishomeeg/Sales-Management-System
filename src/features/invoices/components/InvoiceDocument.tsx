import Image from 'next/image';
import { StatusBadge, TypeBadge } from '@/components/ui';
import { Barcode } from '@/components/ui/Barcode';
import type { Invoice } from '@/features/invoices/data';
import { fmtDate, money, num } from '@/lib/format';

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-6 py-1 ${strong ? 'border-t border-line pt-2 text-base font-bold text-ink' : 'text-muted'}`}>
      <span>{label}</span>
      <span className="tabular-nums">{money(value)}</span>
    </div>
  );
}

export function InvoiceDocument({ invoice }: { invoice: Invoice }) {
  const { order: o, customer: c, lines } = invoice;
  const hasDiscount = invoice.discount > 0;
  return (
    <article className="card !p-6 md:!p-8 print:!border-0 print:!p-0 print:!shadow-none">
      <header className="flex items-start justify-between gap-4 border-b border-line pb-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">فاتورة</h1>
          <p className="mt-1 font-semibold text-ink" dir="ltr">{o.order_number}</p>
          <p className="text-sm text-muted">تاريخ الطلب: {fmtDate(o.order_date)}</p>
          <Barcode value={o.order_number} className="mt-2 h-10" />
          <div className="no-print mt-2 flex gap-2">
            <StatusBadge status={o.order_status} />
            <TypeBadge type={o.order_type} />
          </div>
        </div>
        <Image src="/logo.svg" alt="Axis Home" width={116} height={96} priority unoptimized className="logo h-24 w-auto" />
      </header>

      <section className="py-5 text-sm">
        <h2 className="mb-1 text-xs font-bold text-muted">فاتورة إلى</h2>
        <p className="font-bold text-ink">{c?.full_name ?? '—'}</p>
        <p className="text-muted"><span dir="ltr">{[c?.primary_phone, c?.secondary_phone].filter(Boolean).join(' / ')}</span></p>
        <p className="text-muted">{[c?.governorates?.name, c?.area, c?.address].filter(Boolean).join('، ')}</p>
      </section>

      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr><th>المنتج</th><th>الكمية</th><th>السعر</th>{hasDiscount && <th>الخصم</th>}<th>الإجمالي</th></tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td>{l.name}{l.sku && <span className="block text-xs text-muted" dir="ltr">{l.sku}</span>}</td>
                <td>{num(l.quantity)}</td>
                <td className="tabular-nums">{money(l.price)}</td>
                {hasDiscount && <td className="tabular-nums">{money(l.discount)}</td>}
                <td className="font-semibold tabular-nums">{money(l.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ms-auto mt-5 max-w-xs text-sm">
        {o.order_type !== 'return' && <Row label="المنتجات" value={invoice.gross} />}
        {o.order_type !== 'return' && hasDiscount && <Row label="الخصم" value={-invoice.discount} />}
        <Row label="الشحن" value={invoice.shipping} />
        {invoice.other !== 0 && <Row label="تسويات" value={invoice.other} />}
        <Row label="الإجمالي" value={invoice.total} strong />
        {invoice.paid > 0 && <Row label="المدفوع مقدمًا" value={invoice.paid} />}
        <Row label="المطلوب عند الاستلام" value={invoice.remaining} strong />
      </div>

      <p className="mt-8 border-t border-line pt-4 text-center text-xs text-muted">شكرًا لتسوقك من Axis Home</p>
    </article>
  );
}
