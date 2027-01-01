import { Icon } from '@/components/ui/Icon';

/**
 * Change from the previous month. A percentage only makes sense from a positive base to a non-negative value;
 * otherwise (a loss, or starting from zero) the difference itself is shown.
 */
export function Delta({ cur, prev, format, upIsGood = true }: { cur: number; prev: number; format: (n: number) => string; upIsGood?: boolean }) {
  if (!cur && !prev) return null;
  const diff = cur - prev;
  const text = prev > 0 && cur >= 0 ? `${Math.abs((diff / prev) * 100).toFixed(1)}%` : format(Math.abs(diff));
  if (!diff) return <span className="text-xs font-bold text-muted">بدون تغيير</span>;
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold ${diff > 0 === upIsGood ? 'text-good' : 'text-bad'}`}>
      <span className="sr-only">{diff > 0 ? 'زيادة' : 'نقص'}</span>
      {text}
      <Icon name={diff > 0 ? 'up' : 'down'} className="h-3.5 w-3.5" />
    </span>
  );
}
