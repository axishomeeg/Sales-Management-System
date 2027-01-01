'use client';
import { useTransition } from 'react';
import type { FormState } from '@/lib/form';

/** Cancels a recorded movement. It stays in the history with the reason typed here. */
export function VoidButton({ action, label = 'إلغاء' }: { action: (reason: string) => Promise<FormState | void>; label?: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="btn btn-sm"
      onClick={() => {
        const reason = window.prompt('سبب الإلغاء؟')?.trim();
        if (!reason) return;
        start(async () => {
          const res = await action(reason);
          if (res && 'error' in res && res.error) window.alert(res.error);
        });
      }}
    >
      {pending ? '…' : label}
    </button>
  );
}
