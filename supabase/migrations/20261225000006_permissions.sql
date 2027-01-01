-- Axis Home | Per-person permissions (enforced by the database, not only by the screens)
--   orders.view/edit  customers.view/edit  shipments.view/edit  shipping.view/edit
--   products.view/edit  expenses.view/edit
--   finance  = purchase costs, order profit, losses and the money reports
--   delete   = delete records
-- "x.edit" implies "x.view". An admin has everything and manages the team.
-- Shipping-company price lists are NOT secret: order entry needs them to price the customer's shipping.
-- Safe to run more than once.

begin;

create or replace function public.has_perm(p_perm text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.staff_members s
     where s.user_id = auth.uid() and s.active
       and (s.is_admin
            or p_perm = any (s.permissions)
            or (p_perm like '%.view' and replace(p_perm, '.view', '.edit') = any (s.permissions))))
$$;

create or replace function public.has_any_perm(variadic p_perms text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from unnest(p_perms) p where public.has_perm(p)) $$;

-- 1) Policies -------------------------------------------------------------------------------------
do $$
declare
  r record;
  v_cmd text;
  v_rule text;
begin
  for r in
    select * from (values
      -- table, read, insert, update, delete   (null = nobody through the API)
      ('governorates',        'is_staff', 'shipping.edit', 'shipping.edit', 'shipping.edit+delete'),
      ('shipping_carriers',   'is_staff', 'shipping.edit', 'shipping.edit', 'shipping.edit+delete'),
      ('shipping_rates',      'shipping.view,orders.view,shipments.view', 'shipping.edit', 'shipping.edit', 'shipping.edit+delete'),
      ('expense_categories',  'expenses.view', 'expenses.edit', 'expenses.edit', 'expenses.edit+delete'),
      ('expenses',            'expenses.view', 'expenses.edit', 'expenses.edit', 'expenses.edit+delete'),
      ('customers',           'customers.view,orders.view,shipments.view', 'customers.edit,orders.edit', 'customers.edit,orders.edit', 'customers.edit+delete'),
      ('customer_phones',     'customers.view', 'customers.edit', 'customers.edit', 'customers.edit'),
      ('customer_notes',      'customers.view', 'customers.edit', 'customers.edit', 'customers.edit+delete'),
      ('products',            'products.view,orders.view', 'products.edit+finance', 'products.edit', 'products.edit+delete'),
      ('product_price_history','products.view,orders.view', null, null, 'products.edit+finance'),
      ('orders',              'orders.view,shipments.view,customers.view', 'orders.edit', 'orders.edit,shipments.edit', 'orders.edit+delete'),
      ('order_items',         'orders.view,shipments.view,customers.view', null, null, null),
      ('shipments',           'shipments.view,orders.view', 'shipments.edit,orders.edit', 'shipments.edit,orders.edit', 'shipments.edit+delete'),
      ('inventory_transactions','products.view', 'products.edit', null, null),
      ('order_financial_adjustments', 'finance', null, null, null),
      ('suppliers',           'finance', 'finance', 'finance', 'finance+delete'),
      ('purchases',           'finance', 'finance', 'finance', 'finance+delete'),
      ('purchase_items',      'finance', 'finance', 'finance', 'finance+delete')
    ) as t(tbl, r_sel, r_ins, r_upd, r_del)
  loop
    foreach v_cmd in array array['select','insert','update','delete'] loop
      execute format('drop policy if exists staff_%s on public.%I', v_cmd, r.tbl);
      v_rule := case v_cmd when 'select' then r.r_sel when 'insert' then r.r_ins when 'update' then r.r_upd else r.r_del end;
      continue when v_rule is null;
      v_rule := case
        when v_rule = 'is_staff' then '(select public.is_staff())'
        when v_rule like '%+%' then format('(select public.has_perm(%L)) and (select public.has_perm(%L))', split_part(v_rule, '+', 1), split_part(v_rule, '+', 2))
        else format('(select public.has_any_perm(variadic %L::text[]))', string_to_array(v_rule, ','))
      end;
      execute format('create policy staff_%s on public.%I for %s to authenticated %s', v_cmd, r.tbl, v_cmd,
        case v_cmd when 'insert' then format('with check (%s)', v_rule)
                   when 'update' then format('using (%s) with check (%s)', v_rule, v_rule)
                   else format('using (%s)', v_rule) end);
    end loop;
  end loop;
end $$;

-- The automatic "return to sender" row is removed by the order sync itself, without the delete permission.
drop policy if exists staff_delete_auto_return on public.shipments;
create policy staff_delete_auto_return on public.shipments for delete to authenticated
  using (shipment_type = 'return_to_sender' and notes = 'تلقائي: مرتجع للمرسل'
         and (select public.has_any_perm('orders.edit', 'shipments.edit')));

-- A shipments-only user may move an order's status, nothing else.
create or replace function public.trg_orders_guard_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user = 'authenticated' and not public.has_perm('orders.edit')
     and (to_jsonb(new) - array['order_status', 'updated_at']) is distinct from (to_jsonb(old) - array['order_status', 'updated_at']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_guard_columns on public.orders;
create trigger trg_orders_guard_columns before update on public.orders
for each row execute function public.trg_orders_guard_columns();

alter function public.trg_orders_sync_adjustment() security definer set search_path = public;

-- 2) Cost columns: not readable by any signed-in user directly; finance reads them through the views below.
do $$
declare
  r record;
  v_cols text;
begin
  for r in select * from (values ('products', 'purchase_cost'), ('product_price_history', 'purchase_cost'), ('order_items', 'unit_purchase_cost')) t(tbl, col)
  loop
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
      from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name <> r.col;
    execute format('revoke select on public.%I from authenticated', r.tbl);
    execute format('grant select (%s) on public.%I to authenticated', v_cols, r.tbl);
  end loop;
end $$;
revoke insert, update on public.order_items from authenticated;   -- only replace_order_items() writes lines

create or replace view public.v_product_costs with (security_barrier = on) as
  select id as product_id, purchase_cost from public.products where (select public.has_perm('finance'));
create or replace view public.v_price_history_costs with (security_barrier = on) as
  select id, product_id, purchase_cost from public.product_price_history where (select public.has_perm('finance'));

create or replace function public.trg_products_guard_cost()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  -- "new <> old" needs no read privilege: the trigger sees the row itself.
  if current_user = 'authenticated' and new.purchase_cost is distinct from old.purchase_cost and not public.has_perm('finance') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_products_guard_cost on public.products;
create trigger trg_products_guard_cost before update on public.products
for each row execute function public.trg_products_guard_cost();

create or replace function public.save_price_change(p_product uuid, p_from date, p_cost numeric, p_price numeric, p_discounted numeric, p_notes text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.has_perm('products.edit') and public.has_perm('finance')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.product_price_history (product_id, effective_from, purchase_cost, base_sale_price, discounted_sale_price, notes)
  values (p_product, p_from, p_cost, p_price, p_discounted, p_notes)
  on conflict (product_id, effective_from) do update
    set purchase_cost = excluded.purchase_cost, base_sale_price = excluded.base_sale_price,
        discounted_sale_price = excluded.discounted_sale_price, notes = excluded.notes;
end;
$$;

-- Order lines: the database fills the purchase cost, so staff who enter orders never see or send it.
drop function if exists public.replace_order_items(uuid, jsonb);
create or replace function public.replace_order_items(p_order uuid, p_items jsonb, p_keep_cost boolean default true)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_date date;
  v_old jsonb;
begin
  if not public.has_perm('orders.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select order_date into v_date from public.orders where id = p_order for update;
  if not found then
    raise exception 'order not found';
  end if;
  select coalesce(jsonb_object_agg(product_id, unit_purchase_cost), '{}'::jsonb) into v_old
    from public.order_items where order_id = p_order;

  delete from public.order_items where order_id = p_order;
  insert into public.order_items (order_id, product_id, quantity, unit_sale_price, unit_purchase_cost,
                                  discount_amount, special_price, deduct_stock, line_notes, created_at)
  select p_order, x.product_id, x.quantity, x.unit_sale_price,
         coalesce(
           case when p_keep_cost then (v_old ->> x.product_id::text)::numeric end,
           (select h.purchase_cost from public.product_price_history h
             where h.product_id = x.product_id and h.effective_from <= v_date
             order by h.effective_from desc limit 1),
           p.purchase_cost),
         x.discount_amount, x.special_price, true, x.line_notes, clock_timestamp()
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, unit_sale_price numeric,
         discount_amount numeric, special_price boolean, line_notes text)
    join public.products p on p.id = x.product_id;
  perform public.apply_order_inventory(p_order);
end;
$$;

-- 3) Money reports: finance only. LATERAL sums read one order at a time, so they stay fast as years pile up.
create or replace view public.v_order_financials with (security_barrier = on) as
select
  o.id as order_id,
  o.order_number,
  o.order_date,
  o.order_status,
  o.order_type,
  o.customer_id,
  coalesce(i.products_revenue, 0) as products_revenue,
  coalesce(i.products_cost, 0) as products_cost,
  coalesce(s.actual_shipping_cost, 0) as actual_shipping_cost,
  coalesce(s.shipping_collected, o.shipping_customer_charge, 0) as shipping_collected,
  coalesce(s.business_shipping_support, 0) as business_shipping_support,
  coalesce(a.extra_costs, 0) as extra_costs,
  coalesce(a.additional_income, 0) as additional_income,
  case
    when o.order_type <> 'normal' then 0
    when o.order_status <> 'delivered' then 0
    else coalesce(i.products_revenue, 0)
       - coalesce(i.products_cost, 0)
       - coalesce(s.actual_shipping_cost, 0)
       + coalesce(s.shipping_collected, o.shipping_customer_charge, 0)
       - coalesce(a.extra_costs, 0)
       + coalesce(a.additional_income, 0)
  end as estimated_order_profit
from public.orders o
left join lateral (
  select sum(oi.quantity * oi.unit_sale_price - oi.discount_amount) as products_revenue,
         sum(oi.quantity * oi.unit_purchase_cost) as products_cost
    from public.order_items oi where oi.order_id = o.id
) i on true
left join lateral (
  select sum(sh.actual_delivery_cost + sh.actual_return_cost + sh.actual_exchange_cost + sh.actual_pickup_cost) as actual_shipping_cost,
         sum(sh.customer_shipping_charge) as shipping_collected,
         sum(sh.business_shipping_support) as business_shipping_support
    from public.shipments sh where sh.order_id = o.id
) s on true
left join lateral (
  select sum(case when x.amount > 0 then x.amount else 0 end) as extra_costs,
         sum(case when x.amount < 0 then -x.amount else 0 end) as additional_income
    from public.order_financial_adjustments x where x.order_id = o.id
) a on true
where (select public.has_perm('finance'));

alter view public.v_order_losses set (security_invoker = off);
alter view public.v_monthly_summary set (security_invoker = off);
-- v_order_losses reads only v_order_financials (already gated). The monthly summary also reads expenses:
create or replace view public.v_monthly_summary with (security_barrier = on) as
with ord as (
  select
    date_trunc('month', f.order_date)::date as month_start,
    count(*) filter (where f.order_type = 'normal') as orders_count,
    count(*) filter (where f.order_type = 'normal' and f.order_status = 'delivered') as delivered_count,
    count(*) filter (where f.order_type = 'normal' and f.order_status in ('cancelled', 'customer_refused')) as cancelled_count,
    count(*) filter (where f.order_type = 'normal' and f.order_status in ('returned', 'return_to_sender')) as returned_count,
    coalesce(sum(f.products_revenue) filter (where f.order_type = 'normal' and f.order_status = 'delivered'), 0) as sales,
    coalesce(sum(f.estimated_order_profit), 0) as order_profit,
    coalesce(sum(l.loss_amount), 0) as losses
  from public.v_order_financials f
  join public.v_order_losses l on l.order_id = f.order_id
  group by 1
), exp as (
  select date_trunc('month', expense_date)::date as month_start, sum(amount) as expenses
    from public.expenses
   where (select public.has_perm('finance'))
   group by 1
)
select
  coalesce(o.month_start, e.month_start) as month_start,
  coalesce(o.orders_count, 0) as orders_count,
  coalesce(o.delivered_count, 0) as delivered_count,
  coalesce(o.cancelled_count, 0) as cancelled_count,
  coalesce(o.returned_count, 0) as returned_count,
  coalesce(o.sales, 0) as sales,
  coalesce(o.order_profit, 0) as order_profit,
  coalesce(o.losses, 0) as losses,
  coalesce(e.expenses, 0) as expenses,
  coalesce(o.order_profit, 0) - coalesce(o.losses, 0) - coalesce(e.expenses, 0) as net_profit
from ord o
full join exp e on e.month_start = o.month_start;

-- Order counts for people without finance (orders RLS applies).
create or replace view public.v_monthly_counts with (security_invoker = on) as
select date_trunc('month', order_date)::date as month_start,
       count(*) as orders_count,
       count(*) filter (where order_status = 'delivered') as delivered_count,
       count(*) filter (where order_status in ('cancelled', 'customer_refused')) as cancelled_count,
       count(*) filter (where order_status in ('returned', 'return_to_sender')) as returned_count
  from public.orders
 where order_type = 'normal'
 group by 1;

create or replace view public.v_top_products_yearly with (security_invoker = on) as
select extract(year from o.order_date)::int as year,
       p.id as product_id, p.sku, p.product_name, p.variant_name,
       sum(oi.quantity) as units_sold,
       sum(oi.quantity * oi.unit_sale_price - oi.discount_amount) as revenue
  from public.order_items oi
  join public.orders o on o.id = oi.order_id and o.order_type = 'normal' and o.order_status = 'delivered'
  join public.products p on p.id = oi.product_id
 group by 1, 2, 3, 4, 5;

create index if not exists idx_orders_date_created on public.orders(order_date desc, created_at desc);

-- 4) Team management ------------------------------------------------------------------------------
drop policy if exists team_select on public.staff_members;
create policy team_select on public.staff_members for select to authenticated
  using (user_id = auth.uid() or (select public.has_perm('team')));   -- only admins have 'team'
grant select on public.staff_members to authenticated;

create or replace function public.save_staff(p_email text, p_full_name text, p_is_admin boolean, p_active boolean, p_permissions text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.has_perm('team') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select id into v_id from auth.users where lower(email) = lower(btrim(p_email));
  if v_id is null then
    raise exception 'user_not_found';
  end if;
  insert into public.staff_members (user_id, email, full_name, is_admin, active, permissions)
  values (v_id, lower(btrim(p_email)), p_full_name, p_is_admin, p_active, coalesce(p_permissions, '{}'))
  on conflict (user_id) do update
    set email = excluded.email, full_name = excluded.full_name, is_admin = excluded.is_admin,
        active = excluded.active, permissions = excluded.permissions;
end;
$$;

create or replace function public.remove_staff(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_perm('team') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  delete from public.staff_members where user_id = p_user;
end;
$$;

-- There must always be one active admin, otherwise nobody can manage the team.
create or replace function public.trg_staff_keep_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.is_admin and old.active
     and not exists (select 1 from public.staff_members where is_admin and active) then
    raise exception 'last_admin';
  end if;
  return null;
end;
$$;
drop trigger if exists trg_staff_keep_admin on public.staff_members;
create trigger trg_staff_keep_admin after update or delete on public.staff_members
for each row execute function public.trg_staff_keep_admin();

-- 5) Function and view privileges -----------------------------------------------------------------
revoke execute on function public.has_perm(text), public.has_any_perm(text[]), public.replace_order_items(uuid, jsonb, boolean),
  public.save_price_change(uuid, date, numeric, numeric, numeric, text), public.save_staff(text, text, boolean, boolean, text[]),
  public.remove_staff(uuid) from public, anon;
grant execute on function public.has_perm(text), public.has_any_perm(text[]), public.replace_order_items(uuid, jsonb, boolean),
  public.save_price_change(uuid, date, numeric, numeric, numeric, text), public.save_staff(text, text, boolean, boolean, text[]),
  public.remove_staff(uuid) to authenticated;

revoke all on public.v_product_costs, public.v_price_history_costs, public.v_order_financials, public.v_order_losses,
  public.v_monthly_summary, public.v_monthly_counts, public.v_top_products_yearly from anon, authenticated;
grant select on public.v_product_costs, public.v_price_history_costs, public.v_order_financials, public.v_order_losses,
  public.v_monthly_summary, public.v_monthly_counts, public.v_top_products_yearly to authenticated;

commit;

notify pgrst, 'reload schema';
