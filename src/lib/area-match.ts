// Finds the Bosta district written inside a free-text address, without any external service.
import { arabicTokens } from '@/lib/arabic';

export type DistrictOption = { id: string; name: string; alt: string | null; zone: string | null; zoneAlt: string | null };
export function districtLabel(d: DistrictOption): string {
  const name = d.alt || d.name;
  const zone = d.zoneAlt || d.zone;
  return zone && zone !== name ? `${name} — ${zone}` : name;
}

export type AreaMatch = { id: string; score: number };

/** Position of `needle` as consecutive words inside `hay`, or -1. */
function phraseAt(hay: string[], needle: string[]): number {
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, k) => hay[i + k] === w)) return i;
  return -1;
}

const GENERIC = new Set(['شارع', 'ش', 'حي', 'منطقه', 'مدينه', 'قريه', 'مركز', 'عماره', 'برج', 'دور', 'شقه', 'امام', 'بجوار', 'خلف', 'عند']);

function nameScore(address: string[], name: string | null): number {
  const words = arabicTokens(name);
  if (!words.length) return 0;
  const at = phraseAt(address, words);
  if (at >= 0) {
    const letters = words.join('').length;
    if (letters < 3 && words.length === 1) return 0;
    // "شارع الهرم" style mentions name a street, not the area.
    const street = at > 0 && (address[at - 1] === 'شارع' || address[at - 1] === 'ش');
    return (100 + letters + words.length * 5) * (street ? 0.6 : 1);
  }
  const useful = words.filter((w) => !GENERIC.has(w) && w.length > 2);
  if (useful.length < 2) return 0;
  const hit = useful.filter((w) => address.includes(w)).length;
  return hit / useful.length >= 0.6 ? 40 * (hit / useful.length) : 0;
}

export function matchDistricts(address: string, districts: DistrictOption[], limit = 5): AreaMatch[] {
  const words = arabicTokens(address);
  if (!words.length) return [];
  return districts
    .map((d) => {
      const own = Math.max(nameScore(words, d.alt), nameScore(words, d.name));
      const zone = Math.max(nameScore(words, d.zoneAlt), nameScore(words, d.zone));
      // The district decides; the wider zone only breaks ties (or gives a weak hint on its own).
      return { id: d.id, score: own ? own + zone * 0.2 : zone * 0.3 };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** True when the best match is strong and clearly ahead, so there is nothing to ask the AI. */
export function isConfident(matches: AreaMatch[]): boolean {
  const [first, second] = matches;
  return Boolean(first && first.score >= 100 && (!second || first.score - second.score >= 8));
}
