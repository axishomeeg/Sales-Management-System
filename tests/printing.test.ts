import { BinaryBitmap, Code128Reader, GlobalHistogramBinarizer, RGBLuminanceSource } from '@zxing/library';
import { describe, expect, it } from 'vitest';
import { orderNumberIn, trackingCandidates } from '@/features/scan/match';
import { code128 } from '@/lib/code128';
import { xlsx } from '@/lib/xlsx';

/** Reads the drawn bars back with the same library the camera scanner uses. */
function decode(text: string): string {
  const widths = code128(text);
  const scale = 3;
  const quiet = 10;
  const width = (widths.reduce((a, b) => a + b, 0) + quiet * 2) * scale;
  const height = 20;
  const row = new Uint8ClampedArray(width).fill(255);
  let x = quiet * scale;
  widths.forEach((w, i) => {
    if (i % 2 === 0) row.fill(0, x, x + w * scale);
    x += w * scale;
  });
  const pixels = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) pixels.set(row, y * width);
  return new Code128Reader().decode(new BinaryBitmap(new GlobalHistogramBinarizer(new RGBLuminanceSource(pixels, width, height)))).getText();
}

describe('printed labels', () => {
  it('draws a barcode a scanner reads back', () => {
    for (const text of ['AX26-12-035', 'AX27-01-1000', '1234567890']) expect(decode(text)).toBe(text);
  });

  it('finds our order number in what a reader types, whatever the keyboard language', () => {
    expect(orderNumberIn('AX26-12-035')).toBe('AX26-12-035');
    expect(orderNumberIn('ِْ26-12-035')).toBe('AX26-12-035');
    expect(orderNumberIn('ax٢٦-١٢-٠٣٥')).toBe('AX26-12-035');
    expect(orderNumberIn('1234567890')).toBeNull();
    expect(orderNumberIn('2026-12-29')).toBeNull();
    expect(trackingCandidates('AX26-12-035')).toEqual([]);
  });

  it('writes an Excel file', () => {
    const file = Buffer.from(xlsx([['الاسم', 'الهاتف', 'المبلغ'], ['منى <&>', '01012345678', 250.5]], 'الطلبات'));
    expect(file.subarray(0, 4).toString('hex')).toBe('504b0304');
    const text = file.toString('utf8');
    expect(text).toContain('منى &lt;&amp;&gt;');
    expect(text).toContain('>01012345678</t>');
    expect(text).toContain('<v>250.5</v>');
  });
});
