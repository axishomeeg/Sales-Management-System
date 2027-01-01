import { saveBonus } from '@/features/analytics/actions';
import { BarList, ChartCard, Insight } from '@/features/analytics/components/charts';
import { money0, num } from '@/lib/format';
import { createClient } from '@/lib/supabase/server';
import { bonusValue, confirmed, delivered, group, loadOrders, rate, Table, type Filter, type O } from './shared';

export async function TeamReport(f: Filter) {
  const db = await createClient();
  const [orders, bonus, { data: staff }, { data: scans }] = await Promise.all([
    loadOrders(db, f, 'source,created_by,confirmed_at,shipped_at'),
    bonusValue(db),
    db.from('staff_members').select('user_id,full_name,email'),
    db.from('scan_events').select('user_id,user_name,action').gte('scanned_at', `${f.from}T00:00:00+02:00`).lte('scanned_at', `${f.to}T23:59:59+02:00`),
  ]);
  const names = new Map((staff ?? []).map((s: any) => [s.user_id, s.full_name || s.email]));
  const people = group<O>(orders, (o) => o.created_by ?? '').map(([id, g]) => ({
    id,
    name: names.get(id) ?? 'غير محدد',
    total: g.length,
    confirmed: g.filter(confirmed).length,
    delivered: g.filter((o) => delivered(o) && o.order_type === 'normal').length,
    social: g.filter((o) => ['whatsapp', 'meta'].includes(o.source)).length,
  }));
  const real = people.filter((p) => p.id);
  const top = [...real].sort((a, b) => b.delivered - a.delivered)[0];
  const scanned = group<any>(scans ?? [], (s) => s.user_name ?? 'غير محدد');

  return (
    <>
      <Insight points={[
        top && top.delivered > 0 && `أكتر طلبات متسلّمة: ${top.name} (${num(top.delivered)} طلب${bonus ? `، بونص ${money0(top.delivered * bonus)}` : ''}).`,
        !bonus && 'قيمة البونص لسه صفر: اكتبها تحت عشان يتحسب لكل موظف.',
        scanned[0] && `أكتر واحد مسح بوالص: ${scanned[0][0]} (${num(scanned[0][1].length)} بوليصة).`,
      ]} />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <ChartCard title="الطلبات المتسلّمة لكل موظف" note="حسب مين سجّل الطلب">
          <BarList rows={[...real].sort((a, b) => b.delivered - a.delivered).map((p) => ({ label: p.name, value: p.delivered, display: `${num(p.delivered)} من ${num(p.total)}` }))} />
        </ChartCard>
        <ChartCard title="مسح البوالص لكل موظف" note="تسليم للشحن واستلام مرتجعات">
          <BarList rows={scanned.map(([name, g]) => ({ label: name, value: g.length, display: `${num(g.filter((s: any) => s.action === 'ship').length)} شحن · ${num(g.filter((s: any) => s.action === 'return').length)} مرتجع` }))} />
        </ChartCard>
      </div>
      <form action={saveBonus} className="card flex flex-wrap items-end gap-3">
        <label className="text-sm">قيمة البونص لكل أوردر مسلّم<input type="number" name="bonus" min="0" step="0.5" defaultValue={bonus} className="input" /></label>
        <button className="btn btn-primary">حفظ قيمة البونص</button>
      </form>
      <Table head={['الموظف', 'الطلبات', 'المؤكد', 'نسبة التأكيد', 'المسلّم', 'من واتساب وميتا', 'البونص']} rows={people.map((p) => [
        p.name, num(p.total), num(p.confirmed), rate(p.confirmed, p.total), num(p.delivered), num(p.social), p.id ? money0(p.delivered * bonus) : '—',
      ])} />
    </>
  );
}
