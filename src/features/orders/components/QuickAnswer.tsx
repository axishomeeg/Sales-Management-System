'use client';
import { useState, useTransition } from 'react';
import { answerCall, type QuickAnswer as Answer } from '@/features/orders/actions';
import { today } from '@/lib/format';

/** The result of a customer-service call in one tap. */
export function QuickAnswer({ orderId, orderNumber, from }: { orderId: string; orderNumber: string; from: 'new' | 'postponed' }) {
  const [pending, start] = useTransition();
  const [askDate, setAskDate] = useState(false);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = (answer: Answer, day?: string) => {
    setError(null);
    start(async () => {
      const res = await answerCall(orderId, answer, from, day);
      if (res?.error) setError(res.error);
      else setAskDate(false);
    });
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => send('confirm')} className="btn btn-sm !border-emerald-700 !bg-emerald-700 !text-white hover:!bg-emerald-800">
          ✓ تم التأكيد
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => window.confirm(`تسجيل أن العميل رفض الطلب ${orderNumber}؟`) && send('refuse')}
          className="btn btn-sm btn-danger"
        >
          ✕ رفض الطلب
        </button>
        <button type="button" disabled={pending} onClick={() => setAskDate((v) => !v)} className="btn btn-sm" aria-expanded={askDate}>
          {from === 'postponed' ? 'تأجيل ليوم تاني' : 'طلب تأجيل'}
        </button>
        <button type="button" disabled={pending} onClick={() => send('no_answer')} className="btn btn-sm">
          لم يرد (+1 مكالمة)
        </button>
      </div>
      {askDate && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-stone-600">يوم التأجيل:</span>
          <input type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} className="input !w-40 !py-1 text-xs" aria-label="يوم التأجيل" />
          <button type="button" disabled={pending || !date} onClick={() => send('postpone', date)} className="btn btn-sm btn-primary">
            حفظ التأجيل
          </button>
        </div>
      )}
      {error && (
        <p className="alert-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
