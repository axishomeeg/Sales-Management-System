import { money0, num } from '@/lib/format';
import type { YearData } from '@/features/dashboard/data';

export function MonthlyReport({ months, finance }: { months: YearData['months']; finance: boolean }) {
  return (
    <section>
      <h2 className="card-title mb-2">التقرير الشهري</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>الشهر</th>
              <th>الطلبات</th>
              <th>مسلّمة</th>
              <th>ملغاة</th>
              <th>مرتجعة</th>
              {finance && (
                <>
                  <th>المبيعات</th>
                  <th>ربح الطلبات</th>
                  <th>الخسائر</th>
                  <th>المصروفات</th>
                  <th>صافي الربح</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {months.map(({ name, m }) => {
              const net = Number(m?.net_profit ?? 0);
              return (
                <tr key={name}>
                  <td className="font-semibold">{name}</td>
                  <td>{num(m?.orders_count ?? 0)}</td>
                  <td>{num(m?.delivered_count ?? 0)}</td>
                  <td>{num(m?.cancelled_count ?? 0)}</td>
                  <td>{num(m?.returned_count ?? 0)}</td>
                  {finance && (
                    <>
                      <td>{money0(m?.sales ?? 0)}</td>
                      <td>{money0(m?.order_profit ?? 0)}</td>
                      <td>{money0(m?.losses ?? 0)}</td>
                      <td>{money0(m?.expenses ?? 0)}</td>
                      <td className={`font-bold ${net >= 0 ? 'text-good' : 'text-bad'}`}>{money0(net)}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
