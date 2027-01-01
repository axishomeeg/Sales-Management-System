'use server';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { sha256Hex } from '@/features/channels/verify';
import { allowed, denied } from '@/lib/auth';
import { decryptSecret, deriveKey, encryptSecret, hasMasterKey } from '@/lib/crypto';
import { friendlyError, type FormState } from '@/lib/form';
import { str } from '@/lib/formdata';
import { isValidEgyptianMobile, normalizePhone } from '@/lib/phone';
import { createClient } from '@/lib/supabase/server';
import { API_TOKEN_CONTEXT, getApiConnection, senderOf } from './connection';
import { deliver, planOutbound } from './send';
import { fillTemplate } from './templates';
import { isProvider, type WaVendor } from './types';
import { register360Webhook, testConnection } from './whatsapp';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_MASTER = 'ضيف متغير SETTINGS_ENCRYPTION_KEY (32 حرف أو أكتر) في Vercel واعمل Redeploy الأول';
const NO_ACCESS = { error: 'ليس لديك صلاحية لتنفيذ هذه العملية' };

const canWrite = async () => (await allowed('orders.edit')) || (await allowed('customers.edit'));
const refresh = (orderId?: string | null) => {
  revalidatePath('/conversations', 'layout');
  if (orderId) revalidatePath(`/orders/${orderId}`);
};

export type ReplyInput = {
  phone: string;
  text: string;
  direction: 'in' | 'out' | 'internal';
  /** record = only write it down · whatsapp = the person is opening WhatsApp with it · send = through a connected service */
  mode: 'record' | 'whatsapp' | 'send';
  orderId?: string | null;
  templateId?: string | null;
  variables?: Record<string, string>;
};

export async function sendReply(input: ReplyInput): Promise<FormState> {
  if (!(await canWrite())) return NO_ACCESS;
  const phone = normalizePhone(String(input.phone));
  const text = String(input.text ?? '').trim();
  if (!text) return { error: 'اكتب نص الرسالة' };
  const direction = input.direction === 'in' || input.direction === 'internal' ? input.direction : 'out';
  const orderId = input.orderId && UUID.test(input.orderId) ? input.orderId : null;
  const templateId = input.templateId && UUID.test(input.templateId) ? input.templateId : null;
  if (direction === 'out' && input.mode !== 'record' && templateId && fillTemplate(text, {}).missing.length) return { error: 'فيه خانات في القالب لسه فاضية، اكملها قبل الإرسال' };
  const supabase = await createClient();
  const log = (mode: 'record' | 'whatsapp' | 'queue', template: string | null) =>
    supabase.rpc('wa_log_message', { p_phone: phone, p_direction: direction, p_body: text, p_order: orderId, p_template: template, p_variables: input.variables ?? null, p_mode: mode });

  if (input.mode === 'send') {
    const sender = senderOf(await getApiConnection(supabase));
    if (!sender || direction !== 'out') return { error: 'الإرسال من السيستم لسه مش متفعّل' };
    const [template, conversation] = await Promise.all([
      templateId ? supabase.from('wa_templates').select('body,provider_name,language').eq('id', templateId).maybeSingle() : Promise.resolve({ data: null }),
      supabase.from('wa_conversations').select('last_inbound_at').eq('phone', phone).maybeSingle(),
    ]);
    const plan = planOutbound({
      phone,
      text,
      template: template.data as { body: string; provider_name: string | null; language: string } | null,
      variables: input.variables ?? {},
      lastInboundAt: (conversation.data as { last_inbound_at: string | null } | null)?.last_inbound_at ?? null,
    });
    if ('error' in plan) return { error: plan.error };
    try {
      const sent = await deliver(
        sender,
        {
          queue: async () => {
            const { data, error } = await log('queue', plan.message.template ? templateId : null);
            if (error) throw error;
            return data as string;
          },
          result: async (id, answer) => {
            const { error } = await supabase.rpc('wa_send_result', { p_message: id, p_ref: answer.ref, p_wamid: answer.wamid, p_error: answer.error });
            if (error) throw error;
          },
        },
        plan.message,
      );
      refresh(orderId);
      return sent.error ? { error: sent.error } : { ok: true };
    } catch (e) {
      return { error: friendlyError(e as { code?: string; message?: string }) };
    }
  }
  const { error } = await log(direction === 'out' && input.mode === 'whatsapp' ? 'whatsapp' : 'record', templateId);
  if (error) return { error: friendlyError(error) };
  refresh(orderId);
  return { ok: true };
}

export async function openConversation(_prev: FormState, fd: FormData): Promise<FormState> {
  if (!(await canWrite())) return NO_ACCESS;
  const phone = normalizePhone(str(fd, 'phone'));
  if (!isValidEgyptianMobile(phone) && !/^\d{10,15}$/.test(phone)) return { error: 'اكتب رقم موبايل صحيح' };
  const { data, error } = await (await createClient()).rpc('wa_open', { p_phone: phone });
  if (error) return { error: friendlyError(error) };
  redirect(`/conversations/${data as string}`);
}

export async function markRead(conversationId: string): Promise<void> {
  if (!UUID.test(conversationId) || !(await canWrite())) return;
  await (await createClient()).rpc('wa_mark_read', { p_conversation: conversationId });
  refresh();
}

export async function linkOrder(messageId: string, orderId: string | null): Promise<FormState> {
  if (!(await canWrite())) return NO_ACCESS;
  if (!UUID.test(messageId) || (orderId && !UUID.test(orderId))) return { error: 'اختيار غير صحيح' };
  const { error } = await (await createClient()).rpc('wa_link_order', { p_message: messageId, p_order: orderId });
  if (error) return { error: friendlyError(error) };
  refresh(orderId);
  return { ok: true };
}

export async function removeMessage(messageId: string): Promise<FormState> {
  if (!(await canWrite()) || !(await allowed('delete'))) return NO_ACCESS;
  if (!UUID.test(messageId)) return { error: 'اختيار غير صحيح' };
  const { error } = await (await createClient()).rpc('wa_remove_message', { p_message: messageId });
  if (error) return { error: friendlyError(error) };
  refresh();
  return { ok: true };
}

// Templates (manager) ---------------------------------------------------------------------------------
export async function saveTemplate(id: string | null, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const title = str(fd, 'title');
  const body = str(fd, 'body');
  if (!title || !body) return { error: 'اكتب اسم القالب ونصه' };
  if (title.length > 80 || body.length > 1500) return { error: 'الاسم أو النص أطول من المسموح' };
  const row = { title, body, provider_name: str(fd, 'provider_name'), language: str(fd, 'language') ?? 'ar', active: id ? fd.get('active') === 'on' : true, updated_at: new Date().toISOString() };
  const table = (await createClient()).from('wa_templates');
  const { error } = id && UUID.test(id) ? await table.update(row).eq('id', id) : await table.insert({ ...row, position: 100 });
  if (error) return { error: error.code === '23505' ? 'فيه قالب بنفس الاسم' : friendlyError(error) };
  revalidatePath('/conversations', 'layout');
  return { ok: true };
}

export async function deleteTemplate(id: string): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!UUID.test(id)) return { error: 'اختيار غير صحيح' };
  const { error } = await (await createClient()).from('wa_templates').delete().eq('id', id);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/conversations', 'layout');
  return { ok: true };
}

// Connections (manager). All off until switched on, each on its own. ----------------------------------
/** A new secret address. "enabled" is not set: a new row starts off, and replacing the address keeps the state. */
function addressRow(provider: string) {
  const token = randomBytes(24).toString('hex');
  return {
    provider,
    token_hash: sha256Hex(token),
    token_enc: encryptSecret(token, `messages-token:${provider}`),
    key_hash: sha256Hex(deriveKey(`messages-ingest:${provider}`)),
    updated_at: new Date().toISOString(),
  };
}

export async function newMessageChannelAddress(provider: string): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isProvider(provider)) return { error: 'غير معروف' };
  if (!hasMasterKey()) return { error: NO_MASTER };
  const { error } = await (await createClient()).from('message_channels').upsert(addressRow(provider), { onConflict: 'provider' });
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function saveMessageChannelSecret(provider: string, _prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isProvider(provider)) return { error: 'غير معروف' };
  if (!hasMasterKey()) return { error: NO_MASTER };
  const secret = str(fd, 'secret') ?? '';
  if (secret.length < 8 || /\s/.test(secret)) return { error: 'انسخ السر كامل من غير مسافات' };
  const { error } = await (await createClient())
    .from('message_channels')
    .update({ secret_enc: encryptSecret(secret, `messages:${provider}`), secret_hint: secret.slice(-4), updated_at: new Date().toISOString() })
    .eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function setMessageChannelEnabled(provider: string, enabled: boolean): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!isProvider(provider)) return { error: 'غير معروف' };
  const { error } = await (await createClient()).from('message_channels').update({ enabled, updated_at: new Date().toISOString() }).eq('provider', provider);
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  revalidatePath('/conversations', 'layout');
  return { ok: true };
}

// WhatsApp API: the keys for sending and for opening attachments (manager). ----------------------------
export async function saveWhatsAppApi(_prev: FormState, fd: FormData): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  if (!hasMasterKey()) return { error: NO_MASTER };
  const vendor: WaVendor = str(fd, 'vendor') === '360dialog' ? '360dialog' : 'meta';
  const phoneNumberId = str(fd, 'phone_number_id');
  const token = str(fd, 'api_token');
  if (vendor === 'meta' && !/^\d{5,25}$/.test(phoneNumberId ?? '')) return { error: 'Phone number ID أرقام بس (من صفحة WhatsApp API Setup في Meta)، مش رقم الموبايل' };
  if (token && (token.length < 20 || /\s/.test(token))) return { error: 'انسخ المفتاح كامل من غير مسافات' };
  const supabase = await createClient();
  const found = await supabase.from('message_channels').select('api_vendor,api_token_enc').eq('provider', 'whatsapp').maybeSingle();
  if (found.error) return { error: friendlyError(found.error) };
  const row = found.data as { api_vendor: WaVendor; api_token_enc: string | null } | null;
  const sameVendor = row?.api_vendor === vendor;
  if (!token && (!row?.api_token_enc || !sameVendor)) return { error: 'اكتب مفتاح الـ API' };
  if (!row) {
    const created = await supabase.from('message_channels').insert(addressRow('whatsapp'));
    if (created.error) return { error: friendlyError(created.error) };
  }
  const { error } = await supabase
    .from('message_channels')
    .update({
      api_vendor: vendor,
      phone_number_id: vendor === 'meta' ? phoneNumberId : null,
      ...(token ? { api_token_enc: encryptSecret(token, API_TOKEN_CONTEXT), api_token_hint: token.slice(-4) } : {}),
      // Another service: sending waits until it is tried and switched on again.
      ...(sameVendor ? {} : { send_enabled: false }),
      updated_at: new Date().toISOString(),
    })
    .eq('provider', 'whatsapp');
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  return { ok: true };
}

export async function testWhatsAppApi(): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const connection = await getApiConnection(await createClient());
  if (!connection) return { error: 'احفظ مفتاح الـ API الأول' };
  const result = await testConnection(connection);
  return 'error' in result ? { error: result.error } : { ok: true };
}

export async function setWhatsAppSend(enabled: boolean): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const supabase = await createClient();
  if (enabled && !(await getApiConnection(supabase))) return { error: 'احفظ مفتاح الـ API الأول' };
  const { error } = await supabase.from('message_channels').update({ send_enabled: enabled, updated_at: new Date().toISOString() }).eq('provider', 'whatsapp');
  if (error) return { error: friendlyError(error) };
  revalidatePath('/settings');
  revalidatePath('/conversations', 'layout');
  return { ok: true };
}

/** 360dialog has no page for this: the address and its secret are given to it from here. */
export async function register360(address: string): Promise<FormState> {
  const no = await denied('team');
  if (no) return no;
  const supabase = await createClient();
  const connection = await getApiConnection(supabase);
  if (!connection || connection.vendor !== '360dialog') return { error: 'احفظ مفتاح 360dialog الأول' };
  if (!/^https:\/\/[^\s]+\/api\/hooks\/messages\/whatsapp\/[a-f0-9]{48}$/.test(address)) return { error: 'عنوان الاستقبال لازم يكون https على دومين السيستم' };
  const { data } = await supabase.from('message_channels').select('secret_enc').eq('provider', 'whatsapp').maybeSingle();
  const secretEnc = (data as { secret_enc: string | null } | null)?.secret_enc;
  if (!secretEnc) return { error: 'اكتب سر في خانة استقبال واتساب واحفظه الأول' };
  let secret: string;
  try {
    secret = decryptSecret(secretEnc, 'messages:whatsapp');
  } catch {
    return { error: 'احفظ السر تاني' };
  }
  const result = await register360Webhook(connection, address, secret);
  return 'error' in result ? { error: result.error } : { ok: true };
}
