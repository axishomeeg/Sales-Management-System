const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function money(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return `${nf.format(Number.isFinite(v) ? v : 0)} ج.م`;
}
export function money0(n: number | string | null | undefined): string {
  const v = Number(n ?? 0);
  return `${nf0.format(Number.isFinite(v) ? v : 0)} ج.م`;
}
export function num(n: number | string | null | undefined): string {
  return nf0.format(Number(n ?? 0));
}
export function pct(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '—';
  return `${Number(n).toFixed(0)}%`;
}
/** yyyy-mm-dd (or ISO timestamp) → dd/mm/yyyy */
export function fmtDate(d: string | null | undefined): string {
  if (!d) return '—';
  const s = cairoDate(d);
  const [y, m, day] = s.split('-');
  return y && m && day ? `${day}/${m}/${y}` : d;
}
// Business dates follow Cairo time, not the server's UTC clock (after midnight UTC is still "yesterday").
const cairo = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
/** ISO timestamp → yyyy-mm-dd in Cairo; plain dates pass through. */
export const cairoDate = (d: string | Date) => (typeof d === 'string' && d.length === 10 ? d : cairo.format(new Date(d)));
export const today = () => cairo.format(new Date());
const clock = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: 'numeric', minute: '2-digit' });
/** The time of day in Cairo. */
export const fmtTime = (d: string | Date) => clock.format(new Date(d));
export const currentMonth = () => today().slice(0, 7);
/** 'yyyy-mm' → [first day, first day of next month] for range filters. */
export function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const start = `${y}-${String(m).padStart(2, '0')}-01`;
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return [start, next];
}
export const MONTH_NAMES = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const monthName = (d: string) => MONTH_NAMES[Number(d.slice(5, 7)) - 1] ?? d;
export const toNumber = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : fallback;
};
/** Removes characters that would break a PostgREST filter expression. */
export const safeLike = (q: string) => q.replace(/[,()*%\\]/g, ' ').trim();
