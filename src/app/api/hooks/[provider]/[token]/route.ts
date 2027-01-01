// New orders from an online store. No login: the address holds a secret, and the message is signed by the store.
// A new order is kept in the inbox first (so it is never lost), then added as a «new» order right away.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { newStoreOrder, type ChannelContext } from '@/features/channels/new-order';
import { normalizeStoreOrder, unreadableFields } from '@/features/channels/normalize';
import { isChannel, type ChannelProvider, type InboundPayload } from '@/features/channels/types';
import { verifyStore } from '@/features/channels/verify';
import { decryptSecret, deriveKey, hasMasterKey } from '@/lib/crypto';
import { today } from '@/lib/format';
import { getSupabaseEnv } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 300_000;
const reply = (status: number, result: string) => NextResponse.json({ result }, { status });
const page = (status: number, message: string) =>
  new NextResponse(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });

type Context = { params: Promise<{ provider: string; token: string }> };
const validAddress = (provider: string, token: string) => isChannel(provider) && /^[a-f0-9]{48}$/.test(token);

// The public (anonymous) key: it can do nothing here except these two functions, which check the address.
function database() {
  const { url, key } = getSupabaseEnv();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Adds the stored order as «new». Whatever goes wrong, it stays in the inbox; the text is for the server log. */
async function addNow(db: SupabaseClient, provider: ChannelProvider, token: string, key: string, payload: InboundPayload) {
  try {
    const address = { p_provider: provider, p_token: token, p_key: key };
    const context = await db.rpc('channel_context', address);
    if (context.error) return `left in inbox: database ${context.error.code}`;
    if (!context.data) return 'left in inbox: automatic adding is off';
    const built = newStoreOrder(provider, payload, context.data as ChannelContext, today());
    if (!built.order) return `left in inbox: ${built.blockers.join(', ')}`;
    const made = await db.rpc('channel_create_order', { ...address, p_external_id: payload.external_id, p_order: built.order });
    if (made.error) return `left in inbox: database ${made.error.code}`;
    return made.data ? `added ${made.data as string}` : 'already handled';
  } catch (e) {
    return `left in inbox: ${e instanceof Error ? e.name : 'error'}`;
  }
}

/** Opening the address in a browser answers: does it reach the system, and is the link ready? */
export async function GET(_request: NextRequest, { params }: Context) {
  const { provider, token } = await params;
  if (!validAddress(provider, token)) return page(404, 'العنوان ناقص أو غلط. انسخه تاني من الإعدادات.');
  if (!hasMasterKey()) return page(503, 'العنوان واصل للسيستم، بس متغير SETTINGS_ENCRYPTION_KEY مش متظبط على Vercel.');
  const stored = await database().rpc('channel_secret', { p_provider: provider, p_token: token });
  if (stored.error) return page(500, 'العنوان واصل للسيستم، بس قاعدة البيانات مردتش. راجع متغيرات Supabase وملف SQL.');
  if (!stored.data) return page(401, 'العنوان واصل للسيستم، بس مش مقبول: يا إما عنوان قديم، أو الربط متوقف، أو سر المتجر لسه متحفظش.');
  try {
    decryptSecret(stored.data as string, `channel:${provider}`);
  } catch {
    return page(503, 'العنوان واصل للسيستم، بس سر المتجر لازم يتحفظ تاني من الإعدادات.');
  }
  return page(200, 'العنوان شغال ✅ ومستني طلبات المتجر.');
}

export async function POST(request: NextRequest, { params }: Context) {
  const { provider, token } = await params;
  if (!validAddress(provider, token) || !isChannel(provider)) return reply(404, 'not found');
  // One line per call in the server logs. Never the secret, the address or anything about the customer.
  const done = (status: number, result: string, detail = '') => {
    console.log(`[webhook] ${provider} ${status} ${result}${detail}`);
    return reply(status, result);
  };
  if (!hasMasterKey()) return done(503, 'not configured');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) return done(413, 'too large');
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return done(413, 'too large');

  const db = database();
  const stored = await db.rpc('channel_secret', { p_provider: provider, p_token: token });
  if (stored.error) return done(500, 'try again', ` (database ${stored.error.code})`);
  if (!stored.data) return done(401, 'unknown address', ' (old address, link off, or secret not saved)');
  let secret: string;
  try {
    secret = decryptSecret(stored.data as string, `channel:${provider}`);
  } catch {
    return done(503, 'save the store secret again');
  }
  if (!verifyStore(provider, request.headers, raw, secret)) {
    const header = provider === 'shopify' ? 'x-shopify-hmac-sha256' : 'secret';
    return done(401, 'bad signature', ` (${header} header ${request.headers.get(header) ? 'does not match the saved secret' : 'missing'})`);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return done(400, 'not json');
  }
  const order = normalizeStoreOrder(provider, body, request.headers.get('x-shopify-topic') ?? '');
  // Status updates and test messages are accepted and dropped, so the store does not keep retrying them.
  if (!order) return done(200, 'ignored', ` (not a new order: ${unreadableFields(provider, body)})`);
  const key = deriveKey(`channel-ingest:${provider}`);
  const saved = await db.rpc('channel_receive', { p_provider: provider, p_token: token, p_key: key, p_order: order });
  if (saved.error) return done(500, 'try again', ` (database ${saved.error.code})`);
  // A repeated delivery is tried again too: it adds nothing if the order was already added or ignored.
  const outcome = await addNow(db, provider, token, key, order);
  return done(200, saved.data as string, ` (${outcome})`);
}
