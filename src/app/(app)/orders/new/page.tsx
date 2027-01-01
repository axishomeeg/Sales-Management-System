import { NoAccess } from '@/components/ui/NoAccess';
import { getInbound, inboundNote } from '@/features/channels/data';
import { draftFrom, shippingOfferFor } from '@/features/channels/draft';
import { allowed } from '@/lib/auth';
import { OrderForm } from '@/features/orders/components/OrderForm';
import { emptyOrderForm } from '@/features/orders/form-state';
import { PageHeader } from '@/components/ui';
import { getOrderFormData } from '@/features/orders/data/form-data';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ customer?: string; inbound?: string; type?: string; original?: string }> }) {
  if (!(await allowed('orders.edit'))) return <NoAccess />;
  const sp = await searchParams;
  const data = await getOrderFormData();
  const initial = emptyOrderForm();
  // Opened from an order: "+ استبدال" / "+ استرجاع". The form looks the number up and fills itself.
  if (sp.type === 'exchange' || sp.type === 'return') {
    initial.order_type = sp.type;
    initial.original_order_number = (sp.original ?? '').slice(0, 40);
  }
  if (sp.customer) {
    const { data: c } = await (await createClient()).from('customers').select('*').eq('id', sp.customer).maybeSingle();
    if (c) {
      initial.phone = c.primary_phone;
      initial.full_name = c.full_name ?? '';
      initial.secondary_phone = c.secondary_phone ?? '';
      initial.area = c.area ?? '';
      initial.address = c.address ?? '';
      initial.district_id = c.bosta_district_id ?? '';
      initial.governorate_id = c.governorate_id ? String(c.governorate_id) : '';
      initial.customer_rating = c.delivery_rating ?? '';
      initial.carrier_delivery_probability = c.carrier_delivery_probability != null ? String(c.carrier_delivery_probability) : '';
    }
  }
  const store = sp.inbound ? await getInbound(await createClient(), sp.inbound) : null;
  const waiting = store?.status === 'pending' ? store : null;
  const missing: string[] = [];
  if (waiting) {
    const draft = draftFrom(waiting, data.products, data.governorates);
    Object.assign(initial, {
      inbound_id: waiting.id,
      source: 'store',
      phone: draft.phone,
      full_name: waiting.full_name ?? '',
      area: waiting.city ?? '',
      address: waiting.address ?? '',
      governorate_id: draft.governorate_id ? String(draft.governorate_id) : '',
      shipping_offer_type: shippingOfferFor(waiting),
      discount: waiting.discount ? String(waiting.discount) : '',
      customer_note: waiting.note ?? '',
      notes: inboundNote(waiting),
    } satisfies Partial<typeof initial>);
    initial.items = draft.lines.map((l) => ({ product_id: l.product_id ?? '', quantity: String(l.quantity), unit_sale_price: String(l.price), line_notes: '', touched: true }));
    for (const l of draft.lines) if (!l.product_id) missing.push(`${l.name} ${l.variant} × ${l.quantity}`.trim());
  }
  // Default carrier: the only active one.
  const active = data.carriers.filter((x) => x.active);
  if (active.length === 1) initial.carrier_id = active[0].id;
  return (
    <>
      <PageHeader title="طلب جديد" subtitle="رقم الطلب يتولد تلقائيًا عند الحفظ" />
      {sp.inbound && !waiting && <p className="alert-warn mb-4">طلب المتجر ده مش موجود أو اتضاف بالفعل. دي استمارة طلب فاضية.</p>}
      {waiting && (
        <div className={`mb-4 ${missing.length ? 'alert-warn' : 'alert-ok'}`}>
          <b>{inboundNote(waiting)}</b>
          {missing.length > 0 && <p>اختار المنتج بنفسك في: {missing.join('، ')}</p>}
          <p>الشحن بيتحسب من أسعار السيستم، فراجع الإجمالي مع إجمالي المتجر.</p>
        </div>
      )}
      <OrderForm key={waiting?.id ?? 'new'} initial={initial} showCosts={await allowed('finance')} {...data} />
    </>
  );
}
