import { normalizeArabic } from '@/lib/arabic';
import type { Governorate } from '@/lib/types';
import type { BostaCity } from './client';

// Bosta city names (English, or an Arabic variant) → our governorate name.
const ALIASES: Record<string, string> = {
  cairo: 'القاهرة', giza: 'الجيزة', alexandria: 'الإسكندرية', alex: 'الإسكندرية', qalyubia: 'القليوبية', qaliubia: 'القليوبية',
  kalioubia: 'القليوبية', 'el kalioubia': 'القليوبية', sharqia: 'الشرقية', sharkia: 'الشرقية', dakahlia: 'الدقهلية',
  gharbia: 'الغربية', monufia: 'المنوفية', menoufia: 'المنوفية', monofia: 'المنوفية', beheira: 'البحيرة', behira: 'البحيرة',
  'kafr el sheikh': 'كفر الشيخ', 'kafr alsheikh': 'كفر الشيخ', damietta: 'دمياط', 'port said': 'بورسعيد', ismailia: 'الإسماعيلية',
  suez: 'السويس', fayoum: 'الفيوم', faiyum: 'الفيوم', 'beni suef': 'بني سويف', 'bani suif': 'بني سويف', minya: 'المنيا', menya: 'المنيا',
  assiut: 'أسيوط', assuit: 'أسيوط', asyut: 'أسيوط', sohag: 'سوهاج', qena: 'قنا', luxor: 'الأقصر', aswan: 'أسوان',
  'red sea': 'البحر الأحمر', 'new valley': 'الوادي الجديد', matrouh: 'مطروح', matruh: 'مطروح', 'مرسي مطروح': 'مطروح',
  'north sinai': 'شمال سيناء', 'south sinai': 'جنوب سيناء', 'north coast': 'الساحل الشمالي',
};

export function governorateFor(city: BostaCity, governorates: Governorate[]): number | null {
  const byName = new Map(governorates.map((g) => [normalizeArabic(g.name), g.id]));
  const aliases = new Map(Object.entries(ALIASES).map(([k, v]) => [normalizeArabic(k), normalizeArabic(v)]));
  for (const candidate of [city.nameAr, city.name]) {
    const n = normalizeArabic(candidate);
    if (!n) continue;
    const hit = byName.get(n) ?? byName.get(aliases.get(n) ?? '');
    if (hit) return hit;
  }
  return null;
}
