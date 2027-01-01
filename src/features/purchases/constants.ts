export const PURCHASE_PAY_METHODS = ['نقدي', 'تحويل بنكي', 'إنستاباي', 'فودافون كاش', 'بطاقة بنكية', 'شيك', 'آجل'] as const;

export const COST_METHODS = [
  { value: 'weighted_average', label: 'المتوسط المرجّح', hint: 'تكلفة المنتج = متوسط اللي في المخزن واللي لسه داخل.' },
  { value: 'last_price', label: 'آخر سعر شراء', hint: 'تكلفة المنتج = سعر الفاتورة الأخيرة (بعد الخصم والتكاليف).' },
  { value: 'manual', label: 'يدوي', hint: 'الفاتورة بتزود المخزن بس، وتكلفة المنتج بتغيرها بنفسك.' },
] as const;

export const MAX_ATTACHMENT_BYTES = 1_400_000;

/** Paid / part paid / not paid, from the amount still owed on a received invoice. */
export function payState(net: number, paid: number): { label: string; color: string } {
  const remaining = Math.round((net - paid) * 100) / 100;
  if (remaining < 0) return { label: 'ليك رصيد', color: '#D6E4F7' };
  if (remaining === 0) return { label: 'مدفوعة', color: '#D3EBD5' };
  if (paid > 0) return { label: 'مدفوع جزء', color: '#FBF0B5' };
  return { label: 'آجلة', color: '#F5CFCF' };
}
