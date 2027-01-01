import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { CustomerForm } from '@/features/customers/components/CustomerForm';
import { EmptyRow, PageHeader, StatusBadge, TypeBadge } from '@/components/ui';
import { fmtDate, money } from '@/lib/format';
import { getGovernorates } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import type { Customer } from '@/lib/types';
import { addCustomerNote, deleteCustomer, deleteCustomerNote, saveCustomer } from '@/features/customers/actions';

export const dynamic = 'force-dynamic';

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await allowed('customers.view'))) return <NoAccess />;
  const { id } = await params;
  const supabase = await createClient();
  const canEdit = await allowed('customers.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const canOrder = await allowed('orders.edit');
  const { data: customer } = await supabase.from('customers').select('*').eq('id', id).maybeSingle();
  if (!customer) notFound();
  const [governorates, notesRes, ordersRes] = await Promise.all([
    getGovernorates(),
    supabase.from('customer_notes').select('id,note,created_at').eq('customer_id', id).order('created_at', { ascending: false }),
    supabase
      .from('orders')
      .select('id,order_number,order_date,order_type,order_status,customer_total_amount,confirmation_calls')
      .eq('customer_id', id)
      .order('order_date', { ascending: false })
      .limit(100),
  ]);
  const notes = (notesRes.data ?? []) as { id: string; note: string; created_at: string }[];
  const orders = (ordersRes.data ?? []) as any[];

  return (
    <>
      <PageHeader
        title={(customer as Customer).full_name || (customer as Customer).primary_phone}
        subtitle={`كود العميل: ${(customer as Customer).customer_code ?? '—'}`}
        actions={
          <>
            <Link href={`/conversations?q=${encodeURIComponent((customer as Customer).primary_phone)}`} className="btn hover:no-underline">
              محادثة واتساب
            </Link>
            {canOrder && (
              <Link href={`/orders/new?customer=${id}`} className="btn btn-primary hover:no-underline">
                + طلب جديد
              </Link>
            )}
            {canDelete && <ConfirmButton action={deleteCustomer.bind(null, id)} label="حذف العميل" confirmText="حذف العميل نهائيًا؟" />}
          </>
        }
      />
      <CustomerForm customer={customer as Customer} governorates={governorates} action={saveCustomer.bind(null, id)} readOnly={!canEdit} />

      <h2 className="mb-2 mt-8 font-bold text-brand">ملاحظات العميل</h2>
      <div className="card mb-6">
        <ActionForm action={addCustomerNote.bind(null, id)} submitLabel="إضافة ملاحظة" resetOnSuccess readOnly={!canEdit}>
          <textarea name="note" rows={2} className="input" placeholder="ملاحظة جديدة عن العميل" />
        </ActionForm>
        <ul className="mt-4 divide-y divide-stone-100">
          {notes.length === 0 && <li className="py-2 text-sm text-stone-400">لا توجد ملاحظات</li>}
          {notes.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-3 py-2 text-sm">
              <div>
                <div>{n.note}</div>
                <div className="text-xs text-stone-400">{fmtDate(n.created_at)}</div>
              </div>
              {canDelete && <ConfirmButton action={deleteCustomerNote.bind(null, id, n.id)} label="حذف" confirmText="حذف الملاحظة؟" className="btn btn-sm" />}
            </li>
          ))}
        </ul>
      </div>

      <h2 className="mb-2 font-bold text-brand">سجل الطلبات</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>رقم الطلب</th>
              <th>التاريخ</th>
              <th>النوع</th>
              <th>الحالة</th>
              <th>المكالمات</th>
              <th>إجمالي المطلوب</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 && <EmptyRow cols={6} text="لا توجد طلبات لهذا العميل" />}
            {orders.map((o) => (
              <tr key={o.id}>
                <td>
                  <Link href={`/orders/${o.id}`}>{o.order_number}</Link>
                </td>
                <td>{fmtDate(o.order_date)}</td>
                <td>
                  <TypeBadge type={o.order_type} />
                </td>
                <td>
                  <StatusBadge status={o.order_status} />
                </td>
                <td>{o.confirmation_calls}</td>
                <td>{money(o.customer_total_amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
