import Image from 'next/image';
import { Barcode } from '@/components/ui/Barcode';
import type { Invoice } from '@/features/invoices/data';
import { ORDER_TYPES, labelOf } from '@/lib/constants';
import { fmtDate, money, num } from '@/lib/format';

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between gap-4">
      <span>{label}</span>
      <span className="tabular-nums">{money(value)}</span>
    </div>
  );
}

/** The invoice laid out for a 10×15 thermal label: black only, one order per label. */
export function ThermalInvoice({ invoice }: { invoice: Invoice }) {
  const { order: o, customer: c, lines } = invoice;
  const sale = o.order_type !== 'return';
  // Long orders drop the unit price, so the rest stays large enough to read.
  const roomy = lines.length <= 4;
  return (
    <article className="flex flex-1 flex-col text-[12px] leading-snug">
      <header className="flex items-start justify-between gap-2 border-b-2 border-black pb-1">
        <div>
          <h2 className="text-xl font-bold leading-tight">فاتورة</h2>
          <p className="text-sm font-bold" dir="ltr">{o.order_number}</p>
          <p>تاريخ الطلب: {fmtDate(o.order_date)}{o.order_type !== 'normal' && ` · ${labelOf(ORDER_TYPES, o.order_type)}`}</p>
        </div>
        {/* The black-only copy of the logo, loaded eagerly so every label has it when printing. */}
        <Image src="/logo-mono.svg" alt="Axis Home" width={68} height={56} unoptimized loading="eager" className="h-14 w-auto" />
      </header>

      <div className="flex justify-center py-1"><Barcode value={o.order_number} className="h-10" /></div>

      <section className="border-t border-black py-1">
        <p className="text-sm font-bold">{c?.full_name ?? '—'}</p>
        <p className="text-right text-sm font-bold" dir="ltr">{[c?.primary_phone, c?.secondary_phone].filter(Boolean).join(' / ')}</p>
        <p>{[c?.governorates?.name, c?.area, c?.address].filter(Boolean).join('، ')}</p>
      </section>

      <table className="w-full border-collapse">
        <thead>
          <tr className="border-y border-black">
            <th className="py-0.5 text-start">المنتج</th>
            <th className="px-1 text-center">الكمية</th>
            <th className="text-end">الإجمالي</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-black/40 align-top">
              <td className="py-0.5">
                {l.name}
                {roomy && l.quantity > 1 && <span className="block text-[10px] tabular-nums">{money(l.price)} للقطعة</span>}
              </td>
              <td className="px-1 text-center font-bold">{num(l.quantity)}</td>
              <td className="whitespace-nowrap text-end tabular-nums">{money(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-auto pt-1.5">
        {sale && <Row label="المنتجات" value={invoice.gross} />}
        {sale && invoice.discount > 0 && <Row label="الخصم" value={-invoice.discount} />}
        <Row label="الشحن" value={invoice.shipping} />
        {invoice.other !== 0 && <Row label="تسويات" value={invoice.other} />}
        <div className="font-bold"><Row label="الإجمالي" value={invoice.total} /></div>
        {invoice.paid > 0 && <Row label="المدفوع مقدمًا" value={invoice.paid} />}
        <div className="mt-1 flex items-center justify-between gap-3 border-2 border-black px-2 py-1">
          <span className="text-sm font-bold">المطلوب عند الاستلام</span>
          <span className="text-lg font-bold tabular-nums">{money(invoice.remaining)}</span>
        </div>
        <p className="mt-1 text-center">شكرًا لتسوقك من Axis Home</p>
      </div>
    </article>
  );
}
