-- Axis Home | Analytics add-ons. Additive only; safe to run more than once.
-- orders.shipped_at already exists (migration 07) and keeps its own logic.
begin;
alter table public.orders
  add column if not exists source text,
  add column if not exists created_by uuid references auth.users(id) on delete set null,
  add column if not exists scheduled_at date,
  add column if not exists confirmed_at timestamptz,
  add column if not exists delivered_at timestamptz,
  add column if not exists returned_at timestamptz,
  add column if not exists return_reason text,
  add column if not exists refunded_amount numeric(12,2) not null default 0;
alter table public.orders drop constraint if exists orders_source_check;
alter table public.orders add constraint orders_source_check check (source in ('store','whatsapp','meta'));
alter table public.orders drop constraint if exists orders_refunded_check;
alter table public.orders add constraint orders_refunded_check check (refunded_amount >= 0);

create table if not exists public.ad_spend (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  amount numeric(12,2) not null check (amount >= 0),
  platform text not null default 'Meta',
  notes text,
  created_at timestamptz not null default now()
);
create index if not exists idx_ad_spend_date on public.ad_spend(date);
create table if not exists public.analytics_settings (
  id boolean primary key default true check (id),
  bonus_per_order numeric(12,2) not null default 0 check (bonus_per_order >= 0)
);
insert into public.analytics_settings (id) values (true) on conflict do nothing;

alter table public.ad_spend enable row level security;
alter table public.analytics_settings enable row level security;
revoke all on public.ad_spend, public.analytics_settings from anon;
grant select, insert, update, delete on public.ad_spend to authenticated;
grant select, update on public.analytics_settings to authenticated;
drop policy if exists ad_read on public.ad_spend;
create policy ad_read on public.ad_spend for select to authenticated using (public.has_any_perm('expenses.view','finance'));
drop policy if exists ad_write on public.ad_spend;
create policy ad_write on public.ad_spend for all to authenticated using (public.has_perm('expenses.edit')) with check (public.has_perm('expenses.edit'));
drop policy if exists as_read on public.analytics_settings;
create policy as_read on public.analytics_settings for select to authenticated using (public.has_any_perm('team','finance'));
drop policy if exists as_write on public.analytics_settings;
create policy as_write on public.analytics_settings for update to authenticated using (public.has_perm('team')) with check (public.has_perm('team'));

-- Backfill stage times from shipments (fills empty values only, keeps updated_at as is).
alter table public.orders disable trigger trg_orders_updated_at;
update public.orders o set
  delivered_at = coalesce(o.delivered_at, case when o.order_status = 'delivered' then s.de end),
  returned_at = coalesce(o.returned_at, case when o.order_status in ('returned','return_to_sender') then s.re end)
from (select order_id, max(delivered_at) de, max(returned_at) re from public.shipments group by order_id) s
where s.order_id = o.id and (o.delivered_at is null or o.returned_at is null);
alter table public.orders enable trigger trg_orders_updated_at;

-- Stamps the creator and stage times, so the existing screens and Bosta code stay untouched.
create or replace function public.trg_orders_stamp_stages()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  else
    if auth.uid() is not null then new.created_by := old.created_by; end if;
    if new.order_status is not distinct from old.order_status then return new; end if;
  end if;
  if new.order_status in ('confirmed','awaiting_payment','preparing') then new.confirmed_at := coalesce(new.confirmed_at, now()); end if;
  if new.order_status = 'delivered' then new.delivered_at := coalesce(new.delivered_at, now()); end if;
  if new.order_status in ('returned','return_to_sender') then new.returned_at := coalesce(new.returned_at, now()); end if;
  return new;
end $$;
drop trigger if exists trg_orders_stamp_stages on public.orders;
create trigger trg_orders_stamp_stages before insert or update on public.orders
for each row execute function public.trg_orders_stamp_stages();
commit;
notify pgrst, 'reload schema';
