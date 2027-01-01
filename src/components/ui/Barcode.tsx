import { code128 } from '@/lib/code128';

/** Black bars on white whatever the theme, with the quiet zone scanners need. */
export function Barcode({ value, className = 'h-12' }: { value: string; className?: string }) {
  const widths = code128(value);
  const quiet = 10;
  const total = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  const bars: { x: number; w: number }[] = [];
  widths.reduce((x, w, i) => {
    if (i % 2 === 0) bars.push({ x, w });
    return x + w;
  }, quiet);
  return (
    <svg viewBox={`0 0 ${total} 40`} preserveAspectRatio="none" role="img" aria-label={`باركود ${value}`} className={className} style={{ width: `${total * 1.4}px`, maxWidth: '100%' }}>
      <rect width={total} height="40" fill="#fff" />
      {bars.map((b) => <rect key={b.x} x={b.x} y="0" width={b.w} height="40" fill="#000" />)}
    </svg>
  );
}
