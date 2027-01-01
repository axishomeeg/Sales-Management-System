export type FormState = { error?: string; ok?: boolean } | undefined;

/** Translates common Postgres/PostgREST errors into messages staff can act on. */
export function friendlyError(error: { code?: string; message?: string; details?: string } | null | undefined): string {
  if (!error) return 'حدث خطأ غير متوقع';
  switch (error.code) {
    case '23505':
      return 'القيمة مكررة بالفعل (مثلًا رقم الهاتف أو الكود مسجل من قبل)';
    case '23503':
      return 'لا يمكن تنفيذ العملية لوجود بيانات مرتبطة بهذا السجل';
    case '23514':
      return 'إحدى القيم غير مسموحة (تحقق من الأرقام والنسب)';
    case 'P0001':
      if (error.message === 'flex_paid_required') return 'سجّل الأول: العميل دفع رسوم فليكس شيب ولا لأ؟';
      return error.message ?? 'حدث خطأ غير متوقع';
    case '42501':
      return 'ليس لديك صلاحية لتنفيذ هذه العملية (تأكد من تسجيل الدخول)';
    default:
      return error.message ?? 'حدث خطأ غير متوقع';
  }
}
