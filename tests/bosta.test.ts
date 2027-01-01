import { describe, expect, it } from 'vitest';
import { normalizeArabic } from '@/lib/arabic';
import { isConfident, matchDistricts, type DistrictOption } from '@/lib/area-match';
import { parseCities, parseDistricts } from '@/lib/bosta/client';
import { governorateFor } from '@/lib/bosta/governorates';
import { buildDelivery, describe as describe_, type SendInput } from '@/lib/bosta/payload';
import { decryptSecret, encryptSecret } from '@/lib/crypto';
import { remainingToCollect } from '@/lib/pricing';

const d = (id: string, alt: string, zoneAlt: string | null = null): DistrictOption => ({ id, name: id, alt, zone: null, zoneAlt });

describe('address → district', () => {
  const list = [d('a', 'مدينة نصر'), d('b', 'المعادي'), d('c', 'الهرم'), d('e', 'فيصل'), d('f', 'التجمع الخامس', 'القاهرة الجديدة'), d('g', 'التجمع الأول', 'القاهرة الجديدة')];
  it('ignores spelling differences and the article', () => {
    expect(normalizeArabic('الإسكندرية')).toBe(normalizeArabic('الاسكندريه'));
    expect(matchDistricts('١٢ شارع عباس العقاد، مدينه نصر', list)[0]?.id).toBe('a');
    expect(matchDistricts('المعادى - شارع 9', list)[0]?.id).toBe('b');
    expect(matchDistricts('عمارة 5 بالمعادي', list)[0]?.id).toBe('b');
  });
  it('tells numbered areas apart', () => {
    const m = matchDistricts('التجمع ال5 شارع التسعين', list);
    expect(m[0]?.id).toBe('f');
    expect(matchDistricts('التجمع الخامس', list)[0]?.id).toBe('f');
  });
  it('a street name is weaker than the area, and unsure results are not confident', () => {
    const m = matchDistricts('شارع الهرم، فيصل', list);
    expect(m[0]?.id).toBe('e');
    expect(isConfident(matchDistricts('بجوار المسجد', list))).toBe(false);
    expect(isConfident(matchDistricts('مدينة نصر', list))).toBe(true);
  });
});

describe('Bosta lists', () => {
  it('reads cities and the nested districts answer', () => {
    const cities = parseCities({ success: true, data: { list: [{ _id: 'c1', name: 'Behira', nameAr: 'البحيره' }] } });
    expect(cities).toEqual([{ id: 'c1', name: 'Behira', nameAr: 'البحيره' }]);
    const districts = parseDistricts({ data: [{ cityId: 'c1', districts: [{ districtId: 'x', districtName: 'Damanhour', districtOtherName: 'دمنهور', zoneId: 'z', dropOffAvailability: false }] }] });
    expect(districts).toMatchObject([{ id: 'x', cityId: 'c1', nameAr: 'دمنهور', dropOff: false }]);
    expect(governorateFor(cities[0]!, [{ id: 9, name: 'البحيرة' }])).toBe(9);
    expect(governorateFor({ id: 'n', name: 'North Coast', nameAr: null }, [{ id: 28, name: 'الساحل الشمالي' }])).toBe(28);
  });
});

describe('delivery request', () => {
  const pillow = { sku: 'PIL-W', name: 'مخدة', quantity: 2, image_url: 'https://cdn.example.com/p.jpg' };
  const cover = { sku: 'COV-B', name: 'غطاء', quantity: 1, image_url: 'https://cdn.example.com/c.jpg' };
  const order: SendInput['order'] = {
    order_number: 'AX26-12-001', order_type: 'normal', order_status: 'confirmed', courier_note: null, allow_open: null, flex_fee: null,
    original_tracking: null, courier_cash: null, return_description: null, return_count: null, shipping_offer_type: 'cod', shipping_customer_charge: 70, shipping_customer_paid_amount: 0,
  };
  const base: SendInput = {
    order,
    remaining: 750,
    customer: { full_name: 'منى أحمد', primary_phone: '01012345678', secondary_phone: '01112345678', address: '12 شارع النصر الدور 3' },
    governorateId: 1,
    district: { id: 'x', zone_id: 'z', drop_off: true, city_name: 'Cairo', city_governorate_id: 1 },
    items: [pillow, cover],
    original: null,
    config: { package_type: 'Large' },
  };
  const build = (patch: Partial<SendInput> = {}, o: Partial<SendInput['order']> = {}) => buildDelivery({ ...base, ...patch, order: { ...order, ...o } });
  const payloadOf = (r: ReturnType<typeof buildDelivery>) => {
    if ('error' in r) throw new Error(r.error);
    return r.payload as Record<string, any>;
  };

  it('sends every line with its SKU, and the courier note only', () => {
    const p = payloadOf(build({}, { courier_note: 'اتصل قبل ما توصل' }));
    expect(p).toMatchObject({
      type: 10,
      cod: 750,
      businessReference: 'AX26-12-001',
      uniqueBusinessReference: 'AX26-12-001',
      notes: 'اتصل قبل ما توصل',
      receiver: { firstName: 'منى', lastName: 'أحمد', phone: '01012345678', secondPhone: '01112345678' },
      dropOffAddress: { city: 'Cairo', districtId: 'x', zoneId: 'z', firstLine: '12 شارع النصر الدور 3' },
      specs: { packageType: 'Parcel', size: 'LARGE', packageDetails: { itemsCount: 3 } },
      allowToOpenPackage: false,
      flexShippingInfo: { isOrderEligible: false },
    });
    expect(p.specs.packageDetails.description).toContain('PIL-W × 2');
    expect(p.specs.packageDetails.description).toContain('COV-B × 1');
    expect(p).not.toHaveProperty('deliveryImages');
    expect(payloadOf(build())).not.toHaveProperty('notes');
  });
  it('keeps all the SKUs when the description is too long', () => {
    const many = Array.from({ length: 20 }, (_, n) => ({ sku: `SKU-${n}`, name: 'اسم منتج طويل جدا '.repeat(3), quantity: 1 }));
    const text = describe_(many);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text).toContain('SKU-19 × 1');
  });
  it('opening the package sends the product images, and needs them', () => {
    const p = payloadOf(build({}, { allow_open: true }));
    expect(p.allowToOpenPackage).toBe(true);
    expect(p.deliveryImages).toEqual([{ type: 'ALLOW_TO_OPEN_THE_PACKAGE', images: [pillow.image_url, cover.image_url] }]);
    expect(build({ items: [{ ...pillow, image_url: null }] }, { allow_open: true })).toHaveProperty('error');
    // the default from settings applies only when the order says nothing
    expect(payloadOf(build({ config: { allow_open: true } })).allowToOpenPackage).toBe(true);
    expect(payloadOf(build({ config: { allow_open: true } }, { allow_open: false })).allowToOpenPackage).toBe(false);
  });
  it('FlexShip fee is what the customer bears', () => {
    const on = { flex_fee: true, allow_open: true };
    expect(payloadOf(build({}, on)).flexShippingInfo).toEqual({ isOrderEligible: true, amountToBeCollected: 70 });
    expect(payloadOf(build({}, { ...on, shipping_offer_type: 'prepaid' })).flexShippingInfo).toEqual({ isOrderEligible: false });
    expect(payloadOf(build({}, { ...on, shipping_offer_type: 'free', shipping_customer_charge: 0 })).flexShippingInfo).toEqual({ isOrderEligible: false });
    expect(payloadOf(build({}, { ...on, shipping_offer_type: 'partial', shipping_customer_paid_amount: 50 })).flexShippingInfo).toEqual({ isOrderEligible: true, amountToBeCollected: 20 });
    expect(build({}, { flex_fee: true, allow_open: false })).toHaveProperty('error');
  });
  it('exchange carries the first AWB, the returned pieces and the typed cash', () => {
    const original = { tracking: '1234567', items: [cover] };
    const p = payloadOf(build({ original }, { order_type: 'exchange', courier_cash: 40, flex_fee: true, allow_open: false }));
    expect(p).toMatchObject({ type: 30, cod: 40, flexShippingInfo: { isOrderEligible: false }, returnSpecs: { packageDetails: { itemsCount: 1 } } });
    expect(p.notes).toContain('1234567');
    expect(p.returnNotes).toContain('1234567');
    expect(p.returnSpecs.packageDetails.description).toContain('COV-B');
    expect(payloadOf(build({ original }, { order_type: 'exchange' })).cod).toBe(750);
    expect(build({}, { order_type: 'exchange' })).toHaveProperty('error');
  });
  it('return picks up from the customer and never collects', () => {
    const r = build({ district: { ...base.district!, drop_off: false } }, { order_type: 'return', original_tracking: '7654321', allow_open: true, flex_fee: true });
    const p = payloadOf(r);
    expect(p).toMatchObject({ type: 25, cod: 0, pickupAddress: { districtId: 'x' }, flexShippingInfo: { isOrderEligible: false } });
    expect(p).not.toHaveProperty('dropOffAddress');
    expect(p).not.toHaveProperty('allowToOpenPackage');
    expect('warnings' in r && r.warnings.length).toBe(1);
    expect(payloadOf(build({}, { order_type: 'return', original_tracking: '7654321', courier_cash: -200 })).cod).toBe(-200);
    expect(build({}, { order_type: 'return', original_tracking: '7654321', courier_cash: 50 })).toHaveProperty('error');
  });
  it.each<[string, Partial<SendInput>]>([
    ['unconfirmed order', { order: { ...order, order_status: 'new' } }],
    ['no district', { district: null }],
    ['district of another governorate', { governorateId: 2 }],
    ['short address', { customer: { ...base.customer, address: 'شارع' } }],
    ['no name', { customer: { ...base.customer, full_name: '' } }],
    ['amount over the limit', { remaining: 30001 }],
    ['no products', { items: [] }],
  ])('refuses: %s', (_label, patch) => {
    expect(buildDelivery({ ...base, ...patch })).toHaveProperty('error');
  });
  it('cash on delivery matches what the order screen shows', () => {
    const o = { order_type: 'normal', shipping_offer_type: 'partial', customer_total_amount: 1000, deposit_amount: 100, shipping_customer_paid_amount: 50 };
    expect(remainingToCollect(o)).toBe(850);
    expect(remainingToCollect({ ...o, shipping_offer_type: 'prepaid' })).toBe(0);
  });
});

describe('stored keys', () => {
  it('are encrypted and bound to their provider', () => {
    process.env.SETTINGS_ENCRYPTION_KEY = 'test-secret-test-secret-test-secret';
    const stored = encryptSecret('my-bosta-key', 'bosta');
    expect(stored).not.toContain('my-bosta-key');
    expect(decryptSecret(stored, 'bosta')).toBe('my-bosta-key');
    expect(() => decryptSecret(stored, 'ai')).toThrow();
  });
});
