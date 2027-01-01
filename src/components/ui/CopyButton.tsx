'use client';
import { useState } from 'react';

export function CopyButton({ value, label = 'نسخ' }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn btn-sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          window.setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt('انسخ العنوان:', value);
        }
      }}>
      {done ? 'اتنسخ ✓' : label}
    </button>
  );
}
