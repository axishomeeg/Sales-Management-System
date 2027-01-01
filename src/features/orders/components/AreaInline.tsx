'use client';
import { useState, useTransition } from 'react';
import { AreaPicker } from '@/components/ui/AreaPicker';
import { setCustomerDistrict } from '@/features/orders/area-actions';

/** "Choose the district" without opening the order: used in the orders table and on the confirmation cards. */
export function AreaInline({ customerId, governorateId, address }: { customerId: string; governorateId: number | null; address: string | null }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!governorateId) return <span className="text-xs text-amber-800">حدد المحافظة من صفحة الطلب</span>;
  if (!open)
    return (
      <button type="button" className="btn btn-sm !border-amber-300 !bg-amber-50 !text-amber-900" onClick={() => setOpen(true)}>
        حدد المنطقة
      </button>
    );
  return (
    <div className="w-64 space-y-1.5">
      <AreaPicker governorateId={String(governorateId)} address={address ?? ''} value={value} onChange={(id) => setValue(id)} />
      <div className="flex gap-1.5">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!value || pending}
          onClick={() =>
            start(async () => {
              const res = await setCustomerDistrict(customerId, value, governorateId);
              setError(res?.error ?? null);
              if (!res?.error) setOpen(false);
            })
          }
        >
          {pending ? '…' : 'حفظ المنطقة'}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>
          إلغاء
        </button>
      </div>
      {error && <p className="alert-error">{error}</p>}
    </div>
  );
}
