'use client';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { navFor, type NavItem } from '@/components/layout/nav';
import { Icon } from '@/components/ui/Icon';
import type { Access } from '@/lib/permissions';

function toggleCollapsed() {
  const on = document.documentElement.classList.toggle('nav-collapsed');
  try {
    localStorage.setItem('axis-nav', on ? 'collapsed' : 'open');
  } catch {}
}

export function Sidebar({ access, open, onClose }: { access: Access; open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  // What the person opened or closed by hand; otherwise a group is open while one of its pages is shown.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  const sections = navFor(access);
  const matches = (href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`));
  // The most specific link wins: "/orders/inbox" must not also light up "/orders".
  const current = sections
    .flatMap((s) => s.items.flatMap((i) => [i, ...(i.children ?? [])]))
    .filter((l) => matches(l.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  const item = (n: NavItem) => {
    const children = n.children ?? [];
    const inside = children.some((c) => c.href === current);
    const active = current === n.href && !children.length;
    const expanded = toggled[n.href] ?? inside;
    return (
      <li key={n.href}>
        <div className="flex items-center gap-1">
          <Link href={n.href} className={`nav-item ${active ? 'nav-item-on' : inside ? 'nav-item-open' : ''}`} title={n.label} aria-current={active ? 'page' : undefined} onClick={onClose}>
            <Icon name={n.icon} />
            <span className="nav-label flex-1 truncate text-start">{n.label}</span>
          </Link>
          {children.length > 0 && (
            <button type="button" onClick={() => setToggled((t) => ({ ...t, [n.href]: !expanded }))} aria-expanded={expanded} aria-label={`صفحات ${n.label}`} className="nav-chevron rounded-lg p-2 text-muted hover:bg-line/60">
              <Icon name="chevron" className={`h-4 w-4 transition ${expanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
        {expanded && children.length > 0 && (
          <ul className="nav-children ms-5 mt-1 space-y-0.5 border-s border-line ps-3">
            {children.map((c) => (
              <li key={c.href}>
                <Link href={c.href} className={`nav-child ${c.href === current ? 'nav-child-on' : ''}`} aria-current={c.href === current ? 'page' : undefined} onClick={onClose}>
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <>
      {open && <button type="button" aria-label="إغلاق القائمة" className="no-print fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onClose} />}
      <aside
        className={`sidebar no-print fixed inset-y-0 start-0 z-40 flex w-72 shrink-0 flex-col bg-page transition-transform lg:sticky lg:top-0 lg:z-10 lg:h-screen lg:w-64 lg:translate-x-0 lg:visible ${open ? 'translate-x-0 shadow-2xl' : 'invisible translate-x-full'}`}
      >
        <div className="sidebar-head flex items-center justify-between gap-2 px-4 pb-2 pt-4">
          <Link href="/" className="sidebar-logo" onClick={onClose}>
            <Image src="/logo.svg" alt="Axis Home" width={80} height={66} priority unoptimized className="logo h-16 w-auto" />
          </Link>
          <button type="button" onClick={toggleCollapsed} className="icon-btn hidden lg:inline-flex" aria-label="طي أو فتح القائمة" title="طي أو فتح القائمة">
            <Icon name="panel" />
          </button>
          <button type="button" onClick={onClose} className="icon-btn lg:hidden" aria-label="إغلاق القائمة">
            <Icon name="close" />
          </button>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-6" aria-label="القائمة الرئيسية">
          {sections.map((s) => (
            <div key={s.title} className="mt-4">
              <p className="nav-title mb-1.5 px-3 text-[11px] font-bold text-muted/80">{s.title}</p>
              <ul className="space-y-1">{s.items.map(item)}</ul>
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
}
