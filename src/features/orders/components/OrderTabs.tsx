import Link from 'next/link';

export function OrderTabs({ current }: { current: 'all' | 'confirm' }) {
  const tab = (href: string, label: string, active: boolean) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`rounded-lg px-4 py-2 text-sm font-semibold hover:no-underline ${active ? 'bg-brand text-white' : 'text-stone-600 hover:bg-brand-light'}`}
    >
      {label}
    </Link>
  );
  return (
    <nav className="mb-4 inline-flex gap-1 rounded-xl border border-stone-200 bg-white p-1">
      {tab('/orders', 'كل الطلبات', current === 'all')}
      {tab('/orders/confirm', 'تأكيد الطلبات الجديدة', current === 'confirm')}
    </nav>
  );
}
