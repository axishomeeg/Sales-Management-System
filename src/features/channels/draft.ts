// Turns a store order into our order: which products, which governorate, and what still needs a person.
import { normalizeArabic } from '@/lib/arabic';
import { governorateFor } from '@/lib/bosta/governorates';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';
import { computeShipping, computeTotals, findRate, round2, type RateLike } from '@/lib/pricing';
import type { Governorate } from '@/lib/types';
import type { InboundItem } from './types';

export type CatalogProduct = { id: string; sku: string | null; product_name: string; variant_name: string | null };

/** By code first; then by "product + variant" name. A guess is never made: no match stays empty. */
export function matchProduct(item: Pick<InboundItem, 'sku' | 'name' | 'variant'>, products: CatalogProduct[]): string | null {
  const only = (list: CatalogProduct[]) => (list.length === 1 ? list[0]!.id : null);
  const sku = item.sku.trim().toLowerCase();
  if (sku) {
    const hit = only(products.filter((p) => (p.sku ?? '').trim().toLowerCase() === sku));
    if (hit) return hit;
  }
  const wanted = normalizeArabic(`${item.name} ${item.variant}`);
  if (!wanted) return null;
  return only(products.filter((p) => normalizeArabic(`${p.product_name} ${p.variant_name ?? ''}`) === wanted));
}

/** Store spellings that differ from the ones used by the shipping companies. */
const STORE_NAMES: Record<string, string> = {
  'al sharqia': 'sharqia', 'al sharkia': 'sharqia', 'ash sharqia': 'sharqia', 'al beheira': 'beheira', 'el beheira': 'beheira',
  'al minya': 'minya', 'el minya': 'minya', 'al fayyum': 'fayoum', 'al faiyum': 'fayoum', 'al monufia': 'monufia',
  'al qalyubia': 'qalyubia', 'al qalyubiyah': 'qalyubia', 'al daqahliyah': 'dakahlia', 'al gharbia': 'gharbia',
  '6th of october': 'giza', 'helwan': 'cairo', 'kafr el shaykh': 'kafr el sheikh',
};

export function matchGovernorate(text: string, governorates: Governorate[]): number | null {
  const plain = text.toLowerCase().replace(/[-_’'.]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return null;
  const name = STORE_NAMES[plain] ?? plain.replace(/^محافظه |^محافظة | governorate$/g, '');
  return governorateFor({ id: '', name, nameAr: name }, governorates);
}

export type InboundRow = {
  full_name: string | null;
  phone: string | null;
  governorate: string | null;
  city: string | null;
  items: InboundItem[];
};

export function draftFrom(row: InboundRow, products: CatalogProduct[], governorates: Governorate[]) {
  const phone = normalizePhone(row.phone);
  const lines = (row.items ?? []).map((i) => ({ ...i, product_id: matchProduct(i, products) }));
  // Some stores put the governorate in the city box.
  const governorate_id = matchGovernorate(row.governorate ?? '', governorates) ?? matchGovernorate(row.city ?? '', governorates);
  const problems: string[] = [];
  if (!isValidEgyptianMobile(phone)) problems.push('رقم الموبايل مش مظبوط');
  if (!governorate_id) problems.push('المحافظة مش معروفة');
  const unknown = lines.filter((l) => !l.product_id).length;
  if (unknown || !lines.length) problems.push(unknown ? `${unknown} منتج مش متطابق مع منتجاتك` : 'مفيش منتجات');
  return { phone, lines, governorate_id, problems };
}

export type PricedRow = { total: number | string | null; shipping: number | string | null; discount: number | string | null; paid: boolean };

/** How the customer pays, as the store showed it. Free only when the store said the shipping is 0. */
export const shippingOfferFor = (row: Pick<PricedRow, 'paid' | 'shipping'>) =>
  row.paid ? ('prepaid' as const) : row.shipping != null && Number(row.shipping) === 0 ? ('free' as const) : ('cod' as const);

/**
 * Why a complete store order should still not be added without a person looking at it.
 * The main risk is money: the courier collects the system's total, so it must be the total the customer saw.
 */
export function holdReason(
  row: PricedRow,
  draft: { governorate_id: number | null; lines: { quantity: number; price: number }[] },
  opts: { carrierId: string | null; rates: RateLike[]; today: string; duplicateOf?: string | null },
): string | null {
  if (opts.duplicateOf) return `ممكن يكون مكرر: نفس الرقم ليه طلب مفتوح (${opts.duplicateOf})`;
  if (!opts.carrierId) return 'شركة الشحن الافتراضية مش محددة في إعدادات الربط';
  if (row.total == null) return null;
  const offer = shippingOfferFor(row);
  const rate = findRate(opts.rates, opts.carrierId, draft.governorate_id, opts.today);
  const ship = computeShipping({ orderType: 'normal', offer, rate });
  const itemsGross = round2(draft.lines.reduce((sum, l) => sum + l.quantity * l.price, 0));
  const { total } = computeTotals({ orderType: 'normal', offer, itemsGross, discount: Number(row.discount ?? 0), customerCharge: ship.customerCharge, deposit: 0, partialAmount: 0 });
  if (Math.abs(total - Number(row.total)) <= 0.5) return null;
  return `الإجمالي في المتجر ${Number(row.total)} وفي السيستم ${total}: راجع سعر الشحن للمحافظة`;
}
