import type { IconName } from '@/components/ui/Icon';
import { REPORTS } from '@/features/analytics/report-list';
import { can, type Access, type Perm } from '@/lib/permissions';

export type NavLink = { href: string; label: string; needs?: Perm[]; anyOf?: Perm[] };
export type NavItem = NavLink & { icon: IconName; children?: NavLink[] };
export type NavSection = { title: string; items: NavItem[] };

const report = (key: string) => {
  const r = REPORTS.find((x) => x.key === key)!;
  return { href: `/analytics/${r.key}`, label: r.label, needs: r.needs };
};

/** Sidebar order: the basics on top (reports sit under the dashboard), then governorates, purchases and expenses on their own. */
const SECTIONS: NavSection[] = [
  { title: 'الأساسيات', items: [
    { href: '/', label: 'لوحة التحكم', icon: 'home', children: [
      { href: '/', label: 'نظرة عامة' },
      ...REPORTS.filter((r) => r.key !== 'governorates').map((r) => report(r.key)),
    ] },
    { href: '/orders', label: 'الطلبات', icon: 'orders', needs: ['orders.view'], children: [
      { href: '/orders', label: 'كل الطلبات' },
      { href: '/orders/inbox', label: 'طلبات المتاجر' },
    ] },
    { href: '/scan', label: 'مسح البوليصة', icon: 'scan', children: [
      { href: '/scan', label: 'المسح', anyOf: ['orders.edit', 'shipments.edit'] },
      { href: '/scan/report', label: 'تقرير المسح', anyOf: ['orders.view', 'shipments.view'] },
    ] },
    { href: '/shipments', label: 'الشحنات', icon: 'truck', needs: ['shipments.view'] },
    { href: '/conversations', label: 'محادثات واتساب', icon: 'chat', anyOf: ['orders.view', 'customers.view'] },
    { href: '/customers', label: 'العملاء', icon: 'users', needs: ['customers.view'] },
    { href: '/products', label: 'المنتجات والمخزون', icon: 'box', needs: ['products.view'] },
    { href: '/invoices', label: 'الفواتير', icon: 'invoice', needs: ['orders.view'] },
  ] },
  { title: 'المحافظات', items: [{ ...report('governorates'), label: 'تقرير المحافظات', icon: 'map' }] },
  { title: 'المشتريات', items: [
    { href: '/purchases', label: 'فواتير المشتريات', icon: 'inbox', needs: ['finance'] },
    { href: '/suppliers', label: 'الموردين', icon: 'team', needs: ['finance'] },
  ] },
  { title: 'المصروفات', items: [{ href: '/expenses', label: 'المصروفات والإعلانات', icon: 'wallet', needs: ['expenses.view'] }] },
  { title: 'الإدارة', items: [
    { href: '/shipping', label: 'شركات الشحن والأسعار', icon: 'tag', needs: ['shipping.view'] },
    { href: '/team', label: 'فريق العمل والصلاحيات', icon: 'team', needs: ['team'] },
    { href: '/settings', label: 'إعدادات الربط', icon: 'settings', needs: ['team'] },
    { href: '/profile', label: 'حسابي', icon: 'user' },
  ] },
];

/** Only what this person may open. A group without any visible child is hidden. */
export function navFor(access: Access): NavSection[] {
  const ok = (l: NavLink) => (l.needs ?? []).every((p) => can(access, p)) && (!l.anyOf || l.anyOf.some((p) => can(access, p)));
  return SECTIONS.map((s) => ({
    ...s,
    items: s.items.filter(ok).flatMap((item) => {
      if (!item.children) return [item];
      const children = item.children.filter(ok);
      // The group opens its first page this person may see.
      return children.length ? [{ ...item, href: children[0]!.href, children }] : [];
    }),
  })).filter((s) => s.items.length);
}
