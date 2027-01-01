-- Axis Home | WhatsApp conversations
--   * works with no connection at all: staff record messages, or compose them from a template and open WhatsApp
--   * a conversation belongs to a phone number; a message can be tied to one of its orders
--   * webhooks (WhatsApp, EasyConfirm, any provider) add messages later without new screens; all are off until switched on
--   * the text of a message that was never given to the system is marked unavailable, never guessed
-- Additive only; safe to run more than once. Nothing here talks to any outside service.

begin;

-- 1) Tables ---------------------------------------------------------------------------------------
create table if not exists public.wa_conversations (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^[0-9]{8,15}$'),
  customer_id uuid references public.customers(id) on delete set null,
  display_name text,
  last_message_at timestamptz,
  last_preview text,
  last_direction text,
  last_inbound_at timestamptz,
  unread_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_wa_conv_last on public.wa_conversations(last_message_at desc nulls last);
create index if not exists idx_wa_conv_customer on public.wa_conversations(customer_id);

create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.wa_conversations(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  direction text not null check (direction in ('in', 'out', 'internal')),
  kind text not null default 'text'
    check (kind in ('text', 'template', 'image', 'document', 'audio', 'video', 'sticker', 'location', 'contact', 'button', 'note', 'event', 'other')),
  body text,
  content_known boolean not null default true,
  template_name text,
  template_language text,
  variables jsonb,
  media_id text,
  media_mime text,
  media_name text,
  status text check (status in ('received', 'logged', 'queued', 'sent', 'delivered', 'read', 'failed')),
  error text,
  source text not null check (source in ('manual', 'system', 'whatsapp', 'business_app', 'easyconfirm', 'generic')),
  provider_message_id text,   -- WhatsApp's id (wamid): one message is stored once, whoever reports it
  external_ref text,          -- the sending service's own id
  sent_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  user_id uuid references auth.users(id) on delete set null,
  user_name text
);
create index if not exists idx_wa_msg_conv on public.wa_messages(conversation_id, sent_at);
create index if not exists idx_wa_msg_order on public.wa_messages(order_id);
create unique index if not exists uq_wa_msg_provider on public.wa_messages(provider_message_id) where provider_message_id is not null;
create index if not exists idx_wa_msg_ref on public.wa_messages(external_ref) where external_ref is not null;

create table if not exists public.wa_message_history (
  id bigint generated always as identity primary key,
  message_id uuid not null references public.wa_messages(id) on delete cascade,
  status text not null,
  happened_at timestamptz not null,
  error text,
  unique (message_id, status)
);

create table if not exists public.wa_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null unique check (length(btrim(title)) > 0 and length(title) <= 80),
  body text not null check (length(btrim(body)) > 0 and length(body) <= 1500),
  provider_name text,          -- the approved template's name at WhatsApp / EasyConfirm, for sending later
  language text not null default 'ar',
  active boolean not null default true,
  position int not null default 0,
  updated_at timestamptz not null default now()
);

-- Separate from the store connections, and each provider on its own: switching one off touches nothing else.
create table if not exists public.message_channels (
  provider text primary key check (provider in ('whatsapp', 'easyconfirm', 'generic')),
  enabled boolean not null default false,
  token_hash text not null,      -- the secret part of the webhook address
  token_enc text not null,       -- the same, encrypted by the web server (to show the address again)
  key_hash text not null,        -- proof that the caller is our own web server
  secret_enc text,               -- the provider's signing secret, encrypted by the web server
  secret_hint text,
  last_received_at timestamptz,
  updated_at timestamptz not null default now()
);

-- What arrived, for checking a new connection. Only the last 100 per provider are kept.
create table if not exists public.wa_webhook_log (
  id bigint generated always as identity primary key,
  provider text not null,
  received_at timestamptz not null default clock_timestamp(),
  result jsonb,
  payload jsonb
);

-- 2) Who may see and change -----------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['wa_conversations', 'wa_messages', 'wa_message_history', 'wa_templates', 'message_channels', 'wa_webhook_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Messages change only through the functions below.
grant select on public.wa_conversations, public.wa_messages, public.wa_message_history, public.wa_webhook_log to authenticated;
grant select, insert, update, delete on public.wa_templates, public.message_channels to authenticated;

drop policy if exists wa_conv_read on public.wa_conversations;
create policy wa_conv_read on public.wa_conversations for select to authenticated
  using ((select public.has_any_perm('orders.view', 'customers.view')));
drop policy if exists wa_msg_read on public.wa_messages;
create policy wa_msg_read on public.wa_messages for select to authenticated
  using ((select public.has_any_perm('orders.view', 'customers.view')));
drop policy if exists wa_hist_read on public.wa_message_history;
create policy wa_hist_read on public.wa_message_history for select to authenticated
  using ((select public.has_any_perm('orders.view', 'customers.view')));
drop policy if exists wa_tpl_read on public.wa_templates;
create policy wa_tpl_read on public.wa_templates for select to authenticated
  using ((select public.has_any_perm('orders.view', 'customers.view', 'team')));
drop policy if exists wa_tpl_write on public.wa_templates;
create policy wa_tpl_write on public.wa_templates for all to authenticated
  using ((select public.has_perm('team'))) with check ((select public.has_perm('team')));
drop policy if exists wa_channels_admin on public.message_channels;
create policy wa_channels_admin on public.message_channels for all to authenticated
  using ((select public.has_perm('team'))) with check ((select public.has_perm('team')));
drop policy if exists wa_log_admin on public.wa_webhook_log;
create policy wa_log_admin on public.wa_webhook_log for select to authenticated
  using ((select public.has_perm('team')));

-- 3) Internal helpers (no one calls these through the API) ----------------------------------------
-- The same rule as normalizePhone() in the app: 01XXXXXXXXX for Egyptian mobiles.
create or replace function public.wa_phone(p text)
returns text
language sql
immutable
as $$
  select case
           when d like '0020%' then '0' || substr(d, 5)
           when d like '20%' and length(d) = 12 then '0' || substr(d, 3)
           when length(d) = 10 and d like '1%' then '0' || d
           else d
         end
    from (select regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g') as d) x
$$;

create or replace function public.wa_status_rank(p text)
returns int
language sql
immutable
as $$
  select case p when 'logged' then 0 when 'queued' then 1 when 'sent' then 2 when 'failed' then 3
                when 'delivered' then 4 when 'read' then 5 else -1 end
$$;

create or replace function public.wa_conversation_for(p_phone text, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := public.wa_phone(p_phone);
  v_customer uuid;
  v_id uuid;
begin
  if v_phone !~ '^[0-9]{8,15}$' then
    raise exception 'رقم الموبايل غير صحيح' using errcode = 'P0001';
  end if;
  select id into v_customer from public.customers
   where primary_phone = v_phone or secondary_phone = v_phone
   order by (primary_phone = v_phone) desc limit 1;
  if v_customer is null then
    select customer_id into v_customer from public.customer_phones where phone = v_phone limit 1;
  end if;
  insert into public.wa_conversations (phone, customer_id, display_name)
  values (v_phone, v_customer, nullif(btrim(left(p_name, 120)), ''))
  on conflict (phone) do update
     set customer_id = coalesce(public.wa_conversations.customer_id, excluded.customer_id),
         display_name = coalesce(excluded.display_name, public.wa_conversations.display_name)
  returning id into v_id;
  return v_id;
end;
$$;

-- A customer added after the first message still gets the conversation.
create or replace function public.trg_customers_link_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.wa_conversations set customer_id = new.id
   where customer_id is null and phone in (new.primary_phone, coalesce(new.secondary_phone, new.primary_phone));
  return new;
end;
$$;
drop trigger if exists trg_customers_link_conversation on public.customers;
create trigger trg_customers_link_conversation after insert or update of primary_phone, secondary_phone on public.customers
for each row execute function public.trg_customers_link_conversation();

-- The order a store or EasyConfirm reference means, only when it is this customer's order.
create or replace function public.wa_find_order(p_ref text, p_phone text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  with found as (
    select i.order_id as id, 1 as rank from public.inbound_orders i
     where i.order_id is not null and (i.external_id = p_ref or i.external_number = p_ref)
    union all
    select o.id, 2 from public.orders o where o.order_number = p_ref
  )
  select f.id from found f
    join public.orders o on o.id = f.id
    join public.customers c on c.id = o.customer_id
   where coalesce(p_ref, '') <> '' and public.wa_phone(p_phone) in (public.wa_phone(c.primary_phone), public.wa_phone(c.secondary_phone))
   order by f.rank limit 1
$$;

create or replace function public.wa_set_status(p_message uuid, p_status text, p_at timestamptz, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.wa_status_rank(p_status) < 0 then return; end if;
  insert into public.wa_message_history (message_id, status, happened_at, error)
  values (p_message, p_status, coalesce(p_at, clock_timestamp()), left(p_error, 300))
  on conflict (message_id, status) do nothing;
  -- Reports can arrive out of order: the shown state only moves forward.
  update public.wa_messages
     set status = p_status, error = case when p_status = 'failed' then left(p_error, 300) end
   where id = p_message and direction = 'out' and public.wa_status_rank(p_status) > public.wa_status_rank(status);
end;
$$;

create or replace function public.wa_touch(p_conversation uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.wa_conversations c
     set (last_message_at, last_preview, last_direction) = (
           select m.sent_at,
                  left(coalesce(m.body, case m.kind when 'image' then 'صورة' when 'audio' then 'رسالة صوتية' when 'video' then 'فيديو'
                                                    when 'document' then 'ملف' when 'template' then 'رسالة قالب (النص غير متاح)' else 'رسالة (النص غير متاح)' end), 120),
                  m.direction
             from public.wa_messages m where m.conversation_id = c.id order by m.sent_at desc, m.created_at desc limit 1),
         last_inbound_at = (select max(m.sent_at) from public.wa_messages m where m.conversation_id = c.id and m.direction = 'in')
   where c.id = p_conversation
$$;

create or replace function public.wa_add(p_conversation uuid, p jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_status text := nullif(p->>'status', '');
begin
  insert into public.wa_messages (conversation_id, order_id, direction, kind, body, content_known, template_name, template_language, variables,
                                  media_id, media_mime, media_name, status, error, source, provider_message_id, external_ref, sent_at, user_id, user_name)
  values (p_conversation, (p->>'order_id')::uuid, p->>'direction', coalesce(nullif(p->>'kind', ''), 'text'),
          nullif(left(p->>'body', 4000), ''), coalesce((p->>'content_known')::boolean, true),
          left(p->>'template_name', 120), left(p->>'template_language', 12), nullif(p->'variables', 'null'::jsonb),
          left(p->>'media_id', 200), left(p->>'media_mime', 100), left(p->>'media_name', 200),
          v_status, left(p->>'error', 300), p->>'source',
          nullif(left(p->>'provider_message_id', 200), ''), nullif(left(p->>'external_ref', 200), ''),
          -- a time from outside is trusted only when it is not in the future
          least(coalesce((p->>'sent_at')::timestamptz, clock_timestamp()), clock_timestamp()),
          (p->>'user_id')::uuid, p->>'user_name')
  returning id into v_id;
  if v_status is not null and v_status <> 'received' then
    insert into public.wa_message_history (message_id, status, happened_at, error)
    select v_id, v_status, m.sent_at, m.error from public.wa_messages m where m.id = v_id;
  end if;
  perform public.wa_touch(p_conversation);
  return v_id;
end;
$$;

revoke execute on function public.wa_conversation_for(text, text), public.trg_customers_link_conversation(), public.wa_find_order(text, text),
  public.wa_set_status(uuid, text, timestamptz, text), public.wa_touch(uuid), public.wa_add(uuid, jsonb) from public, anon, authenticated;

-- 4) What staff can do ----------------------------------------------------------------------------
create or replace function public.wa_require_edit()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_any_perm('orders.edit', 'customers.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.wa_open(p_phone text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.wa_require_edit();
  return public.wa_conversation_for(p_phone);
end;
$$;

-- p_mode: 'record' = it already happened; 'whatsapp' = composed here and opened in WhatsApp;
--         'queue' = about to be sent by a connected service (the result comes with wa_send_result).
create or replace function public.wa_log_message(
  p_phone text,
  p_direction text,
  p_body text,
  p_order uuid default null,
  p_template uuid default null,
  p_variables jsonb default null,
  p_mode text default 'record'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_tpl public.wa_templates;
  v_conv uuid;
begin
  perform public.wa_require_edit();
  if p_direction is null or p_direction not in ('in', 'out', 'internal') then raise exception 'نوع الرسالة غير صحيح' using errcode = 'P0001'; end if;
  if p_mode is null or p_mode not in ('record', 'whatsapp', 'queue') or (p_mode <> 'record' and p_direction <> 'out') then
    raise exception 'طريقة التسجيل غير صحيحة' using errcode = 'P0001';
  end if;
  if v_body = '' then raise exception 'اكتب نص الرسالة' using errcode = 'P0001'; end if;
  if length(v_body) > 4000 then raise exception 'النص أطول من المسموح' using errcode = 'P0001'; end if;
  if p_order is not null and not exists (select 1 from public.orders where id = p_order) then
    raise exception 'الطلب غير موجود' using errcode = 'P0001';
  end if;
  if p_template is not null then
    select * into v_tpl from public.wa_templates where id = p_template;
  end if;
  v_conv := public.wa_conversation_for(p_phone);
  return public.wa_add(v_conv, jsonb_build_object(
    'order_id', p_order,
    'direction', p_direction,
    'kind', case when p_direction = 'internal' then 'note' when v_tpl.id is not null then 'template' else 'text' end,
    'body', v_body,
    'template_name', case when v_tpl.id is not null then coalesce(nullif(v_tpl.provider_name, ''), v_tpl.title) end,
    'template_language', case when v_tpl.id is not null then v_tpl.language end,
    'variables', case when v_tpl.id is not null then p_variables end,
    'status', case when p_direction = 'in' then 'received' when p_direction = 'out' then case p_mode when 'queue' then 'queued' else 'logged' end end,
    'source', case when p_mode = 'record' then 'manual' else 'system' end,
    'user_id', auth.uid(),
    'user_name', public.staff_name()));
end;
$$;

-- The answer of the sending service for a message queued above.
create or replace function public.wa_send_result(p_message uuid, p_ref text, p_wamid text, p_error text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_early public.wa_messages;
  h record;
begin
  perform public.wa_require_edit();
  if not exists (select 1 from public.wa_messages where id = p_message and status = 'queued') then
    raise exception 'الرسالة مش في انتظار الإرسال' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_error), '') <> '' then
    perform public.wa_set_status(p_message, 'failed', clock_timestamp(), p_error);
    return;
  end if;
  -- A status report can beat this answer; take over what it left.
  select * into v_early from public.wa_messages
   where id <> p_message and not content_known and direction = 'out'
     and ((p_wamid is not null and provider_message_id = p_wamid) or (p_ref is not null and external_ref = p_ref))
   limit 1;
  perform public.wa_set_status(p_message, 'sent', clock_timestamp(), null);
  if v_early.id is not null then
    for h in select status, happened_at, error from public.wa_message_history where message_id = v_early.id order by happened_at loop
      perform public.wa_set_status(p_message, h.status, h.happened_at, h.error);
    end loop;
    delete from public.wa_messages where id = v_early.id;
  end if;
  update public.wa_messages set external_ref = nullif(left(p_ref, 200), ''), provider_message_id = nullif(left(p_wamid, 200), '') where id = p_message;
end;
$$;

create or replace function public.wa_mark_read(p_conversation uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.wa_require_edit();
  update public.wa_conversations set unread_count = 0 where id = p_conversation and unread_count <> 0;
end;
$$;

create or replace function public.wa_link_order(p_message uuid, p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.wa_require_edit();
  -- only an order of the person in this conversation
  if p_order is not null and not exists (
    select 1 from public.wa_messages m
      join public.wa_conversations v on v.id = m.conversation_id
      join public.orders o on o.id = p_order
      join public.customers c on c.id = o.customer_id
     where m.id = p_message and (c.id = v.customer_id or v.phone in (c.primary_phone, c.secondary_phone))
  ) then
    raise exception 'الطلب ده مش لنفس العميل' using errcode = 'P0001';
  end if;
  update public.wa_messages set order_id = p_order where id = p_message;
end;
$$;

-- Only something a person typed can be removed (a mistake). What a service reported stays.
create or replace function public.wa_remove_message(p_message uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_conv uuid;
begin
  perform public.wa_require_edit();
  if not public.has_perm('delete') then raise exception 'not authorized' using errcode = '42501'; end if;
  delete from public.wa_messages where id = p_message and source in ('manual', 'system') and provider_message_id is null and external_ref is null
  returning conversation_id into v_conv;
  if v_conv is null then raise exception 'الرسالة دي مينفعش تتمسح' using errcode = 'P0001'; end if;
  perform public.wa_touch(v_conv);
end;
$$;

revoke execute on function public.wa_require_edit(), public.wa_open(text), public.wa_log_message(text, text, text, uuid, uuid, jsonb, text),
  public.wa_send_result(uuid, text, text, text), public.wa_mark_read(uuid), public.wa_link_order(uuid, uuid), public.wa_remove_message(uuid) from public, anon;
grant execute on function public.wa_open(text), public.wa_log_message(text, text, text, uuid, uuid, jsonb, text),
  public.wa_send_result(uuid, text, text, text), public.wa_mark_read(uuid), public.wa_link_order(uuid, uuid), public.wa_remove_message(uuid) to authenticated;

-- Which connections are live, without showing anything about them (channels themselves are for the manager).
create or replace function public.wa_connected()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select case when public.has_any_perm('orders.view', 'customers.view', 'team')
    then coalesce((select array_agg(provider order by provider) from public.message_channels where enabled and secret_enc is not null), '{}')
    else '{}' end
$$;
revoke execute on function public.wa_connected() from public, anon;
grant execute on function public.wa_connected() to authenticated;

-- 5) Webhooks (future connections) ----------------------------------------------------------------
create or replace function public.wa_channel_ok(p_provider text, p_token text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.message_channels
                  where provider = p_provider and enabled and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex'))
$$;

create or replace function public.wa_channel_secret(p_provider text, p_token text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select secret_enc from public.message_channels
   where provider = p_provider and enabled and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;
revoke execute on function public.wa_channel_ok(text, text), public.wa_channel_secret(text, text) from public;
grant execute on function public.wa_channel_ok(text, text), public.wa_channel_secret(text, text) to anon, authenticated;

-- Events already brought to one shape by the web server:
--   {type:'message', direction, phone, name, kind, body, ref, external_ref, at, order_ref, template_name, template_language, media_id, media_mime, media_name, source}
--   {type:'status', ref, external_ref, phone, status, at, error, template_name, template_language}
--   {type:'order', event, order_ref, phone, name, action, order_id_external, reason, at}
create or replace function public.wa_ingest(p_provider text, p_token text, p_key text, p_events jsonb, p_payload jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  e jsonb;
  v_msg public.wa_messages;
  v_conv uuid;
  v_order uuid;
  v_phone text;
  v_ref text;
  v_ext text;
  v_body text;
  v_dir text;
  v_at timestamptz;
  v_new int := 0;
  v_status int := 0;
  v_same int := 0;
  v_bad int := 0;
  v_result jsonb;
  v_source text := p_provider;
begin
  if not exists (
    select 1 from public.message_channels
     where provider = p_provider and enabled
       and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       and key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events) > 500 or pg_column_size(p_events) > 600000 then
    raise exception 'bad events';
  end if;

  for e in select * from jsonb_array_elements(p_events) loop
    -- one bad event must not lose the others
    begin
      v_ref := nullif(e->>'ref', '');
      v_ext := nullif(e->>'external_ref', '');
      v_at := (e->>'at')::timestamptz;
      v_phone := public.wa_phone(e->>'phone');
      v_msg := null;

      if e->>'type' = 'message' then
        v_dir := case when e->>'direction' = 'out' then 'out' else 'in' end;
        v_body := nullif(e->>'body', '');
        if v_ref is not null then select * into v_msg from public.wa_messages where provider_message_id = v_ref; end if;
        if v_msg.id is null and v_ext is not null then select * into v_msg from public.wa_messages where external_ref = v_ext limit 1; end if;
        if v_msg.id is not null then
          -- the same message again; fill the text if we only knew that it existed
          if not v_msg.content_known and v_body is not null then
            update public.wa_messages
               set body = left(v_body, 4000), content_known = true, kind = coalesce(nullif(e->>'kind', ''), kind)
             where id = v_msg.id;
            perform public.wa_touch(v_msg.conversation_id);
          end if;
          v_same := v_same + 1;
        else
          v_conv := public.wa_conversation_for(v_phone, case when v_dir = 'in' then e->>'name' end);
          v_order := public.wa_find_order(e->>'order_ref', v_phone);
          perform public.wa_add(v_conv, e || jsonb_build_object(
            'order_id', v_order, 'direction', v_dir, 'provider_message_id', v_ref, 'external_ref', v_ext, 'sent_at', v_at,
            'status', case when v_dir = 'in' then 'received' else 'sent' end,
            'source', coalesce(nullif(e->>'source', ''), v_source), 'user_id', null, 'user_name', null,
            'content_known', (v_body is not null or e->>'kind' in ('image', 'audio', 'video', 'document', 'sticker', 'location', 'contact'))));
          if v_dir = 'in' then
            update public.wa_conversations set unread_count = unread_count + 1 where id = v_conv;
          end if;
          v_new := v_new + 1;
        end if;

      elsif e->>'type' = 'status' then
        if v_ref is not null then select * into v_msg from public.wa_messages where provider_message_id = v_ref; end if;
        if v_msg.id is null and v_ext is not null then select * into v_msg from public.wa_messages where external_ref = v_ext limit 1; end if;
        if public.wa_status_rank(e->>'status') < 1 or (v_ref is null and v_ext is null) then
          v_bad := v_bad + 1;
          continue;
        end if;
        if v_msg.id is null then
          -- A message we were never given: say so, with what is known.
          v_conv := public.wa_conversation_for(v_phone);
          perform public.wa_add(v_conv, jsonb_build_object(
            'direction', 'out', 'kind', case when coalesce(e->>'template_name', '') <> '' then 'template' else 'other' end,
            'content_known', false, 'template_name', e->>'template_name', 'template_language', e->>'template_language',
            'status', e->>'status', 'error', e->>'error', 'source', v_source,
            'provider_message_id', v_ref, 'external_ref', v_ext, 'sent_at', v_at));
          v_new := v_new + 1;
        else
          perform public.wa_set_status(v_msg.id, e->>'status', v_at, e->>'error');
          -- remember both ids once known
          if v_ref is not null and v_msg.provider_message_id is null then
            update public.wa_messages set provider_message_id = v_ref where id = v_msg.id;
          end if;
          v_status := v_status + 1;
        end if;

      elsif e->>'type' = 'order' then
        -- EasyConfirm order events. They are recorded; the order's status is not changed by them.
        v_ext := 'ec:' || coalesce(e->>'event', '') || ':' || coalesce(e->>'order_id_external', e->>'order_ref', '');
        if exists (select 1 from public.wa_messages where external_ref = v_ext) then
          v_same := v_same + 1;
          continue;
        end if;
        v_conv := public.wa_conversation_for(v_phone, e->>'name');
        v_order := public.wa_find_order(e->>'order_ref', v_phone);
        v_dir := case when e->>'action' in ('approved', 'canceled') then 'in' else 'internal' end;
        v_body := case
          when e->>'action' = 'approved' then 'العميل ضغط «تأكيد الطلب» على رسالة EasyConfirm'
          when e->>'action' = 'canceled' then 'العميل ضغط «إلغاء الطلب» على رسالة EasyConfirm'
          when e->>'event' = 'order.created' then 'EasyConfirm استلم الطلب وهيبعت رسالة التأكيد (نص الرسالة مش متاح للسيستم)'
          when e->>'event' = 'order.confirmed' then 'EasyConfirm: الطلب اتأكد'
          when e->>'event' = 'order.canceled' then 'EasyConfirm: الطلب اتلغى'
          when e->>'event' = 'order.failed' then 'EasyConfirm: رسالة التأكيد ما اتبعتتش' || coalesce(' - ' || left(nullif(e->>'reason', ''), 200), '')
        end;
        if v_body is null then v_bad := v_bad + 1; continue; end if;
        perform public.wa_add(v_conv, jsonb_build_object(
          'order_id', v_order, 'direction', v_dir, 'kind', case when v_dir = 'in' then 'button' else 'event' end,
          'body', v_body, 'status', case when v_dir = 'in' then 'received' end,
          'source', 'easyconfirm', 'external_ref', v_ext, 'sent_at', v_at));
        if v_dir = 'in' then
          update public.wa_conversations set unread_count = unread_count + 1 where id = v_conv;
        end if;
        if v_order is not null and (v_dir = 'in' or e->>'event' = 'order.failed') then
          perform public.write_order_log(v_order, 'note', null, null, null, v_body, 'external');
        end if;
        v_new := v_new + 1;
      else
        v_bad := v_bad + 1;
      end if;
    exception when others then
      v_bad := v_bad + 1;
    end;
  end loop;

  v_result := jsonb_build_object('new', v_new, 'status', v_status, 'repeated', v_same, 'ignored', v_bad);
  update public.message_channels set last_received_at = clock_timestamp() where provider = p_provider;
  insert into public.wa_webhook_log (provider, result, payload)
  values (p_provider, v_result, case when pg_column_size(p_payload) <= 60000 then p_payload end);
  delete from public.wa_webhook_log
   where provider = p_provider
     and id <= (select id from public.wa_webhook_log where provider = p_provider order by id desc offset 100 limit 1);
  return v_result;
end;
$$;
revoke execute on function public.wa_ingest(text, text, text, jsonb, jsonb) from public;
grant execute on function public.wa_ingest(text, text, text, jsonb, jsonb) to anon, authenticated;

-- 6) A few starting templates (edit or switch off in the app) -------------------------------------
insert into public.wa_templates (title, body, position)
select v.title, v.body, v.position from (values
  ('تأكيد الطلب', 'أهلًا {اسم_العميل}، بنأكد مع حضرتك طلبك رقم {رقم_الطلب} من Axis Home: {المنتجات}. الإجمالي {الإجمالي} جنيه. نأكد الطلب؟', 1),
  ('طلب عربون', 'أهلًا {اسم_العميل}، لتأكيد طلبك {رقم_الطلب} من Axis Home مطلوب عربون {العربون_الناقص} جنيه. بعد التحويل ابعتلنا صورة الإيصال من فضلك.', 2),
  ('بيانات الشحنة', 'أهلًا {اسم_العميل}، طلبك {رقم_الطلب} خرج للشحن. رقم التتبع: {رقم_التتبع}. المطلوب عند الاستلام {المتبقي} جنيه.', 3),
  ('متابعة عدم الرد', 'أهلًا {اسم_العميل}، حاولنا نكلم حضرتك بخصوص طلبك {رقم_الطلب}. ابعتلنا الوقت المناسب من فضلك.', 4)
) as v(title, body, position)
where not exists (select 1 from public.wa_templates);

commit;

notify pgrst, 'reload schema';
