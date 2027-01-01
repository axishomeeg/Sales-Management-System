import { NoAccess } from '@/components/ui/NoAccess';
import { allowed } from '@/lib/auth';
import { fetchAll } from '@/lib/fetch-all';
import Link from 'next/link';
import { ActionForm, ConfirmButton } from '@/components/ui/forms';
import { EmptyRow, Field, PageHeader } from '@/components/ui';
import { fmtDate, money, today } from '@/lib/format';
import { rateCosts } from '@/lib/pricing';
import { getCarriers, getGovernorates } from '@/lib/data/refs';
import { createClient } from '@/lib/supabase/server';
import type { ShippingRate } from '@/lib/types';
import { addCarrier, cloneRates, deleteRate, setCarrierActive, setCarrierReturnPolicy } from '@/features/shipping/actions';

export const dynamic = 'force-dynamic';

export default async function ShippingPage({ searchParams }: { searchParams: Promise<{ carrier?: string }> }) {
  if (!(await allowed('shipping.view'))) return <NoAccess />;
  const sp = await searchParams;
  const canEdit = await allowed('shipping.edit');
  const canDelete = canEdit && (await allowed('delete'));
  const [carriers, governorates] = await Promise.all([getCarriers(), getGovernorates()]);
  const selected = carriers.find((c) => c.id === sp.carrier) ?? carriers[0];
  const govName = new Map(governorates.map((g) => [g.id, g.name]));
  let rates: ShippingRate[] = [];
  if (selected) {
    const supabase = await createClient();
    rates = await fetchAll<ShippingRate>((a, b) =>
      supabase.from('shipping_rates').select('*').eq('carrier_id', selected.id).order('governorate_id').order('effective_from', { ascending: false }).order('id').range(a, b),
    );
  }
  // The row currently in force for each governorate (latest effective date not in the future).
  const inForce = new Set<string>();
  const seen = new Set<number>();
  for (const r of rates) {
    if ((r.effective_from ?? '0000-01-01') <= today() && !seen.has(r.governorate_id)) {
      seen.add(r.governorate_id);
      inForce.add(r.id);
    }
  }
  const missing = selected ? governorates.filter((g) => !rates.some((r) => r.governorate_id === g.id)) : [];

  return (
    <>
      <PageHeader title="شركات الشحن والأسعار" subtitle="أسعار كل محافظة تُدخل مرة واحدة هنا، والطلبات والشحنات تقرأها حسب تاريخ الطلب." />

      <div className="mb-6 flex flex-wrap gap-2">
        {carriers.map((c) => (
          <Link key={c.id} href={`/shipping?carrier=${c.id}`} className={`btn hover:no-underline ${c.id === selected?.id ? 'btn-primary' : ''} ${c.active ? '' : 'opacity-50'}`}>
            {c.name}
          </Link>
        ))}
      </div>

      {canEdit && (
      <details className="card mb-6" open={carriers.length === 0}>
        <summary className="cursor-pointer font-semibold text-brand">+ إضافة شركة شحن</summary>
        <ActionForm action={addCarrier} submitLabel="إضافة الشركة" className="mt-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="اسم الشركة">
              <input name="name" required className="input" />
            </Field>
            <Field label="ملاحظات">
              <input name="notes" className="input" />
            </Field>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="return_standalone" /> الشركة تحاسب المرتجع بسعر المرتجع فقط (بدون سعر التوصيل)، مثل بوسطة
            </label>
          </div>
        </ActionForm>
      </details>
      )}

      {selected && (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-bold text-brand">
              أسعار {selected.name} {selected.active ? '' : '(موقوفة)'}
            </h2>
            {canEdit && (
            <div className="flex gap-2">
              <ConfirmButton
                action={setCarrierReturnPolicy.bind(null, selected.id, !selected.return_standalone)}
                label={selected.return_standalone ? 'المرتجع بسعر المرتجع فقط ✔ (اضغط للتغيير)' : 'المرتجع = توصيل + مرتجع (اضغط للتغيير)'}
                confirmText="تغيير طريقة محاسبة المرتجع لهذه الشركة؟ (تسري على الطلبات التي تُعاد حالتها أو تُعاد حساب شحناتها)"
                className="btn btn-sm"
              />
              <ConfirmButton action={setCarrierActive.bind(null, selected.id, !selected.active)} label={selected.active ? 'إيقاف الشركة' : 'تفعيل الشركة'} confirmText="تأكيد؟" className="btn btn-sm" />
              <Link href={`/shipping/rates/new?carrier=${selected.id}`} className="btn btn-primary btn-sm hover:no-underline">
                + سعر محافظة
              </Link>
            </div>
            )}
          </div>

          {missing.length > 0 && rates.length > 0 && (
            <p className="alert-warn mb-3">محافظات بدون سعر لهذه الشركة: {missing.map((m) => m.name).join('، ')}</p>
          )}
          {rates.some((r) => r.customer_shipping_price === 0) && (
            <p className="alert-warn mb-3">بعض المحافظات سعر الشحن على العميل فيها 0، وسيُحاسَب العميل بتكلفة الشركة الفعلية. عدّل الأسعار من زر (تعديل).</p>
          )}

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>المحافظة</th>
                  <th>يسري من</th>
                  <th>توصيل (قبل الضريبة)</th>
                  <th>رسوم الفتح</th>
                  <th>ضريبة</th>
                  <th>إجمالي التوصيل</th>
                  <th>على العميل</th>
                  <th>الدعم</th>
                  <th>إجمالي المرتجع</th>
                  <th>إجمالي الاستبدال</th>
                  <th>إجمالي استلام الاسترجاع</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rates.length === 0 && <EmptyRow cols={12} text="لا توجد أسعار لهذه الشركة بعد" />}
                {rates.map((r) => {
                  const c = rateCosts(r);
                  const support = c.delivery - (c.customerPrice || c.delivery);
                  return (
                    <tr key={r.id} className={inForce.has(r.id) ? '' : 'text-stone-400'}>
                      <td>{govName.get(r.governorate_id)}</td>
                      <td>
                        {fmtDate(r.effective_from)} {inForce.has(r.id) && <span className="badge bg-green-100">ساري</span>}
                      </td>
                      <td>{money(r.delivery_base_cost)}</td>
                      <td>{money(r.opening_fee)}</td>
                      <td>{(Number(r.tax_rate) * 100).toFixed(0)}%</td>
                      <td>{money(c.delivery)}</td>
                      <td className={c.customerPrice === 0 ? 'bg-yellow-100' : ''}>{money(c.customerPrice)}</td>
                      <td>{money(support)}</td>
                      <td>{money(c.returnToSender)}</td>
                      <td>{money(c.exchange)}</td>
                      <td>{money(c.pickup)}</td>
                      <td className="flex gap-2">
                        {canEdit && (
                          <Link href={`/shipping/rates/${r.id}`} className="btn btn-sm hover:no-underline">
                            تعديل
                          </Link>
                        )}
                        {canDelete && <ConfirmButton action={deleteRate.bind(null, r.id, selected.id)} label="حذف" confirmText="حذف السعر؟" />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canEdit && (
          <details className="card mt-6">
            <summary className="cursor-pointer font-semibold text-brand">تحديث الأسعار بتاريخ جديد (نسخ مع زيادة نسبة)</summary>
            <p className="mt-2 text-sm text-stone-500">ينسخ الأسعار السارية لكل المحافظات بتاريخ جديد. الطلبات القديمة لا تتأثر لأن السعر يُقرأ حسب تاريخ الطلب.</p>
            <ActionForm action={cloneRates.bind(null, selected.id)} submitLabel="إنشاء الأسعار الجديدة" className="mt-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="يسري من">
                  <input type="date" name="effective_from" required defaultValue={today()} className="input" />
                </Field>
                <Field label="زيادة % على أسعار الشركة (اختياري)">
                  <input type="number" name="increase_percent" step="0.01" defaultValue={0} className="input" />
                </Field>
              </div>
            </ActionForm>
          </details>
          )}
        </>
      )}
    </>
  );
}
