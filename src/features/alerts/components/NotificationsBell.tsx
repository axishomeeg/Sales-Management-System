'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { today } from '@/lib/format';

// Browser pop-up (only if the person enabled it): once a day, and again when new alerts appear.
function notify(count: number) {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const last = JSON.parse(localStorage.getItem('axis-alerts') ?? '{}') as { day?: string; count?: number };
    localStorage.setItem('axis-alerts', JSON.stringify({ day: today(), count }));
    if (count > 0 && (last.day !== today() || count > (last.count ?? 0))) {
      const n = new Notification('Axis Home', { body: `عندك ${count} تنبيه محتاج متابعة`, icon: '/logo.svg', tag: 'axis-alerts' });
      n.onclick = () => {
        window.focus();
        // Outside a component: a full load is fine here.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/alerts');
      };
    }
  } catch {
    // Some mobile browsers do not allow pop-ups from a page; the counter on the bell still shows.
  }
}

/** Header bell with the number of due alerts, refreshed on every page change and every 5 minutes. */
export function NotificationsBell({ initial }: { initial: number }) {
  const pathname = usePathname();
  const [count, setCount] = useState(initial);
  useEffect(() => setCount(initial), [initial]);
  const refresh = useCallback(() => {
    fetch('/api/alerts', { cache: 'no-store' })
      .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null))
      .then((d: { count: number } | null) => {
        if (!d) return;
        setCount(d.count);
        notify(d.count);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh, pathname]);
  return (
    <Link href="/alerts" className="icon-btn" aria-label={`التنبيهات: ${count}`} title="التنبيهات">
      <Icon name="bell" />
      {count > 0 && (
        <span className="absolute -end-1.5 -top-1.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">{count > 99 ? '99+' : count}</span>
      )}
    </Link>
  );
}
