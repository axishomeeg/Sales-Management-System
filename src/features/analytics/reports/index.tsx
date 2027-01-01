import type { ReactNode } from 'react';
import { AdsReport } from './ads';
import { ExpensesReport } from './expenses';
import { FunnelReport } from './funnel';
import { GovernoratesReport } from './governorates';
import { ProductsReport } from './products';
import { ProfitReport } from './profit';
import { PurchasesReport } from './purchases';
import { ReturnsReport } from './returns';
import { StatusesReport } from './statuses';
import { TeamReport } from './team';
import type { Filter } from './shared';

const REPORT_VIEWS: Record<string, (f: Filter) => Promise<ReactNode>> = {
  funnel: FunnelReport,
  products: ProductsReport,
  statuses: StatusesReport,
  team: TeamReport,
  ads: AdsReport,
  profit: ProfitReport,
  returns: ReturnsReport,
  governorates: GovernoratesReport,
  purchases: PurchasesReport,
  expenses: ExpensesReport,
};

export async function Report({ name, f }: { name: string; f: Filter }) {
  return <div className="space-y-4">{await REPORT_VIEWS[name]?.(f)}</div>;
}
