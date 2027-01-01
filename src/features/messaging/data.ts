// Server-side reads of the conversations section.
import type { SupabaseClient } from '@supabase/supabase-js';
import { safeLike } from '@/lib/format';
import { digitsOnly, normalizePhone } from '@/lib/phone';
import type { TemplateOrder } from './templates';
import type { Message, Template } from './types';

export type ConversationRow = {
  id: string;
  phone: string;
  customer_id: string | null;
  display_name: string | null;
  last_message_at: string | null;
  last_preview: string | null;
  last_direction: string | null;
  unread_count: number;
  last_inbound_at: string | null;
  customers: { full_name: string | null } | null;
};

const COLS = 'id,phone,customer_id,display_name,last_message_at,last_preview,last_direction,unread_count,last_inbound_at,customers(full_name)';
export const nameOf = (c: Pick<ConversationRow, 'customers' | 'display_name' | 'phone'>) => c.customers?.full_name || c.display_name || c.phone;

/** The connections that are switched on and have their secret (names only). */
export async function connectedProviders(db: SupabaseClient): Promise<string[]> {
  const { data } = await db.rpc('wa_connected');
  return (data as string[] | null) ?? [];
}

/** Search by phone, customer name or order number. */
export async function listConversations(db: SupabaseClient, opts: { q?: string; unread?: boolean; page: number; pageSize: number }) {
  let query = db.from('wa_conversations').select(COLS, { count: 'exact' });
  if (opts.unread) query = query.gt('unread_count', 0);
  const q = safeLike(opts.q ?? '');
  if (q) {
    const digits = digitsOnly(q);
    const phone = digits.length >= 3 ? normalizePhone(q) : '';
    const [customers, orders] = await Promise.all([
      db.from('customers').select('id').ilike('full_name', `%${q}%`).limit(100),
      db.from('orders').select('id,customer_id').ilike('order_number', `%${q}%`).limit(100),
    ]);
    const orderRows = (orders.data ?? []) as { id: string; customer_id: string }[];
    const tagged = orderRows.length
      ? await db.from('wa_messages').select('conversation_id').in('order_id', orderRows.map((o) => o.id)).limit(200)
      : { data: [] as { conversation_id: string }[] };
    const customerIds = [...new Set([...((customers.data ?? []) as { id: string }[]).map((c) => c.id), ...orderRows.map((o) => o.customer_id)])];
    const conversationIds = [...new Set(((tagged.data ?? []) as { conversation_id: string }[]).map((m) => m.conversation_id))];
    const any = [`display_name.ilike.%${q}%`];
    if (phone) any.push(`phone.ilike.%${phone}%`);
    if (customerIds.length) any.push(`customer_id.in.(${customerIds.join(',')})`);
    if (conversationIds.length) any.push(`id.in.(${conversationIds.join(',')})`);
    query = query.or(any.join(','));
  }
  const { data, count, error } = await query
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .range((opts.page - 1) * opts.pageSize, opts.page * opts.pageSize - 1);
  return { rows: (data ?? []) as unknown as ConversationRow[], total: count ?? 0, error };
}

export async function getConversation(db: SupabaseClient, id: string): Promise<ConversationRow | null> {
  const { data } = await db.from('wa_conversations').select(COLS).eq('id', id).maybeSingle();
  return (data as unknown as ConversationRow | null) ?? null;
}

/** All conversations of one customer (they may write from a second number). */
export async function conversationsOf(db: SupabaseClient, customerId: string, phones: string[]): Promise<ConversationRow[]> {
  const list = phones.filter((p) => /^\d{8,15}$/.test(p));
  const any = [`customer_id.eq.${customerId}`, ...(list.length ? [`phone.in.(${list.join(',')})`] : [])];
  const { data } = await db.from('wa_conversations').select(COLS).or(any.join(','));
  return (data ?? []) as unknown as ConversationRow[];
}

export type ThreadMessage = Message & { orders: { order_number: string } | null };
const HISTORY = 300;

/** The latest messages, oldest first. */
export async function getMessages(db: SupabaseClient, conversationIds: string[]): Promise<{ messages: ThreadMessage[]; more: boolean; error: unknown }> {
  if (!conversationIds.length) return { messages: [], more: false, error: null };
  const { data, error, count } = await db
    .from('wa_messages')
    .select('*, orders(order_number)', { count: 'exact' })
    .in('conversation_id', conversationIds)
    .order('sent_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(HISTORY);
  return { messages: ((data ?? []) as unknown as ThreadMessage[]).reverse(), more: (count ?? 0) > HISTORY, error };
}

export type ChatOrder = TemplateOrder & { id: string; order_status: string };

export async function ordersOf(db: SupabaseClient, customerId: string | null): Promise<ChatOrder[]> {
  if (!customerId) return [];
  const { data } = await db
    .from('orders')
    .select('id,order_number,order_type,order_status,shipping_offer_type,customer_total_amount,deposit_amount,deposit_required,shipping_customer_paid_amount,bosta_tracking,order_items(quantity,products(product_name,variant_name)),shipments(tracking_number,shipment_type)')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(20);
  return ((data ?? []) as any[]).map((o) => ({
    ...o,
    bosta_tracking: o.bosta_tracking ?? (o.shipments ?? []).find((s: any) => s.tracking_number && s.shipment_type !== 'return_to_sender')?.tracking_number ?? null,
    items: (o.order_items ?? []).map((i: any) => ({ name: [i.products?.product_name, i.products?.variant_name].filter(Boolean).join(' - '), quantity: Number(i.quantity) })),
  }));
}

export async function getTemplates(db: SupabaseClient, activeOnly = true): Promise<Template[]> {
  let q = db.from('wa_templates').select('id,title,body,provider_name,language,active,position').order('position').order('title');
  if (activeOnly) q = q.eq('active', true);
  const { data } = await q;
  return (data ?? []) as Template[];
}
