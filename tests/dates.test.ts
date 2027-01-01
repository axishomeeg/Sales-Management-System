import { describe, expect, it } from 'vitest';
import { cairoDate, fmtDate } from '@/lib/format';

describe('Cairo business dates', () => {
  it('uses the Cairo day just after midnight', () => {
    expect(cairoDate('2026-12-24T22:30:00Z')).toBe('2026-12-25');
    expect(fmtDate('2026-12-24T22:30:00Z')).toBe('25/12/2026');
  });
  it('leaves plain dates alone', () => expect(cairoDate('2027-01-01')).toBe('2027-01-01'));
});
