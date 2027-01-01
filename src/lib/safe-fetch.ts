// Downloads a product image whose address was typed by staff. Server code only.
// Only public https addresses: the server must never be talked into reading its own network.
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (isIP(ip) === 6) {
    // Global unicast only (2000::/3): excludes loopback, link-local, unique-local and mapped IPv4.
    return /^[23]/i.test(ip);
  }
  return false;
}

async function checkUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) throw new Error('رابط الصورة لازم يكون https عام');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map((a) => a.address);
  if (!addresses.length || !addresses.every(isPublicAddress)) throw new Error('رابط الصورة لازم يكون https عام');
  return url;
}

export async function downloadImage(source: string): Promise<{ bytes: ArrayBuffer; type: string }> {
  let url = await checkUrl(source);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), cache: 'no-store' });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      url = await checkUrl(new URL(next, url).toString());
      continue;
    }
    if (!res.ok) throw new Error(`تعذر تنزيل صورة المنتج (${res.status})`);
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!TYPES.includes(type)) throw new Error('رابط الصورة مش بيرجع صورة (JPG أو PNG أو WEBP)');
    if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) throw new Error('صورة المنتج أكبر من 5 ميجا');
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength > MAX_BYTES) throw new Error('صورة المنتج أكبر من 5 ميجا');
    return { bytes, type };
  }
  throw new Error('رابط الصورة فيه تحويلات كتير');
}
