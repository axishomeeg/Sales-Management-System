-- Axis Home | Shipment life cycle
--   * what is sent to Bosta: courier note, open-package, FlexShip, product image, exchange / return data
--   * scanning the Bosta AWB (tracking number) to ship and to receive returns
--   * a refused / returned parcel must record whether the customer paid the FlexShip fee
-- Safe to run more than once.

begin;

-- 1) New columns ---------------------------------------------------------------------------------
alter table public.products add column if not exists image_url text;
-- products is readable column by column (cost is hidden), so a new column needs its own grant
grant select (image_url) on public.products to authenticated;
alter table public.products drop constraint if exists products_image_url_check;
alter table public.products add constraint products_image_url_check
  check (image_url is null or (image_url ~ '^https://[^[:space:]]+$' and length(image_url) <= 600));

alter table public.orders add column if not exists courier_note text;          -- printed for the courier
alter table public.orders add column if not exists allow_open boolean;         -- null = the default in settings
alter table public.orders add column if not exists flex_fee boolean;           -- null = the default in settings
alter table public.orders add column if not exists original_tracking text;     -- exchange / return: the first shipment
alter table public.orders add column if not exists courier_cash numeric(12,2); -- exchange / return: + collect, - refund
alter table public.orders add column if not exists return_description text;
alter table public.orders add column if not exists return_count integer;
alter table public.orders add column if not exists flex_paid boolean;          -- refused parcel: did the customer pay?
alter table public.orders add column if not exists flex_paid_amount numeric(12,2) not null default 0;
alter table public.orders drop constraint if exists orders_flex_paid_check;
alter table public.orders add constraint orders_flex_paid_check
  check (flex_paid_amount >= 0 and (flex_paid is distinct from true or flex_paid_amount > 0));
alter table public.orders drop constraint if exists orders_return_count_check;
alter table public.orders add constraint orders_return_count_check check (return_count is null or return_count between 1 and 1000);

create index if not exists idx_orders_bosta_tracking on public.orders(bosta_tracking) where bosta_tracking is not null;

-- 2) Who may change what -------------------------------------------------------------------------
-- Same rule as before; a shipments-only user may also record the FlexShip answer with the status.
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
     and (to_jsonb(new) - array['order_status', 'follow_up_date', 'flex_paid', 'flex_paid_amount', 'updated_at'])
         is distinct from (to_jsonb(old) - array['order_status', 'follow_up_date', 'flex_paid', 'flex_paid_amount', 'updated_at']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 3) The FlexShip answer is mandatory ------------------------------------------------------------
-- A normal order that comes back (refused at the door or returned) cannot be saved without it.
create or replace function public.trg_orders_require_flex()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.order_type = 'normal' and new.order_status in ('returned', 'return_to_sender') then
    if new.flex_paid is null
       and (tg_op = 'INSERT' or old.order_status not in ('returned', 'return_to_sender') or old.flex_paid is not null) then
      raise exception 'flex_paid_required' using errcode = 'P0001';
    end if;
    if new.flex_paid is not true then
      new.flex_paid_amount := 0;
    end if;
  else
    new.flex_paid := null;
    new.flex_paid_amount := 0;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_require_flex on public.orders;
create trigger trg_orders_require_flex before insert or update on public.orders
for each row execute function public.trg_orders_require_flex();

-- What the customer paid is income of that order, so the loss of the returned parcel goes down.
create or replace function public.trg_orders_sync_flex()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.order_financial_adjustments where order_id = new.id and description = 'flex_fee_auto';
  if new.flex_paid and new.flex_paid_amount > 0 then
    insert into public.order_financial_adjustments (order_id, adjustment_date, amount, adjustment_type, description)
    values (new.id, new.order_date, -new.flex_paid_amount, 'income', 'flex_fee_auto');
  end if;
  return null;
end;
$$;
drop trigger if exists trg_orders_sync_flex on public.orders;
create trigger trg_orders_sync_flex after insert or update of flex_paid, flex_paid_amount, order_status, order_date on public.orders
for each row execute function public.trg_orders_sync_flex();

-- 4) Return orders -------------------------------------------------------------------------------
-- "Returned" on a return (refund) order means the goods are back: stock comes back, and its cost is
-- the shipping we did not collect (the same as "delivered").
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

  v_target := case when o.order_type = 'return' then o.order_status in ('delivered', 'returned')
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

create or replace view public.v_order_losses with (security_invoker = off) as
select
  f.order_id,
  f.order_date,
  case
    when f.order_type = 'normal' and f.order_status in ('returned', 'return_to_sender')
      then f.actual_shipping_cost + f.extra_costs - f.additional_income
    when f.order_type = 'normal' and f.order_status in ('cancelled', 'customer_refused')
      then f.extra_costs - f.additional_income
    when (f.order_type <> 'normal' and f.order_status = 'delivered') or (f.order_type = 'return' and f.order_status = 'returned')
      then f.actual_shipping_cost - f.shipping_collected + f.extra_costs - f.additional_income
    when f.order_type <> 'normal' and f.order_status in ('returned', 'return_to_sender')
      then f.actual_shipping_cost + f.extra_costs - f.additional_income
    when f.order_type <> 'normal' and f.order_status in ('cancelled', 'customer_refused')
      then f.extra_costs - f.additional_income
    else 0
  end as loss_amount
from public.v_order_financials f;

-- 5) Return orders can now be sent to Bosta too ---------------------------------------------------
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
   where id = p_order and bosta_state is null and order_status in ('confirmed', 'preparing');
  return found;
end;
$$;

commit;

notify pgrst, 'reload schema';
