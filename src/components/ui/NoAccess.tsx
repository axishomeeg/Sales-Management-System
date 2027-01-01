import Link from 'next/link';

export function NoAccess() {
  return (
    <div className="card mx-auto mt-16 max-w-md text-center">
      <h1 className="mb-2 text-lg font-bold">ليس لديك صلاحية لهذه الصفحة</h1>
      <p className="mb-4 text-sm text-stone-600">اطلب من مدير النظام إضافة الصلاحية لحسابك.</p>
      <Link href="/" className="btn hover:no-underline">العودة للوحة التحكم</Link>
    </div>
  );
}
