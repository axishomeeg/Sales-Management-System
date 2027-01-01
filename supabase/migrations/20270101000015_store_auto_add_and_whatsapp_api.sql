-- Axis Home | store orders added by themselves, and the WhatsApp API connection
--   * a complete store order becomes a system order while the system is open; doubtful ones wait for a person
--   * the store's own order number stays on the order and can be searched
--   * the WhatsApp API keys have a place; sending stays off until the manager switches it on
-- Additive only; safe to run more than once. Nothing here talks to any outside service.

begin;

-- 1) The store's order number on the order ---------------------------------------------------------
alter table public.orders add column if not exists store_ref text;        -- the number people quote
alter table public.orders add column if not exists store_order_id text;   -- the store's full id
create index if not exists idx_orders_store_ref on public.orders(store_ref) where store_ref is not null;

-- Written when a store order is linked to its order, whichever screen or job linked it.
create or replace function public.trg_inbound_store_ref()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.order_id is not null then
    update public.orders
       set store_ref = coalesce(nullif(new.external_number, ''), new.external_id), store_order_id = new.external_id
     where id = new.order_id
       and (store_ref, store_order_id) is distinct from (coalesce(nullif(new.external_number, ''), new.external_id), new.external_id);
  end if;
  return null;
end;
$$;
revoke execute on function public.trg_inbound_store_ref() from public, anon, authenticated;

drop trigger if exists inbound_store_ref on public.inbound_orders;
create trigger inbound_store_ref after insert or update of order_id on public.inbound_orders
  for each row execute function public.trg_inbound_store_ref();

-- Store orders added before this update.
update public.orders o
   set store_ref = coalesce(nullif(i.external_number, ''), i.external_id), store_order_id = i.external_id
  from public.inbound_orders i
 where i.order_id = o.id and o.store_ref is null;

-- 2) Adding by itself -------------------------------------------------------------------------------
alter table public.sales_channels add column if not exists auto_add boolean not null default true;

-- Which stores have it on, for the people who may add orders (the connections themselves are for the manager).
create or replace function public.store_auto_providers()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select case when public.has_perm('orders.edit')
    then coalesce((select array_agg(provider order by provider) from public.sales_channels where auto_add), '{}')
    else '{}' end
$$;
revoke execute on function public.store_auto_providers() from public, anon;
grant execute on function public.store_auto_providers() to authenticated;

-- 3) WhatsApp API ------------------------------------------------------------------------------------
alter table public.message_channels add column if not exists api_vendor text not null default 'meta';
alter table public.message_channels add column if not exists phone_number_id text;
alter table public.message_channels add column if not exists api_token_enc text;   -- encrypted by the web server
alter table public.message_channels add column if not exists api_token_hint text;
alter table public.message_channels add column if not exists send_enabled boolean not null default false;
alter table public.message_channels drop constraint if exists message_channels_api_vendor_check;
alter table public.message_channels add constraint message_channels_api_vendor_check check (api_vendor in ('meta', '360dialog'));

-- What the web server needs to send and to fetch attachments. The key is useless without the server's own master key.
create or replace function public.wa_api_config()
returns table (vendor text, phone_number_id text, token_enc text, send_enabled boolean)
language sql
stable
security definer
set search_path = public
as $$
  select c.api_vendor, c.phone_number_id, c.api_token_enc, c.send_enabled
    from public.message_channels c
   where c.provider = 'whatsapp' and c.api_token_enc is not null
     and public.has_any_perm('orders.view', 'customers.view', 'team')
$$;
revoke execute on function public.wa_api_config() from public, anon;
grant execute on function public.wa_api_config() to authenticated;

notify pgrst, 'reload schema';

commit;
