// The saved WhatsApp API connection. Server code only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { decryptSecret } from '@/lib/crypto';
import type { OutboundSender } from './send';
import type { WaVendor } from './types';
import { sendMessage, type WaConfig } from './whatsapp';

export type ApiConnection = WaConfig & { sendEnabled: boolean };
export const API_TOKEN_CONTEXT = 'wa-api:whatsapp';

/** Nothing when no key is saved, or it can no longer be read. */
export async function getApiConnection(db: SupabaseClient): Promise<ApiConnection | null> {
  const { data } = await db.rpc('wa_api_config');
  const row = (data as { vendor: WaVendor; phone_number_id: string | null; token_enc: string; send_enabled: boolean }[] | null)?.[0];
  if (!row) return null;
  try {
    return { vendor: row.vendor, phoneNumberId: row.phone_number_id, token: decryptSecret(row.token_enc, API_TOKEN_CONTEXT), sendEnabled: row.send_enabled };
  } catch {
    return null;
  }
}

export function senderOf(c: ApiConnection | null): OutboundSender | null {
  if (!c || !c.sendEnabled || (c.vendor === 'meta' && !c.phoneNumberId)) return null;
  return { name: c.vendor, send: (message) => sendMessage(c, message) };
}
