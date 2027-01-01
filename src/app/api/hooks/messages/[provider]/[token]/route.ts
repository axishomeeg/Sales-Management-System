// Messages and delivery reports from WhatsApp, EasyConfirm or another provider. No login: the address holds a
// secret and each call is signed. Every channel is off until the manager switches it on.
import { createClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { parseWebhook } from '@/features/messaging/adapters';
import { isProvider } from '@/features/messaging/types';
import { verifyWebhook } from '@/features/messaging/verify';
import { decryptSecret, deriveKey, hasMasterKey } from '@/lib/crypto';
import { getSupabaseEnv } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_BYTES = 500_000;
const reply = (status: number, result: unknown) => NextResponse.json({ result }, { status });
type Params = { params: Promise<{ provider: string; token: string }> };

// The public (anonymous) key: here it can only call the wa_* functions, which check the address.
function anon() {
  const { url, key } = getSupabaseEnv();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Meta checks the address once, with the verify token shown on the settings page (the same as in the address). */
export async function GET(request: NextRequest, { params }: Params) {
  const { provider, token } = await params;
  const q = request.nextUrl.searchParams;
  if (provider !== 'whatsapp' || !/^[a-f0-9]{48}$/.test(token)) return reply(404, 'not found');
  if (q.get('hub.mode') !== 'subscribe' || q.get('hub.verify_token') !== token) return reply(403, 'wrong token');
  const known = await anon().rpc('wa_channel_ok', { p_provider: provider, p_token: token });
  if (known.data !== true) return reply(403, 'unknown address');
  return new NextResponse((q.get('hub.challenge') ?? '').slice(0, 200), { status: 200, headers: { 'content-type': 'text/plain' } });
}

export async function POST(request: NextRequest, { params }: Params) {
  const { provider, token } = await params;
  if (!isProvider(provider) || !/^[a-f0-9]{48}$/.test(token)) return reply(404, 'not found');
  if (!hasMasterKey()) return reply(503, 'not configured');
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES) return reply(413, 'too large');
  const raw = await request.text();
  if (raw.length > MAX_BYTES) return reply(413, 'too large');

  const db = anon();
  const stored = await db.rpc('wa_channel_secret', { p_provider: provider, p_token: token });
  if (stored.error) return reply(500, 'try again');
  if (!stored.data) return reply(401, 'unknown address');
  let secret: string;
  try {
    secret = decryptSecret(stored.data as string, `messages:${provider}`);
  } catch {
    return reply(503, 'save the secret again');
  }
  if (!verifyWebhook(provider, request.headers, raw, secret)) return reply(401, 'bad signature');

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply(400, 'not json');
  }
  const events = parseWebhook(provider, body).slice(0, 500);
  // Even with nothing understood, the arrival is logged so a new connection can be checked.
  const saved = await db.rpc('wa_ingest', { p_provider: provider, p_token: token, p_key: deriveKey(`messages-ingest:${provider}`), p_events: events, p_payload: body });
  if (saved.error) return reply(500, 'try again');
  return reply(200, saved.data);
}
