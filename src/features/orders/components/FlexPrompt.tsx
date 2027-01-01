'use client';
// "Did the customer pay the FlexShip fee?" Asked whenever a parcel comes back.
import { useState, useTransition } from 'react';
import type { FlexAnswer } from '@/lib/flex';
import type { FormState } from '@/lib/form';

export function FlexPrompt({
  suggested,
  pending,
  onAnswer,
  onCancel,
}: {
  suggested: number;
  pending: boolean;
  onAnswer: (answer: FlexAnswer) => void;
  onCancel: () => void;
}) {
  const [amount, setAmount] = useState(suggested > 0 ? String(suggested) : '');
  const value = Number(amount);
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs" role="group" aria-label="رسوم فليكس شيب">
      <p className="font-bold">العميل دفع رسوم فليكس شيب؟</p>
      <label className="flex items-center gap-2">
        المبلغ اللي دخل لك
        <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="input !w-24 !px-2 !py-1 text-xs" />
      </label>
      <div className="flex flex-wrap gap-1">
        <button type="button" className="btn btn-primary btn-sm" disabled={pending || !(value > 0)} onClick={() => onAnswer({ paid: true, amount: value })}>
          أيوه دفع
        </button>
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => onAnswer({ paid: false, amount: 0 })}>
          لأ مدفعش
        </button>
        <button type="button" className="btn btn-sm" disabled={pending} onClick={onCancel} aria-label="إلغاء">
          ✕
        </button>
      </div>
    </div>
  );
}

/** A button that records the parcel as back, after asking about the fee when it is needed. */
export function ReturnButton({
  label,
  className,
  ask,
  suggested,
  confirmText,
  action,
}: {
  label: string;
  className: string;
  ask: boolean;
  suggested: number;
  confirmText: string;
  action: (answer?: FlexAnswer) => Promise<FormState | void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const run = (answer?: FlexAnswer) =>
    start(async () => {
      const res = await action(answer);
      if (res && 'error' in res && res.error) window.alert(res.error);
      else setOpen(false);
    });
  if (open) return <FlexPrompt suggested={suggested} pending={pending} onAnswer={run} onCancel={() => setOpen(false)} />;
  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={() => {
        if (ask) return setOpen(true);
        if (window.confirm(confirmText)) run();
      }}
    >
      {pending ? '…' : label}
    </button>
  );
}
