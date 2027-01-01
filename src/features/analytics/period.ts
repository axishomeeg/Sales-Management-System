import { currentMonth, monthRange, today } from '@/lib/format';

const day = (iso: string, shift: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + shift * 864e5).toISOString().slice(0, 10);

/** Ready-made periods above every report. */
export function periodPresets() {
  const now = today();
  const thisStart = `${currentMonth()}-01`;
  const lastEnd = day(thisStart, -1);
  return [
    { label: 'الشهر ده', from: thisStart, to: now },
    { label: 'الشهر اللي فات', from: monthRange(lastEnd.slice(0, 7))[0], to: lastEnd },
    { label: 'آخر 90 يوم', from: day(now, -89), to: now },
    { label: 'السنة دي', from: `${now.slice(0, 4)}-01-01`, to: now },
  ];
}
