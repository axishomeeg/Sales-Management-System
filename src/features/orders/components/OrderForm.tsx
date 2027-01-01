'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AreaPicker } from '@/components/ui/AreaPicker';
import { Field, StatusBadge } from '@/components/ui';
import {
  CS_CLASSIFICATIONS,
  ORDER_SOURCES,
  ORDER_STATUSES,
  ORDER_TYPES,
  PAYMENT_METHODS,
  RATINGS,
  SHIPPING_OFFERS,
  type OrderStatus,
  type OrderType,
  type ShippingOffer,
} from '@/lib/constants';
import { fmtDate, money, today } from '@/lib/format';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';
import { computeShipping, computeTotals, effectivePrice, findRate, round2 } from '@/lib/pricing';
import type { Carrier, Governorate, PriceHistory, Product, ShippingRate } from '@/lib/types';
import { lookupCustomer, lookupOriginal, saveOrder, type CustomerLookup, type OriginalOrder } from '@/features/orders/actions';
import { returnStage } from '@/lib/order-flow';
import { type OrderFormState, type OrderLineState } from '@/features/orders/form-state';

export type { OrderFormState, OrderLineState };

const n = (s: string) => {
  const v = Number(String(s).replace(/,/g, ''));
  return Number.isFinite(v) ? v : 0;
};

export function OrderForm({
  initial,
  orderNumber,
  products,
  history,
  rates,
  carriers,
  governorates,
  showCosts,
  readOnly = false,
}: {
  showCosts: boolean;
  readOnly?: boolean;
  initial: OrderFormState;
  orderNumber?: string;
  products: Pick<Product, 'id' | 'sku' | 'product_name' | 'variant_name' | 'purchase_cost' | 'base_sale_price' | 'discounted_sale_price'>[];
  history: Pick<PriceHistory, 'product_id' | 'effective_from' | 'purchase_cost' | 'base_sale_price' | 'discounted_sale_price'>[];
  rates: ShippingRate[];
  carriers: Carrier[];
  governorates: Governorate[];
}) {
  const router = useRouter();
  const [f, setF] = useState<OrderFormState>(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [lookup, setLookup] = useState<CustomerLookup | null>(null);
  // What the lookup typed for the previous phone, so it never leaks onto another customer.
  const autofilled = useRef<{ phone: string; values: Partial<OrderFormState> }>({ phone: '', values: {} });
  const upd = <K extends keyof OrderFormState>(k: K, v: OrderFormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const prodMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const isNormal = f.order_type === 'normal';
  const isReturn = f.order_type === 'return';

  // Customer lookup by phone (also gives the same-month repeat-customer alert).
  useEffect(() => {
    const phone = normalizePhone(f.phone);
    let cancelled = false;
    const clearPrevious = () => {
      const { phone: prevPhone, values } = autofilled.current;
      if (!prevPhone || prevPhone === phone) return;
      autofilled.current = { phone: '', values: {} };
      setF((s) => {
        const next = { ...s };
        for (const k of Object.keys(values) as (keyof OrderFormState)[]) {
          if (next[k] === values[k]) Object.assign(next, { [k]: '' });
        }
        return next;
      });
    };
    clearPrevious();
    if (!isValidEgyptianMobile(phone)) {
      setLookup(null);
      return;
    }
    const t = setTimeout(async () => {
      const res = await lookupCustomer(phone, f.order_date, f.id ?? null);
      if (cancelled) return;
      setLookup(res);
      const c = res.customer;
      if (!c || f.id || autofilled.current.phone === phone) return;
      const found: Partial<OrderFormState> = {
        full_name: c.full_name ?? '',
        secondary_phone: c.secondary_phone ?? '',
        area: c.area ?? '',
        address: c.address ?? '',
        district_id: c.bosta_district_id ?? '',
        governorate_id: c.governorate_id ? String(c.governorate_id) : '',
        customer_rating: c.delivery_rating ?? '',
        carrier_delivery_probability: c.carrier_delivery_probability != null ? String(c.carrier_delivery_probability) : '',
      };
      setF((s) => {
        const next = { ...s };
        const used: Partial<OrderFormState> = {};
        for (const [k, v] of Object.entries(found) as [keyof OrderFormState, string][]) {
          if (!next[k] && v) {
            Object.assign(next, { [k]: v });
            Object.assign(used, { [k]: v });
          }
        }
        // A district only makes sense with the governorate it belongs to.
        if (used.district_id && next.governorate_id !== found.governorate_id) {
          next.district_id = '';
          delete used.district_id;
        }
        autofilled.current = { phone, values: used };
        return next;
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [f.phone, f.order_date, f.id]);

  // Exchange / return: find the original order as soon as its number is typed, and fill the form from it.
  const [original, setOriginal] = useState<OriginalOrder | 'missing' | null>(null);
  const filledFrom = useRef('');
  useEffect(() => {
    const typed = f.original_order_number.trim();
    if (isNormal || typed.replace(/\D/g, '').length < 7) {
      setOriginal(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await lookupOriginal(typed, f.id ?? null);
      if (cancelled) return;
      setOriginal(res ?? 'missing');
      // An order being edited keeps what is already on it.
      if (!res || f.id || filledFrom.current === `${res.id}:${f.order_type}`) return;
      filledFrom.current = `${res.id}:${f.order_type}`;
      autofilled.current = { phone: normalizePhone(res.phone), values: {} };
      setF((s) => ({
        ...s,
        original_order_number: res.order_number,
        phone: res.phone,
        full_name: res.full_name,
        secondary_phone: res.secondary_phone,
        area: res.area,
        address: res.address,
        district_id: res.district_id,
        governorate_id: res.governorate_id,
        carrier_id: res.carrier_id || s.carrier_id,
        original_tracking: res.tracking,
        // A return lists what comes back; an exchange sends something new and lists what comes back apart.
        ...(s.order_type === 'return'
          ? { items: res.items.map((i) => ({ product_id: i.product_id, quantity: String(i.quantity), unit_sale_price: String(i.unit_sale_price), line_notes: '', touched: true })), return_items: [] }
          : { return_items: res.items.map((i) => ({ product_id: i.product_id, quantity: String(i.quantity) })) }),
      }));
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [f.original_order_number, f.order_type, f.id, isNormal]);

  // Re-price untouched lines when the order date changes (price history is effective-dated).
  useEffect(() => {
    setF((s) => ({
      ...s,
      items: s.items.map((it) => {
        const p = prodMap.get(it.product_id);
        if (!p || it.touched) return it;
        return { ...it, unit_sale_price: String(effectivePrice(p, history, s.order_date).price) };
      }),
    }));
  }, [f.order_date, history, prodMap]);

  const setItem = (idx: number, patch: Partial<OrderLineState>) => setF((s) => ({ ...s, items: s.items.map((it, i) => (i === idx ? { ...it, ...patch } : it)) }));
  const pickProduct = (idx: number, id: string) => {
    const p = prodMap.get(id);
    setItem(idx, { product_id: id, touched: false, unit_sale_price: p ? String(effectivePrice(p, history, f.order_date).price) : '' });
  };

  const gross = round2(f.items.reduce((a, it) => a + n(it.quantity) * n(it.unit_sale_price), 0));
  const rate = useMemo(() => findRate(rates, f.carrier_id || null, f.governorate_id ? Number(f.governorate_id) : null, f.order_date), [rates, f.carrier_id, f.governorate_id, f.order_date]);
  const ship = computeShipping({ orderType: f.order_type, offer: f.shipping_offer_type, rate, manualAmount: n(f.offer_amount) });
  const totals = computeTotals({
    orderType: f.order_type,
    offer: f.shipping_offer_type,
    itemsGross: gross,
    discount: n(f.discount),
    customerCharge: ship.customerCharge,
    deposit: round2(f.deposit_held + (f.id ? 0 : n(f.deposit_received))),
    partialAmount: n(f.offer_amount),
  });
  const depositMissing = n(f.deposit_required) - f.deposit_held - (f.id ? 0 : n(f.deposit_received)) > 0.001;

  const warnings: string[] = [];
  if (f.carrier_id && f.governorate_id && !rate) warnings.push('لا يوجد سعر لهذه الشركة والمحافظة في تاريخ الطلب. أضف السعر من صفحة شركات الشحن والأسعار.');
  if (rate && isNormal && f.shipping_offer_type !== 'free' && Number(rate.customer_shipping_price) === 0) warnings.push('سعر الشحن على العميل غير مسجل لهذه المحافظة، سيُحاسَب العميل بتكلفة الشركة الفعلية.');
  if (!f.carrier_id || !f.governorate_id) warnings.push('اختر المحافظة وشركة الشحن ليظهر سعر الشحن على العميل.');
  if (totals.remaining < 0) warnings.push('المدفوع مقدمًا أكبر من إجمالي الطلب.');
  // Picking the new product fills its full price, so say out loud what the courier will ask for.
  if (f.order_type === 'exchange' && f.courier_cash.trim() === '' && totals.remaining > 0) {
    warnings.push(`بوسطة هتحصّل ${money(totals.remaining)} من العميل وقت الاستبدال (سعر القطعة الجديدة كامل + الشحن). لو المطلوب فرق السعر بس أو مفيش فلوس، اكتبه في «المبلغ مع المندوب وقت الاستبدال» (0 = من غير تحصيل).`);
  }
  if (n(f.deposit_required) > totals.total) warnings.push('العربون المطلوب أكبر من إجمالي الطلب.');
  if (depositMissing && ['confirmed', 'preparing'].includes(f.status)) warnings.push('العربون لسه ما اتسجلش: الطلب هيقف «في انتظار الدفع» ومش هيتبعت لبوسطة لحد ما تسجل استلامه.');

  const submit = () => {
    setError(null);
    start(async () => {
      const res = await saveOrder({
        id: f.id ?? null,
        order_date: f.order_date,
        source: f.source || null,
        inbound_id: f.inbound_id ?? null,
        order_type: f.order_type,
        original_order_number: f.original_order_number || null,
        customer: { phone: f.phone, full_name: f.full_name || null, secondary_phone: f.secondary_phone || null, area: f.area || null, address: f.address || null, district_id: f.district_id || null },
        governorate_id: f.governorate_id ? Number(f.governorate_id) : null,
        carrier_id: f.carrier_id || null,
        tracking_number: f.tracking_number || null,
        items: f.items.map((it) => ({ product_id: it.product_id, quantity: n(it.quantity), unit_sale_price: n(it.unit_sale_price), line_notes: it.line_notes || null })),
        shipping_offer_type: f.shipping_offer_type,
        offer_amount: n(f.offer_amount),
        discount: n(f.discount),
        deposit_required: n(f.deposit_required),
        deposit_received: f.id ? 0 : n(f.deposit_received),
        deposit_method: f.deposit_method || null,
        adjustment: n(f.adjustment),
        adjustment_note: f.adjustment_note || null,
        status: f.status,
        previous_status: f.id ? initial.status : null,
        follow_up_date: f.status === 'postponed' && f.follow_up_date ? f.follow_up_date : null,
        confirmation_calls: Math.round(n(f.confirmation_calls)),
        customer_rating: f.customer_rating || null,
        carrier_delivery_probability: f.carrier_delivery_probability === '' ? null : n(f.carrier_delivery_probability),
        cs_classification: f.cs_classification || null,
        cs_notes: f.cs_notes || null,
        customer_note: f.customer_note || null,
        notes: f.notes || null,
        courier_note: f.courier_note || null,
        allow_open: yesNo(f.allow_open),
        flex_fee: yesNo(f.flex_fee),
        original_tracking: f.original_tracking || null,
        courier_cash: f.courier_cash.trim() === '' ? null : n(f.courier_cash),
        return_description: f.return_description || null,
        return_count: f.return_count.trim() === '' ? null : Math.round(n(f.return_count)),
        return_reason: f.return_reason || null,
        return_items: f.order_type === 'exchange' ? f.return_items.filter((l) => l.product_id && n(l.quantity) > 0).map((l) => ({ product_id: l.product_id, quantity: n(l.quantity) })) : [],
        flex_paid: askFlex ? yesNo(f.flex_paid) : null,
        flex_paid_amount: askFlex && f.flex_paid === 'yes' ? n(f.flex_paid_amount) : 0,
      });
      if ('error' in res) {
        if (res.id && !f.id) {
          window.alert(res.error);
          router.push(`/orders/${res.id}`);
          return;
        }
        setError(res.error);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      // A store order goes back to the inbox, ready for the next one.
      router.push(f.inbound_id ? '/orders/inbox' : '/orders');
      router.refresh();
    });
  };

  const askFlex = isNormal && (f.status === 'returned' || f.status === 'return_to_sender');
  const yesNo = (v: string) => (v === '' ? null : v === 'yes');

  const partialLabel = isNormal ? 'المبلغ المدفوع مقدمًا (بخلاف العربون)' : 'نصيب العميل من تكلفة الشحن';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="space-y-5"
    >
      {error && <p className="alert-error">{error}</p>}
      <fieldset disabled={readOnly} className="min-w-0 space-y-5">

      {/* 1. Customer + confirmation data (what customer service needs first) */}
      <section className="card">
        <h2 className="mb-3 font-bold text-brand">بيانات العميل والتأكيد {orderNumber && <span className="badge ms-2 bg-stone-100">{orderNumber}</span>}</h2>
        {!isNormal && (
          <div className="mb-4 grid gap-4 rounded-md bg-brand-light p-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="رقم الطلب الأصلي" hint="اكتبه والبيانات تتملى لوحدها. مثال: AX27-03-012">
              <input value={f.original_order_number} onChange={(e) => upd('original_order_number', e.target.value)} className="input" dir="ltr" />
            </Field>
            <Field label={isReturn ? 'سبب الاسترجاع' : 'سبب الاستبدال'} className="sm:col-span-1 lg:col-span-2">
              <input value={f.return_reason} maxLength={400} onChange={(e) => upd('return_reason', e.target.value)} className="input" />
            </Field>
            <div className="self-center text-sm" role="status">
              {original === 'missing' && <p className="font-semibold text-red-700">✕ مفيش طلب بالرقم ده</p>}
              {original && original !== 'missing' && (
                <>
                  <p className="font-semibold text-emerald-700">
                    ✓ لقينا <Link href={`/orders/${original.id}`} target="_blank" dir="ltr">{original.order_number}</Link>
                  </p>
                  <p>{original.full_name} — <StatusBadge status={original.order_status} /></p>
                </>
              )}
            </div>
            {original && original !== 'missing' && original.previous.length > 0 && (
              <p className="alert-warn sm:col-span-2 lg:col-span-4">
                الطلب ده عليه قبل كده:{' '}
                {original.previous.map((x) => (
                  <Link key={x.id} href={`/orders/${x.id}`} target="_blank" className="me-3">
                    {x.order_number} ({returnStage({ order_type: x.order_type as OrderType, order_status: x.order_status as OrderStatus })})
                  </Link>
                ))}
              </p>
            )}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="تاريخ الطلب *">
            <input type="date" required value={f.order_date} onChange={(e) => upd('order_date', e.target.value)} className="input" />
          </Field>
          <Field label={f.id ? 'مصدر الطلب' : 'مصدر الطلب *'}>
            <select required={!f.id} value={f.source} onChange={(e) => upd('source', e.target.value as OrderFormState['source'])} className="input">
              <option value="">— جاي منين؟ —</option>
              {ORDER_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          <Field label="رقم الهاتف *" hint="يقبل +20 والأرقام العربية">
            <input required value={f.phone} onChange={(e) => upd('phone', e.target.value)} className="input" dir="ltr" placeholder="01XXXXXXXXX" />
          </Field>
          <Field label="اسم العميل">
            <input value={f.full_name} onChange={(e) => upd('full_name', e.target.value)} className="input" />
          </Field>
          <Field label="هاتف ثانٍ">
            <input value={f.secondary_phone} onChange={(e) => upd('secondary_phone', e.target.value)} className="input" dir="ltr" />
          </Field>
          <Field label="عدد مكالمات التأكيد">
            <input type="number" min={0} max={99} value={f.confirmation_calls} onChange={(e) => upd('confirmation_calls', e.target.value)} className="input" />
          </Field>
          <Field label="تقييم العميل (من شركة الشحن)">
            <select value={f.customer_rating} onChange={(e) => upd('customer_rating', e.target.value)} className="input">
              <option value="">—</option>
              {RATINGS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="نسبة احتمال استلامه للطلب %">
            <input type="number" min={0} max={100} step="0.01" value={f.carrier_delivery_probability} onChange={(e) => upd('carrier_delivery_probability', e.target.value)} className="input" />
          </Field>
          <Field label="نوع الطلب">
            <select value={f.order_type} onChange={(e) => upd('order_type', e.target.value as OrderType)} className="input">
              {ORDER_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="المحافظة">
            <select value={f.governorate_id} onChange={(e) => setF((s) => ({ ...s, governorate_id: e.target.value, district_id: '' }))} className="input">
              <option value="">— اختر —</option>
              {governorates.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="العنوان بالتفصيل" className="sm:col-span-2 lg:col-span-3" hint="الشارع ورقم العمارة والدور والشقة وأقرب علامة">
            <input value={f.address} onChange={(e) => upd('address', e.target.value)} className="input" />
          </Field>
          <div className="sm:col-span-2">
            <span className="label">منطقة بوسطة</span>
            <AreaPicker
              governorateId={f.governorate_id}
              address={f.address}
              value={f.district_id}
              disabled={readOnly}
              onChange={(id, name) => setF((s) => ({ ...s, district_id: id, area: name || s.area }))}
            />
          </div>
          <Field label="المنطقة (كتابة حرة)">
            <input value={f.area} onChange={(e) => upd('area', e.target.value)} className="input" />
          </Field>
        </div>

        {lookup?.customer && (
          <p className="mt-3 text-sm text-stone-600">
            عميل مسجل: {lookup.stats.total} طلب سابق — {lookup.stats.delivered} مكتمل / {lookup.stats.returned} مرتجع
            {lookup.customer.internal_delivery_rate != null && <> — نسبة استلامه من سجلاتنا {Number(lookup.customer.internal_delivery_rate).toFixed(0)}%</>}
          </p>
        )}
        {lookup && lookup.sameMonth.length > 0 && (
          <div className="alert-warn mt-3">
            🔁 <b>عميل متكرر في نفس الشهر</b> — راجع حالة طلبه السابق قبل الاتصال (تنبيه فقط، لا يمنع الحفظ):
            <ul className="mt-1 list-inside list-disc">
              {lookup.sameMonth.map((o) => (
                <li key={o.id}>
                  <Link href={`/orders/${o.id}`} target="_blank">
                    {o.order_number}
                  </Link>{' '}
                  — {fmtDate(o.order_date)} — <StatusBadge status={o.order_status} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 2. Items */}
      <section className="card">
        <h2 className="mb-3 font-bold text-brand">
          {isReturn ? 'المنتجات اللي هترجع من العميل' : f.order_type === 'exchange' ? 'المنتج الجديد (اللي هيتبعت للعميل)' : 'المنتجات المطلوبة (للتأكيد مع العميل)'}
        </h2>
        <div className="space-y-3">
          {f.items.map((it, idx) => (
            <div key={idx} className="grid items-end gap-3 sm:grid-cols-12">
              <Field label={idx === 0 ? 'المنتج - الفاريانت' : ''} className="sm:col-span-5">
                <select required value={it.product_id} onChange={(e) => pickProduct(idx, e.target.value)} className="input">
                  <option value="">— اختر المنتج —</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.product_name}
                      {p.variant_name ? ` - ${p.variant_name}` : ''} ({p.sku})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={idx === 0 ? 'الكمية' : ''} className="sm:col-span-2">
                <input type="number" min={1} step="1" required value={it.quantity} onChange={(e) => setItem(idx, { quantity: e.target.value })} className="input" />
              </Field>
              <Field label={idx === 0 ? 'سعر الوحدة' : ''} className="sm:col-span-2">
                <input type="number" min={0} step="0.01" required value={it.unit_sale_price} onChange={(e) => setItem(idx, { unit_sale_price: e.target.value, touched: true })} className="input" />
              </Field>
              <div className="text-sm font-semibold sm:col-span-2">{money(n(it.quantity) * n(it.unit_sale_price))}</div>
              <button
                type="button"
                className="btn btn-sm sm:col-span-1"
                disabled={f.items.length === 1}
                onClick={() => setF((s) => ({ ...s, items: s.items.filter((_, i) => i !== idx) }))}
              >
                حذف
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-sm mt-3"
          onClick={() => setF((s) => ({ ...s, items: [...s.items, { product_id: '', quantity: '1', unit_sale_price: '', line_notes: '', touched: false }] }))}
        >
          + إضافة منتج آخر
        </button>
        {f.order_type === 'exchange' && (
          <div className="mt-4 border-t border-stone-100 pt-4">
            <h3 className="mb-1 text-sm font-bold text-brand">القطع اللي هترجع من العميل</h3>
            <p className="mb-3 text-xs text-stone-500">بتتضاف للمخزون لما تمسح الشحنة الراجعة وتأكد إنها وصلت.</p>
            <div className="space-y-3">
              {f.return_items.map((line, idx) => {
                const own = original && original !== 'missing' ? original.items : [];
                const listed = own.some((i) => i.product_id === line.product_id) || !line.product_id;
                const setLine = (patch: Partial<OrderFormState['return_items'][number]>) =>
                  setF((s) => ({ ...s, return_items: s.return_items.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));
                return (
                  <div key={idx} className="grid items-end gap-3 sm:grid-cols-12">
                    <Field label={idx === 0 ? 'القطعة' : ''} className="sm:col-span-7">
                      <select value={line.product_id} onChange={(e) => setLine({ product_id: e.target.value })} className="input">
                        <option value="">— اختر —</option>
                        {own.length > 0 && listed
                          ? own.map((i) => <option key={i.product_id} value={i.product_id}>{i.name}</option>)
                          : products.map((p) => <option key={p.id} value={p.id}>{p.product_name}{p.variant_name ? ` - ${p.variant_name}` : ''} ({p.sku})</option>)}
                      </select>
                    </Field>
                    <Field label={idx === 0 ? 'الكمية' : ''} className="sm:col-span-2">
                      <input type="number" min={1} step="1" value={line.quantity} onChange={(e) => setLine({ quantity: e.target.value })} className="input" />
                    </Field>
                    <button type="button" className="btn btn-sm sm:col-span-1" onClick={() => setF((s) => ({ ...s, return_items: s.return_items.filter((_, i) => i !== idx) }))}>
                      حذف
                    </button>
                  </div>
                );
              })}
            </div>
            <button type="button" className="btn btn-sm mt-3" onClick={() => setF((s) => ({ ...s, return_items: [...s.return_items, { product_id: '', quantity: '1' }] }))}>
              + قطعة راجعة
            </button>
          </div>
        )}
      </section>

      {/* 3. Shipping + money */}
      <section className="card">
        <h2 className="mb-3 font-bold text-brand">الشحن والتحصيل</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="شركة الشحن">
            <select value={f.carrier_id} onChange={(e) => upd('carrier_id', e.target.value)} className="input">
              <option value="">— اختر —</option>
              {carriers
                .filter((c) => c.active || c.id === f.carrier_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="نوع عرض الشحن">
            <select value={f.shipping_offer_type} onChange={(e) => upd('shipping_offer_type', e.target.value as ShippingOffer)} className="input">
              {SHIPPING_OFFERS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {f.shipping_offer_type === 'partial' && (
            <Field label={partialLabel}>
              <input type="number" min={0} step="0.01" value={f.offer_amount} onChange={(e) => upd('offer_amount', e.target.value)} className="input" />
            </Field>
          )}
          <Field label="رقم التتبع">
            <input value={f.tracking_number} onChange={(e) => upd('tracking_number', e.target.value)} className="input" dir="ltr" />
          </Field>
          <Field label="قيمة الخصم">
            <input type="number" min={0} step="0.01" value={f.discount} onChange={(e) => upd('discount', e.target.value)} className="input" />
          </Field>
          <Field label="العربون المطلوب" hint={f.id ? `المستلم حتى الآن: ${money(f.deposit_held)}` : 'سيبه فاضي لو مفيش عربون'}>
            <input type="number" min={0} step="0.01" value={f.deposit_required} onChange={(e) => upd('deposit_required', e.target.value)} className="input" />
          </Field>
          {!f.id && (
            <>
              <Field label="استلمت منه دلوقتي" hint="لو دفع بالفعل">
                <input type="number" min={0} step="0.01" value={f.deposit_received} onChange={(e) => upd('deposit_received', e.target.value)} className="input" />
              </Field>
              {n(f.deposit_received) > 0 && (
                <Field label="طريقة الدفع">
                  <select value={f.deposit_method} onChange={(e) => upd('deposit_method', e.target.value)} className="input">
                    <option value="">—</option>
                    {PAYMENT_METHODS.map((m) => <option key={m}>{m}</option>)}
                  </select>
                </Field>
              )}
            </>
          )}
          <Field label="خسائر/إيرادات إضافية" hint="موجب = تكلفة إضافية، سالب = إيراد (مثل عربون محتجز)">
            <input type="number" step="0.01" value={f.adjustment} onChange={(e) => upd('adjustment', e.target.value)} className="input" />
          </Field>
          <Field label="سبب التسوية الإضافية">
            <input value={f.adjustment_note} onChange={(e) => upd('adjustment_note', e.target.value)} className="input" />
          </Field>
        </div>

        <div className="mt-4 border-t border-stone-100 pt-4">
          <h3 className="mb-3 text-sm font-bold text-brand">بيانات بوسطة</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="ملاحظات للمندوب" hint="دي بس اللي بتتبعت لبوسطة وتظهر للمندوب" className="sm:col-span-2 lg:col-span-4">
              <input value={f.courier_note} maxLength={400} onChange={(e) => upd('courier_note', e.target.value)} className="input" />
            </Field>
            {!isReturn && (
              <Field label="السماح للعميل بفتح الشحنة" hint="محتاج رابط صورة لكل منتج">
                <select value={f.allow_open} onChange={(e) => upd('allow_open', e.target.value as OrderFormState['allow_open'])} className="input">
                  <option value="">حسب الإعداد الافتراضي</option>
                  <option value="yes">مسموح</option>
                  <option value="no">غير مسموح</option>
                </select>
              </Field>
            )}
            {isNormal && (
              <Field label="فليكس شيب عند الرفض" hint={`المبلغ = مصاريف الشحن على العميل (${money(f.shipping_offer_type === 'prepaid' ? 0 : ship.customerCharge)})`}>
                <select value={f.flex_fee} onChange={(e) => upd('flex_fee', e.target.value as OrderFormState['flex_fee'])} className="input">
                  <option value="">حسب الإعداد الافتراضي</option>
                  <option value="yes">مفعّل</option>
                  <option value="no">مقفول</option>
                </select>
              </Field>
            )}
            {!isNormal && (
              <>
                <Field label="رقم تتبع الشحنة الأصلية" hint="سيبه فاضي ويتملى من الطلب الأصلي">
                  <input value={f.original_tracking} onChange={(e) => upd('original_tracking', e.target.value)} className="input" dir="ltr" />
                </Field>
                <Field
                  label={isReturn ? 'مبلغ يترد للعميل مع المندوب (بالسالب)' : 'المبلغ مع المندوب وقت الاستبدال'}
                  hint={isReturn ? 'مثال: -500. سيبه فاضي لو مفيش' : `سيبه فاضي = المتبقي (${money(totals.remaining)}). موجب تحصيل، سالب رد للعميل`}
                >
                  <input type="number" step="0.01" value={f.courier_cash} onChange={(e) => upd('courier_cash', e.target.value)} className="input" />
                </Field>
              </>
            )}
            {f.order_type === 'exchange' && (
              <>
                <Field label="وصف القطعة الراجعة (للمندوب)" hint="سيبه فاضي = القطع المختارة فوق">
                  <input value={f.return_description} maxLength={400} onChange={(e) => upd('return_description', e.target.value)} className="input" />
                </Field>
                <Field label="عدد القطع الراجعة">
                  <input type="number" min={1} step="1" value={f.return_count} onChange={(e) => upd('return_count', e.target.value)} className="input" />
                </Field>
              </>
            )}
          </div>
        </div>

        {warnings.map((w) => (
          <p key={w} className="alert-warn mt-3">
            ⚠ {w}
          </p>
        ))}

        <div className="mt-4 grid gap-3 rounded-md bg-brand-light p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {!isReturn && (
            <div>
              المنتجات بعد الخصم: <b>{money(totals.net)}</b>
            </div>
          )}
          <div>
            مصاريف الشحن على العميل: <b>{money(ship.customerCharge)}</b>
          </div>
          <div className="text-base">
            إجمالي المطلوب من العميل: <b className="text-brand">{money(totals.total)}</b>
          </div>
          <div className="text-base">
            المتبقي للتحصيل عند الاستلام: <b className="text-red-700">{money(totals.remaining)}</b>
          </div>
          {showCosts && (
            <div className="text-xs text-stone-500 lg:col-span-4">
              تكلفة الشركة الفعلية {money(ship.actual)} — دعم الشحن الذي تتحمله {money(ship.support)}
            </div>
          )}
        </div>
      </section>

      {/* 4. Status + notes */}
      <section className="card">
        <h2 className="mb-3 font-bold text-brand">الحالة والملاحظات</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="حالة الطلب" hint={f.id && initial.status !== 'returned' ? '«مرتجع» بتتسجل من شاشة المسح لما المنتج يوصل' : undefined}>
            <select value={f.status} onChange={(e) => upd('status', e.target.value as OrderStatus)} className="input" style={{ background: ORDER_STATUSES.find((s) => s.value === f.status)?.color }}>
              {ORDER_STATUSES.filter((s) => s.value !== 'returned' || !f.id || initial.status === 'returned').map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          {askFlex && (
            <>
              <Field label="العميل دفع رسوم فليكس شيب؟ *">
                <select
                  required={!initial.status.startsWith('return') || initial.flex_paid !== ''}
                  value={f.flex_paid}
                  onChange={(e) => {
                    const v = e.target.value as OrderFormState['flex_paid'];
                    setF((s) => ({ ...s, flex_paid: v, flex_paid_amount: v === 'yes' && !s.flex_paid_amount ? String(ship.customerCharge || '') : s.flex_paid_amount }));
                  }}
                  className="input"
                >
                  <option value="">— اختر —</option>
                  <option value="yes">أيوه دفع</option>
                  <option value="no">لأ مدفعش</option>
                </select>
              </Field>
              {f.flex_paid === 'yes' && (
                <Field label="المبلغ اللي دخل لك *">
                  <input type="number" min={0.01} step="0.01" required value={f.flex_paid_amount} onChange={(e) => upd('flex_paid_amount', e.target.value)} className="input" />
                </Field>
              )}
            </>
          )}
          {f.status === 'postponed' && (
            <Field label="يوم التأجيل المطلوب *" hint="هيظهر تنبيه في اليوم ده">
              <input type="date" required value={f.follow_up_date} onChange={(e) => upd('follow_up_date', e.target.value)} className="input" />
            </Field>
          )}
          <Field label="تصنيف خدمة العملاء">
            <select value={f.cs_classification} onChange={(e) => upd('cs_classification', e.target.value)} className="input">
              <option value="">—</option>
              {CS_CLASSIFICATIONS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
          <Field label="ملاحظات خدمة العملاء" className="sm:col-span-2">
            <input value={f.cs_notes} onChange={(e) => upd('cs_notes', e.target.value)} className="input" />
          </Field>
          <Field label="ملاحظات العميل (داخلية)" className="sm:col-span-2">
            <input value={f.customer_note} onChange={(e) => upd('customer_note', e.target.value)} className="input" />
          </Field>
          <Field label="ملاحظات داخلية" className="sm:col-span-2">
            <input value={f.notes} onChange={(e) => upd('notes', e.target.value)} className="input" />
          </Field>
        </div>
      </section>

      </fieldset>

      <div className="flex items-center gap-3">
        {!readOnly && (
          <button type="submit" disabled={pending} className="btn btn-primary">
            {pending ? 'جارٍ الحفظ…' : f.id ? 'حفظ التعديلات' : 'حفظ الطلب'}
          </button>
        )}
        <Link href="/orders" className="btn hover:no-underline">
          {readOnly ? 'رجوع' : 'إلغاء'}
        </Link>
      </div>
    </form>
  );
}
