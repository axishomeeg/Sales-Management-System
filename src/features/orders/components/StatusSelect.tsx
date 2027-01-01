'use client';
import { useState, useTransition } from 'react';
import { FlexPrompt } from '@/features/orders/components/FlexPrompt';
import { isReturned, type FlexAnswer } from '@/lib/flex';
import type { FormState } from '@/lib/form';

export function StatusSelect({
  value,
  options,
  action,
  followUpDate,
  flex,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  action: (value: string, followUpDate?: string, flex?: FlexAnswer, note?: string) => Promise<FormState | void>;
  /** Set when a "returned" choice must first ask about the FlexShip fee. */
  flex?: { suggested: number };
  followUpDate?: string | null;
}) {
  const [pending, start] = useTransition();
  // "postponed" is saved only together with the day the customer asked for.
  const [askDate, setAskDate] = useState(false);
  const [date, setDate] = useState(followUpDate ?? '');
  // The returned status waiting for the FlexShip answer.
  const [askFlex, setAskFlex] = useState<string | null>(null);
  // A cancellation or refusal is saved with its reason (kept in the order's history).
  const [askReason, setAskReason] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const save = (status: string, day?: string, answer?: FlexAnswer, note?: string) =>
    start(async () => {
      const res = await action(status, day, answer, note);
      if (res && 'error' in res && res.error) window.alert(res.error);
      else {
        setAskDate(false);
        setAskFlex(null);
        setAskReason(null);
        setReason('');
      }
    });
  return (
    <div className="space-y-1">
      <select
        className="input !w-auto !px-2 !py-1 text-xs"
        value={askFlex ?? askReason ?? (askDate ? 'postponed' : value)}
        disabled={pending}
        aria-label="حالة الطلب"
        onChange={(e) => {
          const v = e.target.value;
          setAskFlex(null);
          setAskReason(null);
          if (v === 'cancelled' || v === 'customer_refused') {
            setAskDate(false);
            return setAskReason(v);
          }
          if (v === 'postponed') return setAskDate(true);
          setAskDate(false);
          if (flex && isReturned(v)) return setAskFlex(v);
          save(v);
        }}
      >
        {/* «مرتجع» is recorded by scanning the parcel when it arrives. */}
        {options.filter((o) => o.value !== 'returned' || value === 'returned').map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {askFlex && flex && <FlexPrompt suggested={flex.suggested} pending={pending} onAnswer={(a) => save(askFlex, undefined, a)} onCancel={() => setAskFlex(null)} />}
      {askReason && (
        <div className="flex items-center gap-1">
          <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} className="input !w-44 !px-2 !py-1 text-xs" placeholder="السبب (اختياري)" aria-label="سبب الإلغاء" />
          <button type="button" className="btn btn-primary btn-sm" disabled={pending} onClick={() => save(askReason, undefined, undefined, reason)}>
            حفظ
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setAskReason(null)} aria-label="إلغاء">
            ✕
          </button>
        </div>
      )}
      {askDate && (
        <div className="flex items-center gap-1">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input !w-36 !px-2 !py-1 text-xs" aria-label="يوم التأجيل" />
          <button type="button" className="btn btn-primary btn-sm" disabled={pending || !date} onClick={() => save('postponed', date)}>
            حفظ
          </button>
          <button type="button" className="btn btn-sm" onClick={() => setAskDate(false)} aria-label="إلغاء">
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
