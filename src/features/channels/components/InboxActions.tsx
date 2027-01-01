'use client';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { importMatching, setInboundIgnored, type ImportResult } from '@/features/channels/actions';

/** Adds every order that needs no correction, then says what happened. */
export function ImportAll({ count }: { count: number }) {
  const router = useRouter();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [pending, start] = useTransition();
  const run = () => {
    if (!window.confirm(`هيتضاف ${count} طلب جاهز كـ «جديد». تكمل؟`)) return;
    start(async () => {
      try {
        setResult(await importMatching());
      } catch {
        setResult({ error: 'الاتصال انقطع. حدّث الصفحة وراجع الطلبات' });
      }
      router.refresh();
    });
  };
  return (
    <div className="space-y-3">
      {count > 0 && (
        <button type="button" className="btn btn-primary" disabled={pending} onClick={run}>
          {pending ? 'جارٍ الإضافة…' : `إضافة الجاهز كله (${count})`}
        </button>
      )}
      {result &&
        ('error' in result ? (
          <p className="alert-error" role="alert">{result.error}</p>
        ) : (
          <div className={result.notes.length ? 'alert-warn' : 'alert-ok'} role="status">
            <b>اتضاف {result.added}{result.skipped ? `، و${result.skipped} محتاج مراجعة` : ''}</b>
            {result.notes.length > 0 && <ul className="mt-1 space-y-1">{result.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
          </div>
        ))}
    </div>
  );
}

export function IgnoreButton({ id, ignored }: { id: string; ignored: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn btn-sm" disabled={pending}
      onClick={() => {
        if (ignored && !window.confirm('تتشال من صندوق الطلبات؟ تقدر ترجعها من «المتجاهلة».')) return;
        start(async () => {
          const res = await setInboundIgnored(id, ignored);
          if (res && 'error' in res && res.error) window.alert(res.error);
          router.refresh();
        });
      }}>
      {ignored ? 'تجاهل' : 'رجّعها'}
    </button>
  );
}
