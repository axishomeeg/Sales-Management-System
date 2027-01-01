import Link from 'next/link';
import type { ReactNode } from 'react';
import { Icon, type IconName } from '@/components/ui/Icon';

export function KpiCard({ icon, label, value, footer, href, negative }: { icon: IconName; label: string; value: ReactNode; footer?: ReactNode; href?: string; negative?: boolean }) {
  const body = (
    <>
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-soft text-ink">
        <Icon name={icon} />
      </span>
      <p className={`mt-4 text-2xl font-bold tabular-nums ${negative ? 'text-bad' : 'text-ink'}`}>{value}</p>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-sm text-muted">{label}</span>
        {footer}
      </div>
    </>
  );
  return href ? (
    <Link href={href} className="card block transition hover:border-muted/50 hover:no-underline">{body}</Link>
  ) : (
    <div className="card">{body}</div>
  );
}
