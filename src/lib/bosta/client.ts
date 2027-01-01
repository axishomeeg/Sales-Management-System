// Bosta business API (https://docs.bosta.co). Server code only.
const BASE = () => (process.env.BOSTA_API_BASE || 'https://app.bosta.co/api/v2').replace(/\/$/, '');
const EGYPT = '60e4482c7cb7d4bc4849c4d5';

export type BostaCity = { id: string; name: string; nameAr: string | null };
export type BostaDistrict = {
  id: string;
  cityId: string;
  zoneId: string | null;
  zoneName: string | null;
  zoneNameAr: string | null;
  name: string;
  nameAr: string | null;
  dropOff: boolean;
};

/**
 *  sent     – Bosta accepted and gave a tracking number
 *  rejected – Bosta refused: nothing was created, safe to send again
 *  unknown  – no clear answer: the shipment may exist, never resend blindly
 */
export type CreateResult =
  | { kind: 'sent'; deliveryId: string; tracking: string }
  | { kind: 'rejected'; message: string; code?: string; authFailed?: boolean }
  | { kind: 'unknown'; message: string };

async function call(path: string, init: RequestInit & { key?: string } = {}) {
  const { key, ...rest } = init;
  const res = await fetch(`${BASE()}${path}`, {
    ...rest,
    headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: key } : {}) },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = JSON.parse(text);
  } catch {
    // not JSON (gateway error page)
  }
  return { status: res.status, ok: res.ok, body };
}

export async function createDelivery(key: string, payload: unknown): Promise<CreateResult> {
  let r: Awaited<ReturnType<typeof call>>;
  try {
    r = await call('/deliveries?apiVersion=1', { method: 'POST', key, body: JSON.stringify(payload) });
  } catch {
    return { kind: 'unknown', message: 'بوسطة مردتش (انقطاع أو تأخير)' };
  }
  const message = String(r.body?.message ?? '').slice(0, 200);
  if (r.status === 401 || r.status === 403) return { kind: 'rejected', authFailed: true, message: 'مفتاح بوسطة مرفوض أو صلاحيته للقراءة فقط' };
  if (r.status >= 500 || r.status === 408) return { kind: 'unknown', message: `بوسطة ردت بخطأ مؤقت (${r.status})` };
  if (!r.ok || r.body?.success === false) {
    const code = r.body?.errorCode == null ? undefined : String(r.body.errorCode);
    return { kind: 'rejected', code, message: message || `بوسطة رفضت الطلب (${r.status})` };
  }
  const data = r.body?.data ?? r.body;
  const deliveryId = data?._id;
  const tracking = data?.trackingNumber;
  if (!deliveryId || !tracking) return { kind: 'unknown', message: 'رد بوسطة من غير رقم تتبع' };
  return { kind: 'sent', deliveryId: String(deliveryId), tracking: String(tracking) };
}

/** Bosta asked for the pictures (nothing was created). */
export const NEEDS_IMAGES = '2150';

/**
 * Copies one product picture into Bosta's own storage and returns the path to send in deliveryImages.
 * Used when Bosta does not accept the public link itself.
 */
export async function uploadPackageImage(key: string, image: { bytes: ArrayBuffer; type: string }): Promise<string> {
  const r = await call('/deliveries/delivery-images/signed-url', { method: 'POST', key, body: JSON.stringify({ type: 'ALLOW_TO_OPEN_THE_PACKAGE' }) });
  const signed = r.body?.data?.signedUrl;
  const path = r.body?.data?.path;
  if (!r.ok || typeof signed !== 'string' || typeof path !== 'string') throw new Error(`بوسطة ما رجّعتش رابط رفع الصورة (${r.status})`);
  if (!signed.startsWith('https://') && !signed.startsWith(`${new URL(BASE()).origin}/`)) throw new Error('رابط رفع الصورة غير آمن');
  // The signed link carries its own permission: the API key is not sent to it.
  const put = await fetch(signed, { method: 'PUT', headers: { 'Content-Type': image.type }, body: image.bytes, signal: AbortSignal.timeout(15_000) });
  if (!put.ok) throw new Error(`رفع الصورة لبوسطة فشل (${put.status})`);
  return path;
}

/** A harmless authenticated read, to tell a wrong key from a good one. */
export async function testKey(key: string): Promise<{ ok: true } | { error: string }> {
  try {
    const r = await call('/pickup-locations', { key });
    if (r.status === 401 || r.status === 403) return { error: 'بوسطة رفضت المفتاح' };
    if (!r.ok) return { error: `تعذر التأكد من المفتاح (بوسطة ردت ${r.status})` };
    return { ok: true };
  } catch {
    return { error: 'تعذر الاتصال ببوسطة' };
  }
}

const list = (body: any): any[] => {
  const d = body?.data ?? body;
  return Array.isArray(d) ? d : Array.isArray(d?.list) ? d.list : Array.isArray(d?.districts) ? d.districts : [];
};
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function parseCities(body: unknown): BostaCity[] {
  return list(body)
    .map((c) => ({ id: str(c?._id ?? c?.cityId) ?? '', name: str(c?.name ?? c?.cityName) ?? '', nameAr: str(c?.nameAr ?? c?.cityOtherName) }))
    .filter((c) => c.id && c.name);
}

export function parseDistricts(body: unknown, cityId?: string): BostaDistrict[] {
  return list(body)
    .flatMap((row) => (Array.isArray(row?.districts) ? row.districts.map((d: any) => ({ ...d, cityId: row.cityId ?? row._id })) : [{ ...row, cityId: row?.cityId ?? cityId }]))
    .map((d) => ({
      id: str(d?.districtId ?? d?._id) ?? '',
      cityId: str(d?.cityId) ?? '',
      zoneId: str(d?.zoneId),
      zoneName: str(d?.zoneName),
      zoneNameAr: str(d?.zoneOtherName),
      name: str(d?.districtName ?? d?.name) ?? '',
      nameAr: str(d?.districtOtherName ?? d?.nameAr),
      dropOff: d?.dropOffAvailability !== false,
    }))
    .filter((d) => d.id && d.cityId && d.name);
}

/** Cities and districts are public lists, so no key is sent. */
export async function fetchAreas(): Promise<{ cities: BostaCity[]; districts: BostaDistrict[] }> {
  const citiesRes = await call(`/cities?countryId=${EGYPT}`);
  if (!citiesRes.ok) throw new Error(`cities ${citiesRes.status}`);
  const cities = parseCities(citiesRes.body);
  const all = await call(`/cities/getAllDistricts?countryId=${EGYPT}`);
  let districts = all.ok ? parseDistricts(all.body) : [];
  if (!districts.length) {
    for (const city of cities) {
      const r = await call(`/cities/${encodeURIComponent(city.id)}/districts`);
      if (r.ok) districts.push(...parseDistricts(r.body, city.id));
    }
  }
  // A city that only appears inside the districts answer is kept too.
  const known = new Set(cities.map((c) => c.id));
  for (const row of list(all.body)) {
    if (row?.cityId && !known.has(row.cityId) && str(row.cityName)) {
      known.add(row.cityId);
      cities.push({ id: row.cityId, name: row.cityName.trim(), nameAr: str(row.cityOtherName) });
    }
  }
  districts = [...new Map(districts.filter((d) => known.has(d.cityId)).map((d) => [d.id, d])).values()];
  return { cities, districts };
}
