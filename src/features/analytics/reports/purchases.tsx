import Link from 'next/link';
import { fetchAll } from '@/lib/fetch-all';
import { fmtDate, money, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { Kpis, Table, group, inPeriod, productName, sum, type Filter } from './shared';

export async function PurchasesReport(f: Filter) {
  const db = await createClient();
  const [all, payments, balances, lines, stock, costs] = await Promise.all([
    inPeriod(db, f, 'v_purchase_totals', 'id,ref_number,supplier_id,supplier_name,purchase_date,status,net_total,paid,remaining', 'purchase_date'),
    inPeriod(db, f, 'supplier_payments', 'id,supplier_id,kind,amount,voided_at', 'paid_on'),
    fetchAll<any>((a, b) => db.from('v_supplier_balances').select('id,name,due').order('id').range(a, b)),
    fetchAll<any>((a, b) =>
      db.from('purchase_items')
        .select('id,product_id,quantity_received,quantity_returned,unit_cost,landed_unit_cost,products(product_name,variant_name),purchases!inner(purchase_date,status)')
        .eq('purchases.status', 'received')
        .gte('purchases.purchase_date', f.from)
        .lte('purchases.purchase_date', f.to)
        .order('id')
        .range(a, b),
    ),
    fetchAll<any>((a, b) => db.from('v_inventory_balances').select('product_id,current_stock').order('product_id').range(a, b)),
    fetchAll<any>((a, b) => db.from('v_product_costs').select('product_id,purchase_cost').order('product_id').range(a, b)),
  ]);
  const invoices = all.filter((r) => r.status === 'received');
  const paid = payments.filter((p) => !p.voided_at).reduce((s, p) => s + (p.kind === 'refund' ? -1 : 1) * Number(p.amount), 0);
  const dues = balances.reduce((s, r) => s + Math.max(0, Number(r.due)), 0);
  const cost = new Map(costs.map((c) => [c.product_id, Number(c.purchase_cost)]));
  const inventory = stock.reduce((s, r) => s + Math.max(0, Number(r.current_stock)) * (cost.get(r.product_id) ?? 0), 0);
  const due = new Map(balances.map((b) => [b.id, Number(b.due)]));

  return (
    <>
      <Kpis
        items={[
          { icon: 'inbox', label: 'مشتريات الفترة', value: money(sum(invoices, 'net_total')) },
          { icon: 'wallet', label: 'مدفوع للموردين في الفترة', value: money(paid) },
          { icon: 'users', label: 'مستحقات الموردين دلوقتي', value: money(dues), negative: dues > 0 },
          { icon: 'box', label: 'قيمة المخزون دلوقتي (بالتكلفة)', value: money(inventory) },
        ]}
      />
      <p className="text-sm text-muted">المشتريات مش داخلة في حساب الربح. تكلفة البضاعة بتتخصم لما الطلب يتسلم، والمصروفات ليها تقرير لوحدها.</p>
      <Table
        title="حسب المورد"
        head={['المورد', 'الفواتير', 'قيمة المشتريات', 'المتبقي على فواتير الفترة', 'المستحق له دلوقتي']}
        rows={group(invoices, (r) => r.supplier_id ?? '').map(([id, list]) => [
          id ? <Link key="s" href={`/suppliers/${id}`}>{list[0].supplier_name}</Link> : '—',
          num(list.length),
          money(sum(list, 'net_total')),
          money(sum(list, 'remaining')),
          money(Math.max(0, due.get(id) ?? 0)),
        ])}
      />
      <Table
        title="حسب المنتج"
        head={['المنتج', 'الكمية (بعد المرتجع)', 'متوسط سعر الشراء', 'متوسط التكلفة بالمصاريف', 'قيمة الشراء']}
        rows={group(lines, (l) => l.product_id).map(([, list]) => {
          const qty = list.reduce((s, l) => s + Number(l.quantity_received) - Number(l.quantity_returned), 0);
          const value = list.reduce((s, l) => s + (Number(l.quantity_received) - Number(l.quantity_returned)) * Number(l.unit_cost), 0);
          const landed = list.reduce((s, l) => s + (Number(l.quantity_received) - Number(l.quantity_returned)) * Number(l.landed_unit_cost ?? l.unit_cost), 0);
          return [productName(list[0].products), num(qty), qty ? money(value / qty) : '—', qty ? money(landed / qty) : '—', money(value)];
        })}
      />
      <Table
        title="فواتير الفترة"
        head={['المرجع', 'التاريخ', 'المورد', 'الإجمالي', 'المدفوع', 'المتبقي']}
        rows={[...invoices].sort((a, b) => b.purchase_date.localeCompare(a.purchase_date)).map((r) => [
          <Link key="r" href={`/purchases/${r.id}`} dir="ltr">{r.ref_number}</Link>,
          fmtDate(r.purchase_date),
          r.supplier_name ?? '—',
          money(r.net_total),
          money(r.paid),
          money(r.remaining),
        ])}
      />
    </>
  );
}
