-- Axis Home | Ads as expenses, AWB scan log, and online stores (Shopify / EasyOrders)
-- Additive only; safe to run more than once.
begin;

-- 1) Ad money is recorded once, in Expenses -------------------------------------------------------
alter table public.expense_categories add column if not exists is_ads boolean not null default false;
update public.expense_categories set is_ads = true
 where name ~ '(إ|ا)علان' and not exists (select 1 from public.expense_categories where is_ads);
insert into public.expense_categories (name, is_ads)
select 'إعلانات وتسويق', true where not exists (select 1 from public.expense_categories where is_ads)
on conflict (name) do update set is_ads = true;

alter table public.expenses add column if not exists ad_platform text;
alter table public.ad_spend add column if not exists migrated_at timestamptz;

-- Whatever was typed in the old ads form moves to Expenses, once.
insert into public.expenses (expense_date, category_id, description, amount, ad_platform, notes, created_at)
select a.date, (select id from public.expense_categories where is_ads order by id limit 1),
       'إعلانات ' || a.platform, a.amount, a.platform, a.notes, a.created_at
  from public.ad_spend a
 where a.migrated_at is null;
update public.ad_spend set migrated_at = now() where migrated_at is null;
-- the old table stays as a record; nobody writes to it any more
revoke insert, update, delete on public.ad_spend from authenticated;

-- 2) Every scanned parcel: what, when and who -----------------------------------------------------
create table if not exists public.scan_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete set null,
  order_number text not null,
  action text not null check (action in ('ship', 'return')),
  status_to text not null,
  code text,
  user_id uuid references auth.users(id) on delete set null,
  user_name text,
  scanned_at timestamptz not null default now()
);
create index if not exists idx_scan_events_time on public.scan_events(scanned_at);
create index if not exists idx_scan_events_order on public.scan_events(order_id);

-- Who and when come from the database, not from the browser.
create or replace function public.trg_scan_events_stamp()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
    new.user_name := (select coalesce(nullif(btrim(s.full_name), ''), s.email) from public.staff_members s where s.user_id = auth.uid());
    new.scanned_at := now();
    new.order_number := coalesce((select o.order_number from public.orders o where o.id = new.order_id), new.order_number);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_scan_events_stamp on public.scan_events;
create trigger trg_scan_events_stamp before insert on public.scan_events
for each row execute function public.trg_scan_events_stamp();
revoke execute on function public.trg_scan_events_stamp() from public, anon;

alter table public.scan_events enable row level security;
revoke all on public.scan_events from anon, authenticated;
grant select, insert on public.scan_events to authenticated;   -- a log: no edits, no deletes
drop policy if exists scan_read on public.scan_events;
create policy scan_read on public.scan_events for select to authenticated
  using ((select public.has_any_perm('orders.view', 'shipments.view')));
drop policy if exists scan_write on public.scan_events;
create policy scan_write on public.scan_events for insert to authenticated
  with check (
    (select public.has_any_perm('orders.edit', 'shipments.edit'))
    and user_id = auth.uid()
    and exists (select 1 from public.orders o where o.id = order_id and o.order_status = status_to)
  );

-- 3) Online stores --------------------------------------------------------------------------------
-- The store calls a secret address. Its orders wait in an inbox until a staff member adds them.
create table if not exists public.sales_channels (
  provider text primary key check (provider in ('shopify', 'easyorders')),
  enabled boolean not null default true,
  token_hash text not null,      -- the secret part of the webhook address
  token_enc text not null,       -- the same, encrypted by the web server (to show the address again)
  key_hash text not null,        -- proof that the caller is our own web server
  secret_enc text,               -- the store's signing secret, encrypted by the web server
  secret_hint text,
  last_received_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.sales_channels enable row level security;
revoke all on public.sales_channels from anon, authenticated;
grant select, insert, update, delete on public.sales_channels to authenticated;
drop policy if exists channels_admin on public.sales_channels;
create policy channels_admin on public.sales_channels for all to authenticated
  using ((select public.has_perm('team'))) with check ((select public.has_perm('team')));

create table if not exists public.inbound_orders (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('shopify', 'easyorders')),
  external_id text not null,
  external_number text,
  status text not null default 'pending' check (status in ('pending', 'imported', 'ignored')),
  full_name text,
  phone text,
  governorate text,
  city text,
  address text,
  note text,
  items jsonb not null default '[]'::jsonb,
  total numeric(12,2),
  shipping numeric(12,2),
  discount numeric(12,2),
  paid boolean not null default false,
  error text,                    -- why it could not be added automatically
  order_id uuid references public.orders(id) on delete set null,
  received_at timestamptz not null default now(),
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  unique (provider, external_id)
);
create index if not exists idx_inbound_status on public.inbound_orders(status, received_at desc);
alter table public.inbound_orders enable row level security;
revoke all on public.inbound_orders from anon, authenticated;
grant select, update on public.inbound_orders to authenticated;   -- rows are created by channel_receive only
drop policy if exists inbound_read on public.inbound_orders;
create policy inbound_read on public.inbound_orders for select to authenticated
  using ((select public.has_perm('orders.view')));
drop policy if exists inbound_update on public.inbound_orders;
create policy inbound_update on public.inbound_orders for update to authenticated
  using ((select public.has_perm('orders.edit'))) with check ((select public.has_perm('orders.edit')));

-- The store's signing secret (still encrypted), only for someone who knows the webhook address.
create or replace function public.channel_secret(p_provider text, p_token text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select secret_enc from public.sales_channels
   where provider = p_provider and enabled
     and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
$$;
revoke execute on function public.channel_secret(text, text) from public;
grant execute on function public.channel_secret(text, text) to anon, authenticated;

create or replace function public.channel_receive(p_provider text, p_token text, p_key text, p_order jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not exists (
    select 1 from public.sales_channels
     where provider = p_provider and enabled
       and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       and key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
  ) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if coalesce(p_order->>'external_id', '') = '' or pg_column_size(p_order) > 100000 then
    raise exception 'bad order';
  end if;
  if (select count(*) from public.inbound_orders where status = 'pending') >= 5000 then
    raise exception 'inbox full';
  end if;
  insert into public.inbound_orders (provider, external_id, external_number, full_name, phone, governorate, city, address, note,
                                     items, total, shipping, discount, paid)
  values (p_provider, left(p_order->>'external_id', 100), left(p_order->>'external_number', 60),
          left(p_order->>'full_name', 120), left(p_order->>'phone', 30), left(p_order->>'governorate', 80),
          left(p_order->>'city', 120), left(p_order->>'address', 500), left(p_order->>'note', 500),
          coalesce(p_order->'items', '[]'::jsonb), (p_order->>'total')::numeric, (p_order->>'shipping')::numeric,
          (p_order->>'discount')::numeric, coalesce((p_order->>'paid')::boolean, false))
  on conflict (provider, external_id) do nothing
  returning id into v_id;
  update public.sales_channels set last_received_at = now() where provider = p_provider;
  return case when v_id is null then 'duplicate' else 'stored' end;
end;
$$;
revoke execute on function public.channel_receive(text, text, text, jsonb) from public;
grant execute on function public.channel_receive(text, text, text, jsonb) to anon, authenticated;

commit;

notify pgrst, 'reload schema';
