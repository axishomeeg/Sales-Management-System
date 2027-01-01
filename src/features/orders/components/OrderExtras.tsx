import { allowed } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { saveExtras } from '@/features/orders/extras-actions';

export async function OrderExtras({ id }: { id: string }) {
  if (!(await allowed('orders.edit'))) return null;
  const { data: o } = await (await createClient()).from('orders').select('scheduled_at,return_reason,refunded_amount,order_type').eq('id', id).maybeSingle();
  if (!o) return null; // migration not run yet
  return (
    <form action={saveExtras} className="card mt-4 grid gap-3 sm:grid-cols-4">
      <input type="hidden" name="id" value={id} />
      <label className="text-sm">موعد الجدولة<input type="date" name="scheduled_at" defaultValue={o.scheduled_at ?? ''} className="input" /></label>
      {/* An exchange / return types its reason in the form above. */}
      {o.order_type === 'normal' ? <label className="text-sm">سبب المرتجع أو التلف<input name="return_reason" defaultValue={o.return_reason ?? ''} className="input" /></label> : <span />}
      <label className="text-sm">المبلغ المسترد<input type="number" min="0" step="0.01" name="refunded_amount" defaultValue={o.refunded_amount} className="input" /></label>
      <button className="btn btn-primary self-end">حفظ البيانات الإضافية</button>
    </form>
  );
}
