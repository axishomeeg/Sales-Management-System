-- Axis Home | Business functions and triggers
--  * automatic order numbers      AX27-12-035 (per order-date month)
--  * automatic customer codes     C-0001
--  * customer statistics          first/last order, internal delivery rate, new/returning
--  * inventory ledger reconcile   stock leaves when an order is shipped/delivered, returns when a refund order is delivered
--  * order adjustment mirror      orders.additional_adjustment -> order_financial_adjustments (used by v_order_financials)

begin;

-- 1) Order numbers ------------------------------------------------------------------------------
create table if not exists public.order_counters (
  period text primary key,            -- YYMM
  last_value integer not null default 0
);
alter table public.order_counters enable row level security;      -- no policies: only the SECURITY DEFINER function touches it
revoke all on public.order_counters from anon, authenticated;

create or replace function public.next_order_number(p_date date)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_period text := to_char(coalesce(p_date, (now() at time zone 'Africa/Cairo')::date), 'YYMM');
  v_n integer;
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.order_counters(period, last_value) values (v_period, 1)
  on conflict (period) do update set last_value = public.order_counters.last_value + 1
  returning last_value into v_n;
  return 'AX' || substr(v_period, 1, 2) || '-' || substr(v_period, 3, 2) || '-' || lpad(v_n::text, greatest(3, length(v_n::text)), '0');
end;
$$;
revoke execute on function public.next_order_number(date) from public, anon;
grant execute on function public.next_order_number(date) to authenticated;

create or replace function public.trg_orders_set_number()
returns trigger
language plpgsql
as $$
begin
  if new.order_number is null or btrim(new.order_number) = '' then
    new.order_number := public.next_order_number(new.order_date);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_set_number on public.orders;
create trigger trg_orders_set_number before insert on public.orders
for each row execute function public.trg_orders_set_number();

-- 2) Customer codes -----------------------------------------------------------------------------
create sequence if not exists public.customer_code_seq;

create or replace function public.trg_customers_set_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n bigint;
begin
  if new.customer_code is null or btrim(new.customer_code) = '' then
    v_n := nextval('public.customer_code_seq');
    new.customer_code := 'C-' || lpad(v_n::text, greatest(4, length(v_n::text)), '0');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_customers_set_code on public.customers;
create trigger trg_customers_set_code before insert on public.customers
for each row execute function public.trg_customers_set_code();

-- 3) Customer statistics ------------------------------------------------------------------------
-- internal_delivery_rate = delivered / (delivered + returned/refused on delivery) of the customer's normal orders.
create or replace function public.refresh_customer_stats(p_customer uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.customers c
     set first_order_at = s.first_d,
         last_order_at = s.last_d,
         internal_delivery_rate = case when s.done + s.ret > 0 then round(100.0 * s.done / (s.done + s.ret), 2) end,
         customer_type = case when s.n > 1 then 'returning' else 'new' end
    from (
      select count(*) filter (where order_type = 'normal') as n,
             min(order_date) filter (where order_type = 'normal') as first_d,
             max(order_date) filter (where order_type = 'normal') as last_d,
             count(*) filter (where order_type = 'normal' and order_status = 'delivered') as done,
             count(*) filter (where order_type = 'normal' and order_status in ('returned', 'return_to_sender')) as ret
        from public.orders
       where customer_id = p_customer
    ) s
   where c.id = p_customer;
end;
$$;
revoke execute on function public.refresh_customer_stats(uuid) from public, anon;
grant execute on function public.refresh_customer_stats(uuid) to authenticated;

create or replace function public.trg_orders_customer_stats()
returns trigger
language plpgsql
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.refresh_customer_stats(new.customer_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.customer_id is distinct from new.customer_id) then
    perform public.refresh_customer_stats(old.customer_id);
  end if;
  return null;
end;
$$;

drop trigger if exists trg_orders_customer_stats on public.orders;
create trigger trg_orders_customer_stats after insert or update or delete on public.orders
for each row execute function public.trg_orders_customer_stats();

-- 4) Inventory ----------------------------------------------------------------------------------
-- Idempotent: compares what the order SHOULD have moved with what the ledger already holds and posts only the difference.
--   normal / exchange order  -> stock leaves when status is shipped or delivered
--   return (refund) order    -> stock comes back when status is delivered
create or replace function public.apply_order_inventory(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o record;
  v_target boolean;
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into o from public.orders where id = p_order;
  if not found then
    return;
  end if;

  v_target := case when o.order_type = 'return' then o.order_status = 'delivered'
                   else o.order_status in ('shipped', 'delivered') end;

  with desired as (
    select oi.product_id,
           (case when o.order_type = 'return' then 1 else -1 end) * sum(oi.quantity) as qty
      from public.order_items oi
      join public.products p on p.id = oi.product_id
     where oi.order_id = p_order and oi.deduct_stock and p.deduct_stock_on_fulfillment and v_target
     group by oi.product_id
  ), existing as (
    select product_id, sum(quantity_change) as qty
      from public.inventory_transactions
     where order_id = p_order and movement_type in ('order_fulfillment', 'order_return')
     group by product_id
  ), diff as (
    select coalesce(d.product_id, e.product_id) as product_id,
           coalesce(d.qty, 0) - coalesce(e.qty, 0) as q
      from desired d
      full join existing e on e.product_id = d.product_id
  )
  insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, order_id, notes)
  select product_id, (now() at time zone 'Africa/Cairo')::date,
         case when q < 0 then 'order_fulfillment' else 'order_return' end,
         q, p_order, 'تسوية تلقائية - ' || o.order_number || ' (' || o.order_status || ')'
    from diff
   where q <> 0;

  update public.orders
     set inventory_effect_applied = v_target
   where id = p_order and inventory_effect_applied is distinct from v_target;
end;
$$;
revoke execute on function public.apply_order_inventory(uuid) from public, anon;
grant execute on function public.apply_order_inventory(uuid) to authenticated;

create or replace function public.trg_orders_inventory()
returns trigger
language plpgsql
as $$
begin
  perform public.apply_order_inventory(new.id);
  return null;
end;
$$;

drop trigger if exists trg_orders_inventory on public.orders;
create trigger trg_orders_inventory after insert or update of order_status, order_type on public.orders
for each row execute function public.trg_orders_inventory();

-- Deleting an order must also undo its stock movements (the ledger rows would otherwise be orphaned).
create or replace function public.trg_orders_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, notes)
  select product_id, (now() at time zone 'Africa/Cairo')::date, 'adjustment', -sum(quantity_change), 'عكس حركة الطلب المحذوف ' || old.order_number
    from public.inventory_transactions
   where order_id = old.id and movement_type in ('order_fulfillment', 'order_return')
   group by product_id
  having sum(quantity_change) <> 0;
  return old;
end;
$$;

drop trigger if exists trg_orders_before_delete on public.orders;
create trigger trg_orders_before_delete before delete on public.orders
for each row execute function public.trg_orders_before_delete();

-- Replaces the lines of an order and settles stock in ONE transaction (a failure keeps the old lines).
create or replace function public.replace_order_items(p_order uuid, p_items jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  delete from public.order_items where order_id = p_order;
  insert into public.order_items (order_id, product_id, quantity, unit_sale_price, unit_purchase_cost,
                                  discount_amount, special_price, deduct_stock, line_notes, created_at)
  select p_order, x.product_id, x.quantity, x.unit_sale_price, x.unit_purchase_cost,
         x.discount_amount, x.special_price, true, x.line_notes, clock_timestamp()
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric, unit_sale_price numeric,
         unit_purchase_cost numeric, discount_amount numeric, special_price boolean, line_notes text);
  perform public.apply_order_inventory(p_order);
end;
$$;
revoke execute on function public.replace_order_items(uuid, jsonb) from public, anon;
grant execute on function public.replace_order_items(uuid, jsonb) to authenticated;

-- 5) Order adjustment mirror --------------------------------------------------------------------
-- orders.additional_adjustment: positive = extra cost, negative = income (e.g. a deposit you keep).
create or replace function public.trg_orders_sync_adjustment()
returns trigger
language plpgsql
as $$
begin
  delete from public.order_financial_adjustments
   where order_id = new.id and description = 'order_adjustment_auto';
  if coalesce(new.additional_adjustment, 0) <> 0 then
    insert into public.order_financial_adjustments (order_id, adjustment_date, amount, adjustment_type, description)
    values (new.id, new.order_date,
            new.additional_adjustment,
            case when new.additional_adjustment > 0 then 'extra_cost' else 'income' end,
            'order_adjustment_auto');
  end if;
  return null;
end;
$$;

drop trigger if exists trg_orders_sync_adjustment on public.orders;
create trigger trg_orders_sync_adjustment after insert or update of additional_adjustment, order_date on public.orders
for each row execute function public.trg_orders_sync_adjustment();

commit;

notify pgrst, 'reload schema';
