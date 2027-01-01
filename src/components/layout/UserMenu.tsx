'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { signOut } from '@/features/auth/actions';

export function UserMenu({ name, email }: { name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" className="flex items-center gap-2 rounded-xl p-0.5 hover:bg-soft">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-base font-bold text-white">{name.trim().charAt(0).toUpperCase()}</span>
        <span className="hidden max-w-[10rem] truncate text-sm font-semibold text-ink md:block">{name}</span>
        <Icon name="chevron" className="hidden h-4 w-4 text-muted md:block" />
      </button>
      {open && (
        <div className="absolute end-0 top-full z-30 mt-2 w-60 rounded-xl border border-line bg-surface p-1.5 shadow-xl">
          <div className="border-b border-line px-3 py-2">
            <p className="truncate text-sm font-bold text-ink">{name}</p>
            <p className="truncate text-xs text-muted" dir="ltr">{email}</p>
          </div>
          <Link href="/profile" className="menu-item mt-1">
            <Icon name="user" className="h-4 w-4" />
            حسابي
          </Link>
          <form action={signOut}>
            <button className="menu-item">
              <Icon name="logout" className="h-4 w-4" />
              تسجيل الخروج
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
