// The keys match public.has_perm() in supabase/migrations/…06_permissions.sql, where they are enforced.
export const MODULES = [
  { key: 'orders', label: 'الطلبات' },
  { key: 'customers', label: 'العملاء' },
  { key: 'shipments', label: 'الشحنات' },
  { key: 'shipping', label: 'شركات الشحن والأسعار' },
  { key: 'products', label: 'المنتجات والمخزون' },
  { key: 'expenses', label: 'المصروفات' },
] as const;

export const EXTRA_PERMS = [
  { key: 'finance', label: 'رؤية الأرباح والمشتريات والموردين وتكلفة الشراء وتعديل الأسعار' },
  { key: 'delete', label: 'حذف السجلات' },
] as const;

export type Perm = `${(typeof MODULES)[number]['key']}.${'view' | 'edit'}` | 'finance' | 'delete' | 'team';

export const ALL_PERMS: string[] = [...MODULES.flatMap((m) => [`${m.key}.view`, `${m.key}.edit`]), ...EXTRA_PERMS.map((p) => p.key)];

/** Ready-made starting points; every box can still be changed per person. */
export const ROLE_PRESETS: { label: string; perms: string[] }[] = [
  { label: 'خدمة العملاء', perms: ['orders.edit', 'customers.edit', 'shipments.view', 'products.view'] },
  { label: 'مسؤول الشحن', perms: ['orders.view', 'customers.view', 'shipments.edit', 'shipping.edit'] },
  { label: 'مسؤول المخزن', perms: ['orders.view', 'products.edit'] },
  { label: 'محاسب', perms: ['orders.view', 'customers.view', 'shipments.view', 'products.view', 'expenses.edit', 'finance'] },
];

export type Access = { full_name: string | null; is_admin: boolean; permissions: string[] };

/** Same rule as has_perm(): admins have everything, "x.edit" implies "x.view". */
export function can(access: Access | null, perm: Perm): boolean {
  if (!access) return false;
  if (access.is_admin) return true;
  return access.permissions.includes(perm) || (perm.endsWith('.view') && access.permissions.includes(perm.replace('.view', '.edit')));
}
