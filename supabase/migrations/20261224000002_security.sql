-- Axis Home | Row Level Security + table privileges
-- The base schema enables RLS on operational tables but creates no policies and no grants, so nothing is
-- readable through the API ("permission denied for table ..." / empty results). This migration:
--   1) enables RLS on every table (including the reference tables),
--   2) GRANTs table/sequence/function privileges to the signed-in role "authenticated"
--      (newer Supabase projects no longer grant these automatically),
--   3) creates explicit SELECT / INSERT / UPDATE / DELETE policies for "authenticated",
--   4) makes the reporting views respect RLS (security_invoker) and removes all anon access.
-- ACCESS: being signed in is NOT enough. Only active members of public.staff_members get anything, and what
-- they get depends on their permissions (migration 06). Create the first admin with make_admin.sql.
-- Still turn OFF public sign-ups (Authentication > Sign In / Providers > "Allow new users to sign up").
-- Safe to run more than once.

begin;

-- 0) Staff allow-list. No policies and no grants: only the SQL Editor (owner) can change it.
create table if not exists public.staff_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.staff_members enable row level security;
alter table public.staff_members add column if not exists email text;
alter table public.staff_members add column if not exists full_name text;
alter table public.staff_members add column if not exists is_admin boolean not null default false;
alter table public.staff_members add column if not exists active boolean not null default true;
alter table public.staff_members add column if not exists permissions text[] not null default '{}';

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.staff_members where user_id = auth.uid() and active) $$;

-- 1) + 3) RLS and policies
do $$
declare
  t text;
begin
  foreach t in array array[
    'governorates','shipping_carriers','suppliers','expense_categories',
    'customers','customer_phones','customer_notes',
    'products','product_price_history',
    'orders','order_items','shipments','shipping_rates',
    'expenses','purchases','purchase_items',
    'inventory_transactions','order_financial_adjustments'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    -- remove older policies; the per-permission ones are created in migration 06
    execute format('drop policy if exists staff_all on public.%I', t);
    execute format('drop policy if exists staff_select on public.%I', t);
    execute format('drop policy if exists staff_insert on public.%I', t);
    execute format('drop policy if exists staff_update on public.%I', t);
    execute format('drop policy if exists staff_delete on public.%I', t);
  end loop;
end $$;

-- 2) privileges for the signed-in role
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- objects created later by the same owner get the same privileges
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant execute on functions to authenticated;

revoke truncate, references, trigger on all tables in schema public from authenticated;
revoke all on public.staff_members from anon, authenticated;
revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated;

-- 4) views run with the caller's rights so RLS applies
alter view public.v_inventory_balances set (security_invoker = on);
alter view public.v_customer_summary   set (security_invoker = on);
alter view public.v_order_financials   set (security_invoker = on);

-- Defence in depth: the anonymous role never needs these objects.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon;
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;

commit;

-- make the API pick up new columns/tables/permissions immediately
notify pgrst, 'reload schema';
