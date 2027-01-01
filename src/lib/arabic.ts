/** Spelling differences people type every day (أ/ا, ة/ه, ى/ي, diacritics, Arabic digits) must not block a match. */
export function normalizeArabic(input: string | null | undefined): string {
  return (input ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىی]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/(\d+)/g, ' $1 ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const ORDINALS: Record<string, string> = {
  اول: '1', اولي: '1', تاني: '2', تانيه: '2', ثاني: '2', ثانيه: '2', تالت: '3', تالته: '3', ثالث: '3', ثالثه: '3',
  رابع: '4', رابعه: '4', خامس: '5', خامسه: '5', سادس: '6', سادسه: '6', سابع: '7', سابعه: '7', تامن: '8', ثامن: '8',
  تاسع: '9', عاشر: '10',
};

/** Words ready for comparison: normalized, without the article "ال", ordinals as digits. */
export function arabicTokens(input: string | null | undefined): string[] {
  return normalizeArabic(input)
    .split(' ')
    .filter((w) => w && w !== 'ال') // "ال5" is split into "ال" + "5"
    .map((w) => {
      const bare = w.length > 3 && w.startsWith('ال') ? w.slice(2) : w.length > 4 && /^(بال|وال|لل)/.test(w) ? w.replace(/^(بال|وال|لل)/, '') : w;
      return ORDINALS[bare] ?? bare;
    });
}
