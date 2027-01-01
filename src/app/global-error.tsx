'use client';
// Last-resort boundary (errors thrown in the root layout). Must render its own <html>/<body>.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: 'system-ui, sans-serif', textAlign: 'center', paddingTop: 96 }}>
        <h1>حدث خطأ غير متوقع</h1>
        <button type="button" onClick={() => reset()} style={{ padding: '8px 16px', marginTop: 16 }}>
          إعادة المحاولة
        </button>
      </body>
    </html>
  );
}
