'use client';
// Error boundary for every page: shows a readable message instead of a blank crash screen.
import { useEffect } from 'react';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="mx-auto mt-16 max-w-md px-4">
      <div className="card text-center">
        <h1 className="mb-2 text-lg font-bold text-stone-800">حدث خطأ غير متوقع</h1>
        <p className="mb-1 text-sm text-stone-600">تعذّر تحميل الصفحة. جرّب مرة أخرى، ولو تكرر الخطأ ابعت الكود التالي للدعم الفني.</p>
        {error.digest && <p className="mb-3 font-mono text-xs text-stone-500" dir="ltr">{error.digest}</p>}
        <button type="button" onClick={() => reset()} className="btn btn-primary">إعادة المحاولة</button>
      </div>
    </div>
  );
}
