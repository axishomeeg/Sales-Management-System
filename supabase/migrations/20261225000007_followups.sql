-- Axis Home | Follow-up alerts
--   1) postponed orders carry the day the customer asked for (follow_up_date)
--   2) shipped orders remember when they were shipped (shipped_at), to flag the ones with no result after 7 days
-- Safe to run more than once.

begin;

alter table public.orders add column if not exists follow_up_date date;
alter table public.orders add column if not exists shipped_at timestamptz;

create index if not exists idx_orders_open_status on public.orders(order_status)
  where order_status in ('new', 'postponed', 'shipped');

-- A shipments-only user may move an order's status (and the postpone day that goes with it), nothing else.
create or replace function public.trg_orders_guard_columns()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if current_user = 'authenticated' and not public.has_perm('orders.edit')
     and (to_jsonb(new) - array['order_status', 'follow_up_date', 'updated_at'])
         is distinct from (to_jsonb(old) - array['order_status', 'follow_up_date', 'updated_at']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- Stamp the shipping time whenever an order becomes "shipped".
-- (Runs after trg_orders_guard_columns: BEFORE triggers fire in name order.)
create or replace function public.trg_orders_stamp_shipped()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.order_status = 'shipped' then
    if tg_op = 'INSERT' then
      new.shipped_at := coalesce(new.shipped_at, now());
    elsif old.order_status is distinct from 'shipped' and new.shipped_at is not distinct from old.shipped_at then
      -- A date typed on the shipments page is already on the shipment; otherwise it was shipped now.
      new.shipped_at := coalesce(
        (select s.shipped_at from public.shipments s
          where s.order_id = new.id and s.shipment_status = 'in_transit' and s.shipment_type <> 'return_to_sender'
          order by s.created_at limit 1),
        now());
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_stamp_shipped on public.orders;
create trigger trg_orders_stamp_shipped before insert or update on public.orders
for each row execute function public.trg_orders_stamp_shipped();

-- Correcting the shipping date on the shipment corrects the order too.
create or replace function public.trg_shipments_sync_shipped_at()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.shipment_type <> 'return_to_sender' and new.shipped_at is not null
     and (new.shipped_at at time zone 'Africa/Cairo')::date
         is distinct from (old.shipped_at at time zone 'Africa/Cairo')::date then
    update public.orders set shipped_at = new.shipped_at
     where id = new.order_id and order_status = 'shipped';
  end if;
  return null;
end;
$$;
drop trigger if exists trg_shipments_sync_shipped_at on public.shipments;
create trigger trg_shipments_sync_shipped_at after update of shipped_at on public.shipments
for each row execute function public.trg_shipments_sync_shipped_at();

-- Orders that were already shipped before this file was installed.
update public.orders o
   set shipped_at = coalesce(
         (select s.shipped_at from public.shipments s
           where s.order_id = o.id and s.shipment_type <> 'return_to_sender'
           order by s.created_at limit 1),
         o.updated_at)
 where o.order_status = 'shipped' and o.shipped_at is null;

-- Everything that needs a follow-up. security_invoker: the caller's row permissions apply.
--   followup: every postponed order; is_due once the requested day arrives (or when no day was recorded)
--   overdue : shipped 7 or more days ago and still not delivered / refused / returned
create or replace view public.v_order_alerts with (security_invoker = on) as
select
  o.id,
  o.order_number,
  o.order_date,
  o.order_status,
  o.customer_id,
  o.customer_total_amount,
  o.customer_service_notes,
  o.customer_note,
  o.follow_up_date,
  o.shipped_at,
  case when o.order_status = 'postponed' then 'followup' else 'overdue' end as kind,
  case when o.order_status = 'postponed' then coalesce(o.follow_up_date <= t.today, true) else true end as is_due,
  case when o.order_status = 'shipped' then t.today - (o.shipped_at at time zone 'Africa/Cairo')::date end as days_shipped
from public.orders o
cross join (select (now() at time zone 'Africa/Cairo')::date as today) t
where o.order_status = 'postponed'
   or (o.order_status = 'shipped' and t.today - (o.shipped_at at time zone 'Africa/Cairo')::date >= 7);

revoke all on public.v_order_alerts from anon, authenticated;
grant select on public.v_order_alerts to authenticated;

commit;

notify pgrst, 'reload schema';
