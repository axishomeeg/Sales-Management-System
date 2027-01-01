'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { navFor } from '@/components/layout/nav';
import { Icon } from '@/components/ui/Icon';
import { normalizeArabic } from '@/lib/arabic';
import { can, type Access } from '@/lib/permissions';

type Result = { href: string; label: string; hint: string };

/** "Search pages" box (Ctrl/⌘ K): jumps to any page, or looks up an order or a customer. */
export function CommandSearch({ access }: { access: Access }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);

  const open = () => {
    if (dialog.current?.open) return;
    setQ('');
    setAt(0);
    dialog.current?.showModal();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // e.code keeps the shortcut working while the keyboard is set to Arabic.
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pages: Result[] = navFor(access).flatMap((s) =>
    s.items.flatMap((i) => [
      { href: i.href, label: i.label, hint: s.title },
      // A child that opens the same page as its parent would only repeat it.
      ...(i.children ?? []).filter((c) => c.href !== i.href).map((c) => ({ href: c.href, label: c.label, hint: i.label })),
    ]),
  );
  const words = normalizeArabic(q);
  const results: Result[] = pages.filter((p) => normalizeArabic(`${p.label} ${p.hint}`).includes(words));
  const term = q.trim();
  if (term && can(access, 'orders.view')) results.push({ href: `/orders?month=&q=${encodeURIComponent(term)}`, label: `ابحث عن «${term}» في الطلبات`, hint: 'رقم الطلب أو المتجر / اسم / هاتف' });
  if (term && can(access, 'customers.view')) results.push({ href: `/customers?q=${encodeURIComponent(term)}`, label: `ابحث عن «${term}» في العملاء`, hint: 'اسم / هاتف / كود' });

  const go = (r: Result | undefined) => {
    if (!r) return;
    dialog.current?.close();
    router.push(r.href);
  };

  return (
    <>
      <button type="button" onClick={open} className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-line bg-surface px-3 text-sm text-muted hover:bg-soft sm:max-w-xs">
        <Icon name="search" className="h-4 w-4" />
        <span className="truncate">ابحث عن صفحة أو طلب…</span>
        <kbd dir="ltr" className="ms-auto hidden rounded-md border border-line px-1.5 text-[11px] sm:block">Ctrl K</kbd>
      </button>
      <dialog
        ref={dialog}
        aria-label="البحث"
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        className="mx-auto mt-[12vh] w-[min(34rem,92vw)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/40"
      >
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Icon name="search" className="h-4 w-4 text-muted" />
          <input
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                setAt((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % Math.max(1, results.length));
              }
              if (e.key === 'Enter') go(results[at]);
            }}
            placeholder="اكتب اسم الصفحة، رقم طلب، أو رقم هاتف"
            aria-label="كلمة البحث"
            className="h-12 w-full bg-transparent text-sm outline-none"
          />
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {results.map((r, i) => (
            <li key={r.href}>
              <button type="button" onClick={() => go(r)} onMouseMove={() => setAt(i)} className={`menu-item justify-between ${i === at ? 'bg-soft' : ''}`}>
                <span>{r.label}</span>
                <span className="text-xs text-muted">{r.hint}</span>
              </button>
            </li>
          ))}
          {!results.length && <li className="p-4 text-center text-sm text-muted">لا توجد نتائج</li>}
        </ul>
      </dialog>
    </>
  );
}
