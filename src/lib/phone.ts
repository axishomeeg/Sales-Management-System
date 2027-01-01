const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Keeps digits only, converting Arabic-Indic / Persian digits to ASCII. */
export function digitsOnly(input: string | null | undefined): string {
  return (input ?? '')
    .split('')
    .map((ch) => {
      const a = AR_DIGITS.indexOf(ch);
      if (a >= 0) return String(a);
      const f = FA_DIGITS.indexOf(ch);
      if (f >= 0) return String(f);
      return ch;
    })
    .join('')
    .replace(/\D/g, '');
}

/**
 * Normalizes an Egyptian mobile number to the local 11-digit form (01XXXXXXXXX).
 * Accepts +20…, 0020…, 20…, spaces/dashes, Arabic digits and numbers missing the leading zero.
 * Returns '' when the input is empty and the cleaned digits when it cannot be recognised.
 */
export function normalizePhone(input: string | null | undefined): string {
  let d = digitsOnly(input);
  if (!d) return '';
  if (d.startsWith('0020')) d = '0' + d.slice(4);
  else if (d.startsWith('20') && d.length === 12) d = '0' + d.slice(2);
  else if (d.length === 10 && d.startsWith('1')) d = '0' + d;
  return d;
}

export function isValidEgyptianMobile(phone: string): boolean {
  return /^01[0125]\d{8}$/.test(phone);
}
