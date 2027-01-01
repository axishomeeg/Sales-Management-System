/** Tiny FormData readers used by server actions. */
export const str = (fd: FormData, key: string): string | null => {
  const v = fd.get(key);
  if (v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
export const numOrNull = (fd: FormData, key: string): number | null => {
  const s = str(fd, key);
  if (s === null) return null;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
export const numOr0 = (fd: FormData, key: string): number => numOrNull(fd, key) ?? 0;
export const bool = (fd: FormData, key: string): boolean => fd.get(key) === 'on' || fd.get(key) === 'true';
