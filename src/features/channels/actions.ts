'use server';
import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { saveOrder } from '@/features/orders/actions';
import { denied } from '@/lib/auth';
import { deriveKey, encryptSecret, hasMasterKey } from '@/lib/crypto';
import { friendlyError, type FormState } from '@/lib/form';
import { str } from '@/lib/formdata';
import { createClient } from '@/lib/supabase/server';
import { inboundPayload, type Inbound } from './data';
import { reviewInbound } from './review';
import { isChannel } from './types';
import { sha256Hex } from './verify';

const NO_MASTER = 'ضيف متغير SETTINGS_ENCRYPTION_KEY (32 حرف أو أكتر) في Vercel واعمل Redeploy الأول';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Creates the store's secret address, or replaces it (the old one stops working at once). */
export async function newChannelAddress(provider: string): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isChannel(provider)) return { error: 'غير معروف' };
  if (!hasMasterKey()) return { error: NO_MASTER };
  const token = randomBytes(24).toString('hex');
  const row = {
    provider,
    token_hash: sha256Hex(token),
    token_enc: encryptSecret(token, `channel-token:${provider}`),
    key_hash: sha256Hex(deriveKey(`channel-ingest:${provider}`)),
    updated_at: new Date().toISOString(),
  };
  const { error } = await (await createClient()).from('sales_channels').upsert(row, { onConflict: 'provider' });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function saveChannelSecret(provider: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isChannel(provider)) return { error: 'غير معروف' };
  if (!hasMasterKey()) return { error: NO_MASTER };
  const secret = str(fd, 'secret') ?? '';
  if (secret.length < 8 || /\s/.test(secret)) return { error: 'انسخ السر كامل من غير مسافات' };
  const { error } = await (await createClient())
    .from('sales_channels')
    .update({ secret_enc: encryptSecret(secret, `channel:${provider}`), secret_hint: secret.slice(-4), updated_at: new Date().toISOString() })
    .eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function setChannelEnabled(provider: string, enabled: boolean): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isChannel(provider)) return { error: 'غير معروف' };
  const { error } = await (await createClient()).from('sales_channels').update({ enabled, updated_at: new Date().toISOString() }).eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function setInboundIgnored(id: string, ignored: boolean): Promise<FormState> {
  const no = await denied('orders.edit');
  if (no) return no;
  if (!UUID.test(id)) return { error: 'اختيار غير صحيح' };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { error } = await supabase
    .from('inbound_orders')
    .update(ignored ? { status: 'ignored', handled_by: user?.id ?? null, handled_at: new Date().toISOString() } : { status: 'pending', handled_by: null, handled_at: null })
    .eq('id', id)
    .eq('status', ignored ? 'pending' : 'ignored');
  if (error) return { error: friendlyError(error) };
  revalidatePath('/orders/inbox');
  return { ok: true };
}

export type ImportResult = { error: string } | { added: number; skipped: number; notes: string[] };

/**
 * Adds the waiting store orders that need nothing from a person. Each one goes through the normal order save.
 * `providers` limits it to the stores set to add by themselves; without it this is the button on the inbox.
 */
async function addReady(supabase: SupabaseClient, providers: string[] | null): Promise<ImportResult> {
  let query = supabase.from('inbound_orders').select('*').eq('status', 'pending').order('received_at').limit(200);
  // By itself: an order that already failed to save stays for a person instead of being tried forever.
  if (providers) query = query.in('provider', providers).is('error', null);
  const { data: waiting, error } = await query;
  if (error) return { error: friendlyError(error) };
  if (!waiting?.length) return { added: 0, skipped: 0, notes: [] };
  const { reviewed, products, governorates, carrierId } = await reviewInbound(supabase, waiting as Inbound[]);
  const started = Date.now();
  const taken = new Set<string>(); // phones added in this run: a second one is a possible duplicate
  let added = 0;
  let skipped = 0;
  const notes: string[] = [];
  for (const { row, draft, hold } of reviewed) {
    // Stop in good time; what is left is added on the next round.
    if (added >= 25 || Date.now() - started > 40_000) break;
    const payload = inboundPayload(row, products, governorates, carrierId);
    if ('problems' in payload || hold || taken.has(draft.phone)) {
      skipped += 1;
      continue;
    }
    const res = await saveOrder(payload);
    if (!res.id) {
      skipped += 1;
      notes.push(`${row.external_number || row.full_name || row.external_id}: ${'error' in res ? res.error : 'تعذر الحفظ'}`);
      continue;
    }
    added += 1;
    taken.add(draft.phone);
  }
  if (added) {
    revalidatePath('/orders/inbox');
    revalidatePath('/orders');
  }
  return { added, skipped, notes };
}

/** The button on the inbox. */
export async function importMatching(): Promise<ImportResult> {
  const no = await denied('orders.edit');
  if (no) return { error: 'ليس لديك صلاحية لإضافة الطلبات' };
  return addReady(await createClient(), null);
}

/** Runs quietly while the system is open. Does nothing for someone who may not add orders. */
export async function autoAddStoreOrders(): Promise<number> {
  if (await denied('orders.edit')) return 0;
  const supabase = await createClient();
  const { data } = await supabase.rpc('store_auto_providers');
  const providers = (data ?? []) as string[];
  if (!providers.length) return 0;
  const result = await addReady(supabase, providers);
  return 'added' in result ? result.added : 0;
}

export async function setChannelAutoAdd(provider: string, auto: boolean): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isChannel(provider)) return { error: 'غير معروف' };
  const { error } = await (await createClient()).from('sales_channels').update({ auto_add: auto, updated_at: new Date().toISOString() }).eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}
