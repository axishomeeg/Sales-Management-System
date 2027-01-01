import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md px-4">
      <div className="card text-center">
        <h1 className="mb-2 text-lg font-bold text-stone-800">الصفحة غير موجودة</h1>
        <p className="mb-4 text-sm text-stone-600">الرابط غير صحيح أو تم حذف السجل.</p>
        <Link href="/" className="btn btn-primary hover:no-underline">العودة للوحة التحكم</Link>
      </div>
    </div>
  );
}
