-- Axis Home | Bosta integration
--   * integration keys, stored encrypted (the encryption key lives only on the web server)
--   * a local copy of Bosta's cities and districts, linked to our governorates
--   * the customer's Bosta district, and the Bosta shipment created for each order
-- Safe to run more than once.

begin;

-- 1) Integration settings ------------------------------------------------------------------------
create table if not exists public.integration_settings (
  provider text primary key check (provider in ('bosta', 'ai')),
  secret_enc text,                       -- AES-256-GCM ciphertext, never the plain key
  secret_hint text,                      -- last characters, to recognise which key is saved
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.integration_settings enable row level security;
revoke all on public.integration_settings from anon;
grant select, insert, update, delete on public.integration_settings to authenticated;

-- Only an admin ('team') writes. Staff who send shipments or edit addresses read it to use the service.
drop policy if exists staff_select on public.integration_settings;
create policy staff_select on public.integration_settings for select to authenticated
  using ((select public.has_any_perm('team', 'orders.edit', 'shipments.edit', 'customers.edit')));
drop policy if exists staff_insert on public.integration_settings;
create policy staff_insert on public.integration_settings for insert to authenticated
  with check ((select public.has_perm('team')));
drop policy if exists staff_update on public.integration_settings;
create policy staff_update on public.integration_settings for update to authenticated
  using ((select public.has_perm('team'))) with check ((select public.has_perm('team')));
drop policy if exists staff_delete on public.integration_settings;
create policy staff_delete on public.integration_settings for delete to authenticated
  using ((select public.has_perm('team')));

-- 2) Bosta cities and districts ------------------------------------------------------------------
create table if not exists public.bosta_cities (
  id text primary key,
  name text not null,
  name_ar text,
  governorate_id bigint references public.governorates(id) on delete set null,
  updated_at timestamptz not null default now()
);
create table if not exists public.bosta_districts (
  id text primary key,
  city_id text not null references public.bosta_cities(id) on delete cascade,
  zone_id text,
  zone_name text,
  zone_name_ar text,
  name text not null,
  name_ar text,
  drop_off boolean not null default true,   -- Bosta delivers there
  updated_at timestamptz not null default now()
);
create index if not exists idx_bosta_districts_city on public.bosta_districts(city_id);
create index if not exists idx_bosta_cities_gov on public.bosta_cities(governorate_id);

do $$
declare
  t text;
begin
  foreach t in array array['bosta_cities', 'bosta_districts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists staff_select on public.%I', t);
    execute format('create policy staff_select on public.%I for select to authenticated using ((select public.is_staff()))', t);
    execute format('drop policy if exists staff_insert on public.%I', t);
    execute format('create policy staff_insert on public.%I for insert to authenticated with check ((select public.has_perm(''team'')))', t);
    execute format('drop policy if exists staff_update on public.%I', t);
    execute format('create policy staff_update on public.%I for update to authenticated using ((select public.has_perm(''team''))) with check ((select public.has_perm(''team'')))', t);
    execute format('drop policy if exists staff_delete on public.%I', t);
    execute format('create policy staff_delete on public.%I for delete to authenticated using ((select public.has_perm(''team'')))', t);
  end loop;
end $$;

-- 3) Customer district, and the Bosta shipment of an order ---------------------------------------
alter table public.customers add column if not exists bosta_district_id text references public.bosta_districts(id) on delete set null;

alter table public.orders add column if not exists bosta_state text;          -- null | sending | sent | unknown
alter table public.orders add column if not exists bosta_delivery_id text;
alter table public.orders add column if not exists bosta_tracking text;
alter table public.orders add column if not exists bosta_claimed_at timestamptz;
alter table public.orders add column if not exists bosta_sent_at timestamptz;
alter table public.orders drop constraint if exists orders_bosta_state_check;
alter table public.orders add constraint orders_bosta_state_check check (bosta_state in ('sending', 'sent', 'unknown'));

-- Same rule as before for shipments-only users; and nobody edits the bosta_* columns by hand,
-- they change only through the three functions below (which prevents sending an order twice).
create or replace function public.trg_orders_guard_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.bosta_state := null;
    new.bosta_delivery_id := null;
    new.bosta_tracking := null;
    new.bosta_claimed_at := null;
    new.bosta_sent_at := null;
    return new;
  end if;
  if (new.bosta_state, new.bosta_delivery_id, new.bosta_tracking, new.bosta_claimed_at, new.bosta_sent_at)
     is distinct from (old.bosta_state, old.bosta_delivery_id, old.bosta_tracking, old.bosta_claimed_at, old.bosta_sent_at) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not public.has_perm('orders.edit')
     and (to_jsonb(new) - array['order_status', 'follow_up_date', 'updated_at'])
         is distinct from (to_jsonb(old) - array['order_status', 'follow_up_date', 'updated_at']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_guard_columns on public.orders;
create trigger trg_orders_guard_columns before insert or update on public.orders
for each row execute function public.trg_orders_guard_columns();

-- Reserve an order before calling Bosta. False = not ready, already sent, or being sent by someone else.
create or replace function public.bosta_claim(p_order uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_perm('orders.edit', 'shipments.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.orders set bosta_state = 'sending', bosta_claimed_at = now()
   where id = p_order and bosta_state is null
     and order_status in ('confirmed', 'preparing') and order_type in ('normal', 'exchange');
  return found;
end;
$$;

-- Record what Bosta answered. 'sent' also moves the order to "preparing" in the same transaction.
--   'failed'  = Bosta refused, nothing was created, the order can be sent again
--   'unknown' = no clear answer; blocked until someone checks the Bosta dashboard
create or replace function public.bosta_finish(p_order uuid, p_result text, p_delivery text default null, p_tracking text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_perm('orders.edit', 'shipments.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_result = 'sent' then
    update public.orders
       set bosta_state = 'sent', bosta_delivery_id = p_delivery, bosta_tracking = p_tracking, bosta_sent_at = now(),
           order_status = case when order_status = 'confirmed' then 'preparing' else order_status end
     where id = p_order and bosta_state in ('sending', 'unknown');
  elsif p_result = 'failed' then
    update public.orders set bosta_state = null, bosta_claimed_at = null where id = p_order and bosta_state = 'sending';
  elsif p_result = 'unknown' then
    update public.orders set bosta_state = 'unknown' where id = p_order and bosta_state = 'sending';
  else
    raise exception 'bad result';
  end if;
end;
$$;

-- Allow sending again. After a successful send this needs the delete permission
-- (it does NOT cancel the shipment inside Bosta).
create or replace function public.bosta_reset(p_order uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state text;
  v_claimed timestamptz;
begin
  if not public.has_any_perm('orders.edit', 'shipments.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select bosta_state, bosta_claimed_at into v_state, v_claimed from public.orders where id = p_order for update;
  if v_state is null then
    return false;
  end if;
  if v_state = 'sent' and not public.has_perm('delete') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_state = 'sending' and v_claimed > now() - interval '2 minutes' then
    return false;   -- still in progress
  end if;
  update public.orders
     set bosta_state = null, bosta_delivery_id = null, bosta_tracking = null, bosta_claimed_at = null, bosta_sent_at = null
   where id = p_order;
  return true;
end;
$$;

revoke execute on function public.bosta_claim(uuid), public.bosta_finish(uuid, text, text, text), public.bosta_reset(uuid) from public, anon;
grant execute on function public.bosta_claim(uuid), public.bosta_finish(uuid, text, text, text), public.bosta_reset(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';
