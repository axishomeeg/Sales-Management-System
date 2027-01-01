import { NextResponse, type NextRequest } from 'next/server';
import { cashToCollect, selectedIds, shippingSheet } from '@/features/orders/data/selection';
import { allowed } from '@/lib/auth';
import { ORDER_SOURCES, labelOf } from '@/lib/constants';
import { fmtDate, today } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { xlsx } from '@/lib/xlsx';

export const dynamic = 'force-dynamic';

/** An Excel sheet of the ticked orders, to hand to any shipping company. */
export async function GET(request: NextRequest) {
  if (!(await allowed('orders.view'))) return new NextResponse('غير مسموح', { status: 403 });
  const ids = selectedIds(request.nextUrl.searchParams.getAll('ids'));
  if (!ids.length) return new NextResponse('مفيش طلبات محددة', { status: 400 });
  const rows = await shippingSheet(await createClient(), ids);
  const head = ['رقم الطلب', 'التاريخ', 'اسم العميل', 'الهاتف', 'هاتف ثاني', 'المحافظة', 'المنطقة', 'العنوان', 'المنتجات', 'عدد القطع', 'المطلوب تحصيله', 'شركة الشحن', 'رقم التتبع', 'ملاحظات للمندوب', 'المصدر'];
  const file = xlsx([head, ...rows.map((o) => [
    o.order_number, fmtDate(o.order_date), o.customers?.full_name, o.customers?.primary_phone, o.customers?.secondary_phone, o.governorate, o.customers?.area, o.customers?.address,
    o.products, o.pieces,
    cashToCollect(o),
    o.carrier, o.tracking, o.courier_note, o.source ? labelOf(ORDER_SOURCES, o.source) : '',
  ])], 'الطلبات');
  return new NextResponse(file as BodyInit, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="orders-${today()}.xlsx"`,
      'cache-control': 'no-store',
    },
  });
}
