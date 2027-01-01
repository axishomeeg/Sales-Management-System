'use client';
// While the system is open, asks every minute for the store orders that are ready to be added.
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

const EVERY_MS = 60_000;

export function AutoAdd() {
  const router = useRouter();
  const [added, setAdded] = useState(0);

  useEffect(() => {
    let running = false;
    let stopped = false;
    const run = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        const res = await fetch('/api/orders/auto-add', { method: 'POST' });
        const data = res.ok ? ((await res.json()) as { added?: number }) : null;
        if (!stopped && data?.added) {
          setAdded((n) => n + data.added!);
          router.refresh();
        }
      } catch {
        // No connection: the orders stay waiting and the next round takes them.
      }
      running = false;
    };
    void run();
    const timer = window.setInterval(run, EVERY_MS);
    document.addEventListener('visibilitychange', run);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [router]);

  if (!added) return null;
  return (
    <p className="alert-ok no-print mb-4 flex flex-wrap items-center gap-3" role="status">
      <span>اتضاف {added} طلب من المتجر.</span>
      <Link href="/orders?status=new">عرض الطلبات الجديدة</Link>
      <button type="button" className="btn btn-sm" onClick={() => setAdded(0)}>تمام</button>
    </p>
  );
}
