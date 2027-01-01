import Image from 'next/image';
import Link from 'next/link';
import { Barcode } from '@/components/ui/Barcode';
import { FitSheet } from '@/components/ui/FitSheet';
import { NoAccess } from '@/components/ui/NoAccess';
import { LabelPrintHelp } from '@/features/invoices/components/LabelPrintHelp';
import { HeldForDeposit } from '@/features/invoices/components/HeldForDeposit';
import { isHeldForDeposit } from '@/lib/order-flow';
import { PrintButton } from '@/features/invoices/components/PrintButton';
import { cashToCollect, selectedIds, shippingSheet, type SheetRow } from '@/features/orders/data/selection';
import { allowed } from '@/lib/auth';
import { ORDER_TYPES, labelOf } from '@/lib/constants';
import { fmtDate, money, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

function Label({ o }: { o: SheetRow }) {
  const c = o.customers;
  return (
    <article className="paper flex flex-1 flex-col gap-2 rounded-xl border-2 border-black p-3">
      <div className="flex items-center justify-between gap-3 border-b border-black pb-2">
        <Image src="/logo-mono.svg" alt="Axis Home" width={58} height={48} unoptimized loading="eager" className="h-12 w-auto" />
        <div className="text-end text-xs">
          <p className="text-sm font-bold" dir="ltr">{o.order_number}</p>
          <p>{fmtDate(o.order_date)}{o.order_type !== 'normal' && ` · ${labelOf(ORDER_TYPES, o.order_type)}`}</p>
        </div>
      </div>
      <div className="flex justify-center"><Barcode value={o.order_number} className="h-14" /></div>
      <div className="text-sm">
        <p className="text-base font-bold">{c?.full_name ?? '—'}</p>
        <p className="text-right text-base font-bold" dir="ltr">{[c?.primary_phone, c?.secondary_phone].filter(Boolean).join(' / ')}</p>
        <p className="font-semibold">{[o.governorate, c?.area].filter(Boolean).join(' - ')}</p>
        <p>{c?.address}</p>
      </div>
      <p className="border-t border-black pt-2 text-xs">{o.products || '—'} ({num(o.pieces)} قطعة)</p>
      {o.courier_note && <p className="text-xs">ملاحظة للمندوب: {o.courier_note}</p>}
      <div className="mt-auto flex items-end justify-between gap-3 border-t-2 border-black pt-2">
        <div className="text-xs">
          <p>{o.carrier || 'شركة الشحن: ـــــــ'}</p>
          {o.tracking && <p dir="ltr">{o.tracking}</p>}
        </div>
        <div className="text-end">
          <p className="text-xs">المطلوب تحصيله</p>
          <p className="text-xl font-bold tabular-nums">{money(cashToCollect(o))}</p>
        </div>
      </div>
    </article>
  );
}

export default async function LabelsPage({ searchParams }: { searchParams: Promise<{ ids?: string | string[]; size?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const sp = await searchParams;
  const ids = selectedIds(sp.ids);
  const all = ids.length ? await shippingSheet(await createClient(), ids) : [];
  // No waybill before the required deposit is recorded.
  const held = all.filter((o) => isHeldForDeposit(o));
  const rows = all.filter((o) => !isHeldForDeposit(o));
  const a4 = sp.size === 'a4';
  const link = (size: string) => `/invoices/labels?ids=${ids.join(',')}&size=${size}`;
  return (
    <div className={a4 ? 'mx-auto max-w-3xl' : 'mx-auto max-w-md'}>
      {/* The paper size of this page only. */}
      <style>{a4 ? '@page { size: A4; margin: 6mm; }' : '@page { size: 100mm 150mm; margin: 2mm; }'}</style>
      <div className="no-print mb-4 space-y-3">
        <p className="font-bold text-ink">{rows.length ? `${num(rows.length)} بوليصة` : 'مفيش طلبات محددة'}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={link('label')} className={`btn hover:no-underline ${a4 ? '' : 'btn-primary'}`}>ملصق 10×15</Link>
          <Link href={link('a4')} className={`btn hover:no-underline ${a4 ? 'btn-primary' : ''}`}>ورقة A4 (4 في الصفحة)</Link>
          {rows.length > 0 && <PrintButton />}
        </div>
        <HeldForDeposit orders={held} />
        {!a4 && <LabelPrintHelp />}
      </div>
      {a4 ? (
        // Four to a sheet: each group of four starts a new page.
        Array.from({ length: Math.ceil(rows.length / 4) }, (_, page) => (
          <div key={page} className="print-page mb-4 grid gap-3 sm:grid-cols-2 print:mb-0 print:grid-cols-2">
            {rows.slice(page * 4, page * 4 + 4).map((o) => <Label key={o.id} o={o} />)}
          </div>
        ))
      ) : (
        rows.map((o) => (
          <div key={o.id} className="print-page mb-4 print:mb-0">
            <FitSheet><Label o={o} /></FitSheet>
          </div>
        ))
      )}
    </div>
  );
}
