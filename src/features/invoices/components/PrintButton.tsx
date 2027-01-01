'use client';
import { Icon } from '@/components/ui/Icon';

export function PrintButton({ label = 'طباعة / حفظ PDF' }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className="btn btn-primary">
      <Icon name="print" className="h-4 w-4" />
      {label}
    </button>
  );
}
