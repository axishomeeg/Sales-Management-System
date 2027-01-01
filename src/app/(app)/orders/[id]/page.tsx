import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { ConversationPanel } from '@/features/messaging/components/ConversationPanel';
import { notFound } from 'next/navigation';
import { OrderForm, type OrderFormState } from '@/features/orders/components/OrderForm';
import { ConfirmButton } from '@/components/ui/forms';
import { OrderExtras } from '@/features/orders/components/OrderExtras';
import { PageHeader, ShipmentStatusBadge, StatCard, StatusBadge, TypeBadge } from '@/components/ui';
import { fmtDate, money, today } from '@/lib/format';
import { getOrderFormData } from '@/features/orders/data/form-data';
import { createClient } from '@/lib/supabase/server';
import type { Order, OrderItem, Shipment } from '@/lib/types';
import { deleteOrder } from '@/features/orders/actions';
import { resetBosta } from '@/features/orders/bosta-actions';
import { DepositPanel, type DepositTx } from '@/features/orders/components/DepositPanel';
import { LinkedOrders, type LinkedOrder } from '@/features/orders/components/LinkedOrders';
import { OrderHistory, type LogRow } from '@/features/orders/components/OrderHistory';
import { ReturnPanel, type Awb, type ReturnItem } from '@/features/orders/components/ReturnPanel';

export const dynamic = 'force-dynamic';

export default async function EditOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  if (!(await allowed('orders.view'))) return <NoAccess />;
  const { id } = await params;
  const chat = (await searchParams).tab === 'whatsapp';
  const supabase = await createClient();
  const finance = await allowed('finance');
  const canEdit = await allowed('orders.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const canShip = await allowed('shipments.edit');
  const { data: orderData } = await supabase.from('orders').select('*, customers(*)').eq('id', id).maybeSingle();
  if (!orderData) notFound();
  const order = orderData as Order & { customers: any };
  const tabs = (
    <nav className="mb-4 flex gap-2 border-b border-line pb-2" aria-label="أقسام الطلب">
      <Link href={`/orders/${order.id}`} aria-current={chat ? undefined : 'page'} className={`btn btn-sm hover:no-underline ${chat ? '' : 'btn-primary'}`}>تفاصيل الطلب</Link>
      <Link href={`/orders/${order.id}?tab=whatsapp`} aria-current={chat ? 'page' : undefined} className={`btn btn-sm hover:no-underline ${chat ? 'btn-primary' : ''}`}>واتساب</Link>
    </nav>
  );
  if (chat) {
    const cust = order.customers;
    return (
      <>
        <PageHeader title={`طلب ${order.order_number}`} subtitle={`${fmtDate(order.order_date)} — ${cust?.full_name ?? ''}${order.store_ref ? ` — رقم المتجر: ${order.store_ref}` : ''}`} actions={<StatusBadge status={order.order_status} />} />
        {tabs}
        <ConversationPanel
          customerId={order.customer_id}
          customerName={cust?.full_name ?? null}
          phones={[cust?.primary_phone, cust?.secondary_phone].filter((x): x is string => Boolean(x))}
          orderId={order.id}
        />
      </>
    );
  }
  const [formData, itemsRes, shipRes, origRes, finRes] = await Promise.all([
    getOrderFormData(),
    supabase.from('order_items').select('id,order_id,product_id,quantity,unit_sale_price,discount_amount,special_price,line_notes').eq('order_id', id).order('created_at'),
    supabase.from('shipments').select('*').eq('order_id', id).order('created_at'),
    order.original_order_id ? supabase.from('orders').select('order_number').eq('id', order.original_order_id).maybeSingle() : Promise.resolve({ data: null }),
    finance ? supabase.from('v_order_financials').select('*').eq('order_id', id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const items = (itemsRes.data ?? []) as OrderItem[];
  const shipments = (shipRes.data ?? []) as Shipment[];
  const [txRes, returnRes, awbRes, logRes, linkedRes] = await Promise.all([
    supabase.from('deposit_transactions').select('id,kind,amount,happened_on,method,reason,note,user_name,voided_at,void_reason').eq('order_id', id).order('created_at'),
    supabase.from('order_return_items').select('id,product_id,quantity,received_at,condition,received_by_name,products(product_name,variant_name)').eq('order_id', id).order('created_at'),
    supabase.from('order_awbs').select('id,tracking_number,leg').eq('order_id', id).order('created_at'),
    supabase.from('order_log').select('id,kind,old_status,new_status,tracking_number,note,source,user_name,happened_at').eq('order_id', id).order('id', { ascending: false }).limit(200),
    supabase.from('orders').select('id,order_number,order_type,order_status,order_date,bosta_tracking,order_return_items(received_at)').eq('original_order_id', id).order('created_at'),
  ]);
  const returnItems = (returnRes.data ?? []) as any[];
  const linked: LinkedOrder[] = ((linkedRes.data ?? []) as any[]).map((x) => ({
    ...x,
    pending: (x.order_return_items ?? []).filter((r: { received_at: string | null }) => !r.received_at).length,
    received: (x.order_return_items ?? []).filter((r: { received_at: string | null }) => r.received_at).length,
  }));
  const primary = shipments.find((s) => s.shipment_type !== 'return_to_sender') ?? null;
  const fin = finRes.data as any;
  const c = order.customers;

  const initial: OrderFormState = {
    id: order.id,
    order_date: order.order_date,
    source: order.source ?? '',
    order_type: order.order_type,
    original_order_number: (origRes.data as { order_number: string } | null)?.order_number ?? '',
    phone: c?.primary_phone ?? '',
    full_name: c?.full_name ?? '',
    secondary_phone: c?.secondary_phone ?? '',
    area: c?.area ?? '',
    address: c?.address ?? '',
    // Shown only when it belongs to the order's governorate.
    district_id: !primary?.governorate_id || primary.governorate_id === c?.governorate_id ? (c?.bosta_district_id ?? '') : '',
    governorate_id: primary?.governorate_id ? String(primary.governorate_id) : c?.governorate_id ? String(c.governorate_id) : '',
    carrier_id: primary?.carrier_id ?? '',
    tracking_number: primary?.tracking_number ?? '',
    items: items.length
      ? items.map((it) => ({
          product_id: it.product_id,
          quantity: String(Number(it.quantity)),
          unit_sale_price: String(Number(it.unit_sale_price)),
          line_notes: it.line_notes ?? '',
          touched: true, // keep the price that was actually charged
        }))
      : [{ product_id: '', quantity: '1', unit_sale_price: '', line_notes: '', touched: false }],
    shipping_offer_type: order.shipping_offer_type ?? 'cod',
    offer_amount:
      order.shipping_offer_type === 'partial'
        ? String(order.order_type === 'normal' ? Number(order.shipping_customer_paid_amount) : Number(order.shipping_customer_charge))
        : '',
    discount: order.discount_amount ? String(Number(order.discount_amount)) : '',
    deposit_required: Number(order.deposit_required) ? String(Number(order.deposit_required)) : '',
    deposit_received: '',
    deposit_method: '',
    deposit_held: Number(order.deposit_amount),
    adjustment: order.additional_adjustment ? String(Number(order.additional_adjustment)) : '',
    adjustment_note: order.additional_adjustment_note ?? '',
    status: order.order_status,
    follow_up_date: order.follow_up_date ?? '',
    confirmation_calls: String(order.confirmation_calls),
    customer_rating: order.internal_delivery_rating ?? '',
    carrier_delivery_probability: order.carrier_delivery_probability != null ? String(Number(order.carrier_delivery_probability)) : '',
    cs_classification: order.customer_service_classification ?? '',
    cs_notes: order.customer_service_notes ?? '',
    customer_note: order.customer_note ?? '',
    notes: order.notes ?? '',
    courier_note: order.courier_note ?? '',
    allow_open: order.allow_open == null ? '' : order.allow_open ? 'yes' : 'no',
    flex_fee: order.flex_fee == null ? '' : order.flex_fee ? 'yes' : 'no',
    original_tracking: order.original_tracking ?? '',
    courier_cash: order.courier_cash != null ? String(Number(order.courier_cash)) : '',
    return_description: order.return_description ?? '',
    return_count: order.return_count != null ? String(order.return_count) : '',
    return_reason: (order as { return_reason?: string | null }).return_reason ?? '',
    return_items: returnItems.map((r) => ({ product_id: r.product_id, quantity: String(Number(r.quantity)) })),
    flex_paid: order.flex_paid == null ? '' : order.flex_paid ? 'yes' : 'no',
    flex_paid_amount: order.flex_paid ? String(Number(order.flex_paid_amount)) : '',
  };

  return (
    <>
      <PageHeader
        title={`طلب ${order.order_number}`}
        subtitle={`${fmtDate(order.order_date)} — ${c?.full_name ?? ''}${order.store_ref ? ` — رقم المتجر: ${order.store_ref}` : ''}`}
        actions={
          <>
            <StatusBadge status={order.order_status} />
            <TypeBadge type={order.order_type} />
            {canDelete && <ConfirmButton action={deleteOrder.bind(null, order.id)} label="حذف الطلب" confirmText={`حذف الطلب نهائيًا مع أصنافه وشحناته؟ سيتم عكس حركة المخزون.${order.bosta_state ? ' الشحنة في بوسطة مش هتتلغي، الغيها من لوحتهم.' : ''}`} />}
          </>
        }
      />
      {tabs}
      {fin && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <StatCard label="إجمالي المطلوب من العميل" value={money(order.customer_total_amount)} />
          <StatCard label="تكلفة الشحن الفعلية" value={money(fin.actual_shipping_cost)} hint="للإدارة" />
          <StatCard label="دعم الشحن" value={money(fin.business_shipping_support)} tone="warn" hint="للإدارة" />
          <StatCard label="ربح الطلب" value={money(fin.estimated_order_profit)} tone={Number(fin.estimated_order_profit) >= 0 ? 'good' : 'bad'} hint="يُحتسب للطلبات المسلّمة فقط" />
          <StatCard label="الشحنات" value={shipments.length} />
        </div>
      )}
      {shipments.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {shipments.map((s) => (
            <Link key={s.id} href={`/shipments/${s.id}`} className="card !p-2 hover:no-underline">
              {s.shipment_type === 'return_to_sender' ? 'مرتجع للمرسل' : s.shipment_type === 'exchange' ? 'استبدال' : s.shipment_type === 'return_pickup' ? 'استلام استرجاع' : 'توصيل'} — <ShipmentStatusBadge status={s.shipment_status} /> {s.tracking_number ? `— ${s.tracking_number}` : ''}
            </Link>
          ))}
        </div>
      )}
      {order.bosta_state === 'sent' && (
        <div className="alert-warn mb-4 flex flex-wrap items-center gap-3">
          <span className="flex-1">
            الطلب اتبعت لبوسطة برقم تتبع <b dir="ltr">{order.bosta_tracking}</b>. أي تعديل أو إلغاء هنا <b>مش بيتحدث في بوسطة</b>، اعمله من لوحتهم كمان.
          </span>
          {canDelete && (
            <ConfirmButton
              action={resetBosta.bind(null, order.id)}
              label="فك الربط لإعادة الإرسال"
              confirmText="ده مش بيلغي الشحنة في بوسطة. الغيها من لوحة بوسطة الأول، وبعدين كمّل. تكمل؟"
              className="btn btn-sm"
            />
          )}
        </div>
      )}
      {order.bosta_state && order.bosta_state !== 'sent' && (
        <div className="alert-error mb-4 flex flex-wrap items-center gap-3">
          <span className="flex-1">
            آخر محاولة إرسال لبوسطة نتيجتها مش مؤكدة. دوّر على <b>{order.order_number}</b> في لوحة بوسطة: لو الشحنة موجودة اكتب رقم التتبع هنا، ولو مش موجودة اسمح بإعادة الإرسال.
          </span>
          {(canEdit || canShip) && (
            <ConfirmButton action={resetBosta.bind(null, order.id)} label="مش موجودة، اسمح بإعادة الإرسال" confirmText="اتأكدت إن الشحنة مش موجودة في بوسطة؟" className="btn btn-sm" />
          )}
        </div>
      )}
      {/* A new key after money, status or stage changes, so the form never shows (or saves) what is no longer true. */}
      <OrderForm key={`${order.order_status}:${order.deposit_amount}:${order.deposit_required}:${returnItems.filter((r) => r.received_at).length}`} initial={initial} orderNumber={order.order_number} showCosts={finance} readOnly={!canEdit} {...formData} />
      {order.order_type !== 'normal' && (
        <ReturnPanel
          order={{ id: order.id, order_type: order.order_type, order_status: order.order_status }}
          original={order.original_order_id && origRes.data ? { id: order.original_order_id, order_number: (origRes.data as { order_number: string }).order_number } : null}
          items={returnItems.map((r): ReturnItem => ({ id: r.id, name: [r.products?.product_name, r.products?.variant_name].filter(Boolean).join(' - '), quantity: Number(r.quantity), received_at: r.received_at, condition: r.condition, received_by_name: r.received_by_name }))}
          awbs={[
            ...(order.bosta_tracking ? [{ id: null, number: order.bosta_tracking, label: order.order_type === 'return' ? 'بوسطة: استلام من العميل' : 'بوسطة: استبدال' }] : []),
            ...shipments.filter((s) => s.tracking_number && s.tracking_number !== order.bosta_tracking).map((s): Awb => ({ id: null, number: s.tracking_number!, label: 'على الشحنة' })),
            ...((awbRes.data ?? []) as { id: string; tracking_number: string; leg: string }[]).map((a): Awb => ({ id: a.id, number: a.tracking_number, label: a.leg === 'pickup' ? 'استلام من العميل' : 'إرسال للعميل' })),
          ]}
          canEdit={canEdit || canShip}
        />
      )}
      <DepositPanel
        order={{ id: order.id, order_number: order.order_number, order_status: order.order_status, deposit_required: Number(order.deposit_required), deposit_amount: Number(order.deposit_amount), shipped_at: (order as { shipped_at?: string | null }).shipped_at ?? null, phone: c?.primary_phone ?? '' }}
        transactions={(txRes.data ?? []) as DepositTx[]}
        canEdit={canEdit}
        canVoid={canDelete}
        today={today()}
      />
      <LinkedOrders orderNumber={order.order_number} orders={linked} canCreate={canEdit && order.order_type !== 'return' && ['shipped', 'delivered'].includes(order.order_status)} />
      <OrderExtras id={id} />
      <OrderHistory orderId={order.id} rows={(logRes.data ?? []) as LogRow[]} canNote={canEdit || canShip} />
    </>
  );
}
