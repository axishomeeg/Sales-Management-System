-- Axis Home | Phase 1: order history, deposits (عربون), exchange / return tracking
--   * every status change is recorded by the database: old, new, when, who, how, why
--   * a required deposit holds the order at «في انتظار الدفع»; receipts, refunds and shipping deductions are kept
--   * «مرتجع» is recorded from the scan screen, when the goods have actually arrived
--   * an exchange records the old item coming back (and returns it to stock), and extra AWBs
-- Additive only; safe to run more than once. Works without any external integration.

begin;

-- 1) New order columns ---------------------------------------------------------------------------
alter table public.orders add column if not exists deposit_required numeric(12,2) not null default 0;
alter table public.orders drop constraint if exists orders_deposit_required_check;
alter table public.orders add constraint orders_deposit_required_check check (deposit_required >= 0);
-- Written together with a status change, copied into the history and emptied: never stored.
alter table public.orders add column if not exists status_source text;
alter table public.orders add column if not exists status_note text;

-- 2) History and money tables --------------------------------------------------------------------
create table if not exists public.order_log (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  kind text not null check (kind in ('status', 'deposit', 'awb', 'return_item', 'note')),
  old_status text,
  new_status text,
  tracking_number text,
  note text,
  source text not null check (source in ('manual', 'scan', 'bosta', 'system', 'external')),
  user_id uuid references auth.users(id) on delete set null,
  user_name text,
  happened_at timestamptz not null default clock_timestamp()
);
create index if not exists idx_order_log_order on public.order_log(order_id, id);

create table if not exists public.deposit_transactions (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  kind text not null check (kind in ('received', 'refund', 'shipping_deduction')),
  amount numeric(12,2) not null check (amount > 0),
  happened_on date not null,
  method text,
  reason text check (reason in ('company_cancel', 'unavailable', 'customer_before_ship', 'customer_after_ship', 'defect', 'company_error', 'other')),
  note text,
  user_id uuid references auth.users(id) on delete set null,
  user_name text,
  created_at timestamptz not null default clock_timestamp(),
  voided_at timestamptz,
  voided_by_name text,
  void_reason text
);
create index if not exists idx_deposit_tx_order on public.deposit_transactions(order_id, created_at);

create table if not exists public.order_return_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity numeric(12,3) not null check (quantity > 0),
  received_at timestamptz,
  condition text check (condition in ('good', 'damaged')),
  received_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists idx_return_items_order on public.order_return_items(order_id);

create table if not exists public.order_awbs (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  tracking_number text not null unique check (tracking_number ~ '^[0-9A-Za-z-]{5,40}$'),
  leg text not null check (leg in ('send', 'pickup')),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists idx_order_awbs_order on public.order_awbs(order_id);

do $$
declare
  t text;
begin
  foreach t in array array['order_log', 'deposit_transactions', 'order_return_items', 'order_awbs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists staff_select on public.%I', t);
    execute format('create policy staff_select on public.%I for select to authenticated using ((select public.has_any_perm(''orders.view'', ''shipments.view'')))', t);
  end loop;
end $$;
-- Only the extra AWBs are typed in directly; history, money and received goods go through the functions below.
grant insert, delete on public.order_awbs to authenticated;
drop policy if exists staff_insert on public.order_awbs;
create policy staff_insert on public.order_awbs for insert to authenticated
  with check ((select public.has_any_perm('orders.edit', 'shipments.edit')));
drop policy if exists staff_delete on public.order_awbs;
create policy staff_delete on public.order_awbs for delete to authenticated
  using ((select public.has_any_perm('orders.edit', 'shipments.edit')));

-- 3) Orders that already exist -------------------------------------------------------------------
-- What was typed as a paid deposit becomes a receipt, and the history starts from today's status.
alter table public.orders disable trigger trg_orders_updated_at;
with legacy as (
  update public.orders o set deposit_required = o.deposit_amount
   where o.deposit_amount > 0 and o.deposit_required = 0
     and not exists (select 1 from public.deposit_transactions t where t.order_id = o.id)
  returning o.id, o.deposit_amount, o.order_date
)
insert into public.deposit_transactions (order_id, kind, amount, happened_on, note)
select id, 'received', deposit_amount, order_date, 'مسجل قبل تحديث النظام' from legacy;
alter table public.orders enable trigger trg_orders_updated_at;

insert into public.order_log (order_id, kind, new_status, note, source)
select o.id, 'status', o.order_status, 'الحالة وقت تحديث النظام (السجل بيبدأ من هنا)', 'system'
  from public.orders o
 where not exists (select 1 from public.order_log l where l.order_id = o.id and l.kind = 'status');

-- 4) Writing the history (only the database does) ------------------------------------------------
create or replace function public.staff_name()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(nullif(btrim(s.full_name), ''), s.email) from public.staff_members s where s.user_id = auth.uid()
$$;

create or replace function public.write_order_log(p_order uuid, p_kind text, p_old text, p_new text, p_tracking text, p_note text, p_source text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.order_log (order_id, kind, old_status, new_status, tracking_number, note, source, user_id, user_name)
  values (p_order, p_kind, p_old, p_new, p_tracking, nullif(btrim(p_note), ''), p_source, auth.uid(), public.staff_name())
$$;
revoke execute on function public.staff_name(), public.write_order_log(uuid, text, text, text, text, text, text) from public, anon, authenticated;

-- 5) The deposit holds the order; «مرتجع» comes from the scan screen ------------------------------
-- BEFORE triggers run in name order: after guard_columns, before the triggers that stamp dates.
create or replace function public.trg_orders_hold_deposit()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_unmet boolean := new.deposit_required > 0 and new.deposit_amount < new.deposit_required;
  v_source text := case when new.status_source in ('manual', 'scan', 'bosta', 'system', 'external') then new.status_source
                        when auth.uid() is null then 'system' else 'manual' end;
  v_note text := nullif(btrim(new.status_note), '');
  v_moved boolean;
begin
  new.status_source := null;
  new.status_note := null;

  if tg_op = 'INSERT' then
    if v_unmet and new.order_status = 'confirmed' then
      new.order_status := 'awaiting_payment';
      v_note := concat_ws(' - ', v_note, 'مستني استلام العربون');
    elsif v_unmet and new.order_status in ('preparing', 'shipped') then
      raise exception 'سجّل استلام العربون الأول' using errcode = 'P0001';
    end if;
    v_moved := true;
  else
    v_moved := new.order_status is distinct from old.order_status;
    if v_moved and new.order_status = 'returned' and v_source <> 'scan' and auth.uid() is not null then
      raise exception '«مرتجع» بتتسجل من شاشة المسح لما المنتج يوصل (تقدر تكتب رقم الطلب بإيدك هناك)' using errcode = 'P0001';
    end if;
    if v_unmet then
      if new.order_status = 'confirmed' then
        if old.order_status = 'awaiting_payment' then
          raise exception 'سجّل استلام العربون الأول' using errcode = 'P0001';
        end if;
        if v_moved or new.deposit_required is distinct from old.deposit_required or new.deposit_amount is distinct from old.deposit_amount then
          if not v_moved then v_source := 'system'; end if;
          new.order_status := 'awaiting_payment';
          v_note := concat_ws(' - ', v_note, 'مستني استلام العربون');
        end if;
      elsif new.order_status in ('preparing', 'shipped') then
        if v_moved then
          raise exception 'سجّل استلام العربون الأول' using errcode = 'P0001';
        elsif new.order_status = 'preparing' and new.bosta_state is null and new.deposit_required is distinct from old.deposit_required then
          new.order_status := 'awaiting_payment';
          v_source := 'system';
          v_note := 'العربون المطلوب اتغير، مستني استلام الباقي';
        end if;
      end if;
    elsif old.order_status = 'awaiting_payment' and new.order_status = 'awaiting_payment'
          and old.deposit_required > 0 and old.deposit_amount < old.deposit_required then
      new.order_status := 'confirmed';
      v_source := 'system';
      v_note := 'العربون اكتمل';
    end if;
    v_moved := new.order_status is distinct from old.order_status;
  end if;

  if v_moved then
    perform set_config('axis.status_source', v_source, true);
    perform set_config('axis.status_note', coalesce(v_note, ''), true);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_orders_hold_deposit on public.orders;
create trigger trg_orders_hold_deposit before insert or update on public.orders
for each row execute function public.trg_orders_hold_deposit();

-- Named to run first among the AFTER triggers (stock settlement updates the order again).
create or replace function public.trg_orders_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source text := coalesce(nullif(current_setting('axis.status_source', true), ''), case when auth.uid() is null then 'system' else 'manual' end);
  v_note text := nullif(current_setting('axis.status_note', true), '');
begin
  if tg_op = 'INSERT' then
    perform public.write_order_log(new.id, 'status', null, new.order_status, null, coalesce(v_note, 'طلب جديد'), v_source);
    if new.deposit_required > 0 then
      perform public.write_order_log(new.id, 'deposit', null, null, null, 'العربون المطلوب: ' || new.deposit_required, v_source);
    end if;
    return null;
  end if;
  if new.order_status is distinct from old.order_status then
    perform public.write_order_log(new.id, 'status', old.order_status, new.order_status, null, v_note, v_source);
  end if;
  if new.deposit_required is distinct from old.deposit_required then
    perform public.write_order_log(new.id, 'deposit', null, null, null,
      'العربون المطلوب اتغير من ' || old.deposit_required || ' إلى ' || new.deposit_required,
      case when auth.uid() is null then 'system' else 'manual' end);
  end if;
  if new.bosta_tracking is distinct from old.bosta_tracking then
    if new.bosta_tracking is not null then
      perform public.write_order_log(new.id, 'awb', null, null, new.bosta_tracking,
        case when new.order_type = 'return' then 'طلب استلام من العميل اتبعت لبوسطة' else 'اتبعت لبوسطة' end, 'bosta');
    else
      perform public.write_order_log(new.id, 'awb', null, null, old.bosta_tracking, 'اتفك ربط بوسطة (الشحنة ما اتلغتش عندهم)', 'manual');
    end if;
  end if;
  if new.order_date is distinct from old.order_date then
    update public.order_financial_adjustments set adjustment_date = new.order_date
     where order_id = new.id and description = 'deposit_kept_auto';
  end if;
  return null;
end;
$$;
drop trigger if exists trg_orders_0_log on public.orders;
create trigger trg_orders_0_log after insert or update on public.orders
for each row execute function public.trg_orders_log();

-- A tracking number typed by hand on a shipment also goes into the history.
create or replace function public.trg_shipments_log_awb()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(new.tracking_number, '') = '' then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if new.tracking_number is not distinct from old.tracking_number then
      return null;
    end if;
  end if;
  if not exists (select 1 from public.orders o where o.id = new.order_id and o.bosta_tracking = new.tracking_number) then
    perform public.write_order_log(new.order_id, 'awb', null, null, new.tracking_number, 'رقم تتبع اتسجل على الشحنة',
      case when auth.uid() is null then 'system' else 'manual' end);
  end if;
  return null;
end;
$$;
drop trigger if exists trg_shipments_log_awb on public.shipments;
create trigger trg_shipments_log_awb after insert or update of tracking_number on public.shipments
for each row execute function public.trg_shipments_log_awb();

-- 6) Who may change what (adds: the deposit balance only moves through record_deposit) ------------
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
    new.deposit_amount := 0;
    return new;
  end if;
  if (new.bosta_state, new.bosta_delivery_id, new.bosta_tracking, new.bosta_claimed_at, new.bosta_sent_at)
     is distinct from (old.bosta_state, old.bosta_delivery_id, old.bosta_tracking, old.bosta_claimed_at, old.bosta_sent_at) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if new.deposit_amount is distinct from old.deposit_amount then
    raise exception 'العربون بيتسجل من «حركات العربون» في صفحة الطلب' using errcode = 'P0001';
  end if;
  if not public.has_perm('orders.edit')
     and (to_jsonb(new) - array['order_status', 'follow_up_date', 'flex_paid', 'flex_paid_amount', 'status_source', 'status_note', 'updated_at'])
         is distinct from (to_jsonb(old) - array['order_status', 'follow_up_date', 'flex_paid', 'flex_paid_amount', 'status_source', 'status_note', 'updated_at']) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- 7) Deposit movements ----------------------------------------------------------------------------
-- Money we kept to cover shipping is income of that order (the loss of a refused parcel goes down).
create or replace function public.sync_deposit_income(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.order_financial_adjustments where order_id = p_order and description = 'deposit_kept_auto';
  insert into public.order_financial_adjustments (order_id, adjustment_date, amount, adjustment_type, description)
  select p_order, o.order_date, -sum(t.amount), 'income', 'deposit_kept_auto'
    from public.deposit_transactions t
    join public.orders o on o.id = t.order_id
   where t.order_id = p_order and t.kind = 'shipping_deduction' and t.voided_at is null
   group by o.order_date;
end;
$$;
revoke execute on function public.sync_deposit_income(uuid) from public, anon, authenticated;

create or replace function public.record_deposit(
  p_order uuid, p_kind text, p_amount numeric, p_date date,
  p_method text default null, p_reason text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_amount numeric(12,2);
  v_balance numeric(12,2);
  v_label text;
begin
  if not public.has_perm('orders.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found then
    raise exception 'الطلب غير موجود' using errcode = 'P0001';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then
    raise exception 'اكتب مبلغ أكبر من صفر' using errcode = 'P0001';
  end if;
  v_amount := round(p_amount, 2);
  if p_date is null or p_date > (now() at time zone 'Africa/Cairo')::date then
    raise exception 'تاريخ العملية مينفعش يكون في المستقبل' using errcode = 'P0001';
  end if;

  if p_kind = 'received' then
    if o.order_status in ('cancelled', 'customer_refused', 'returned', 'return_to_sender') then
      raise exception 'الطلب ملغي أو راجع، مينفعش تستلم عليه عربون' using errcode = 'P0001';
    end if;
    if o.deposit_amount + v_amount > o.customer_total_amount then
      raise exception 'العربون أكبر من إجمالي الطلب' using errcode = 'P0001';
    end if;
    v_balance := o.deposit_amount + v_amount;
    v_label := 'استلام عربون ';
  elsif p_kind in ('refund', 'shipping_deduction') then
    if o.order_status = 'delivered' then
      raise exception 'الطلب اتسلم والعربون اتخصم من الإجمالي. أي فلوس تترد سجّلها في «المبلغ المسترد»' using errcode = 'P0001';
    end if;
    if v_amount > o.deposit_amount then
      raise exception 'المبلغ أكبر من العربون المتبقي' using errcode = 'P0001';
    end if;
    if p_reason is null then
      raise exception 'اختار السبب' using errcode = 'P0001';
    end if;
    if p_kind = 'shipping_deduction' and o.shipped_at is null then
      raise exception 'خصم مصاريف الشحن متاح بس لو الشحنة خرجت' using errcode = 'P0001';
    end if;
    v_balance := o.deposit_amount - v_amount;
    v_label := case when p_kind = 'refund' then 'رد عربون للعميل ' else 'خصم مصاريف شحن من العربون ' end;
  else
    raise exception 'حركة غير معروفة' using errcode = 'P0001';
  end if;

  insert into public.deposit_transactions (order_id, kind, amount, happened_on, method, reason, note, user_id, user_name)
  values (p_order, p_kind, v_amount, p_date, nullif(btrim(p_method), ''), p_reason, nullif(btrim(p_note), ''), auth.uid(), public.staff_name());
  perform public.write_order_log(p_order, 'deposit', null, null, null,
    concat_ws(' - ', v_label || v_amount, nullif(btrim(p_method), ''), nullif(btrim(p_note), '')), 'manual');
  update public.orders set deposit_amount = v_balance where id = p_order;
  perform public.sync_deposit_income(p_order);
end;
$$;

-- Settling a cancelled order: the agreed shipping is kept and the rest goes back, both or neither.
create or replace function public.settle_deposit(
  p_order uuid, p_reason text, p_deduction numeric, p_refund numeric, p_date date,
  p_method text default null, p_note text default null)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  if coalesce(p_deduction, 0) <= 0 and coalesce(p_refund, 0) <= 0 then
    raise exception 'اكتب مبلغ الرد أو الخصم' using errcode = 'P0001';
  end if;
  if coalesce(p_deduction, 0) > 0 then
    if p_reason is distinct from 'customer_after_ship' then
      raise exception 'الخصم مسموح بس لو العميل رفض أو ما استلمش بعد خروج الشحنة' using errcode = 'P0001';
    end if;
    perform public.record_deposit(p_order, 'shipping_deduction', p_deduction, p_date, null, p_reason, p_note);
  end if;
  if coalesce(p_refund, 0) > 0 then
    perform public.record_deposit(p_order, 'refund', p_refund, p_date, p_method, p_reason, p_note);
  end if;
end;
$$;

-- A movement typed by mistake is cancelled, not erased.
create or replace function public.void_deposit(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.deposit_transactions%rowtype;
  v_balance numeric(12,2);
begin
  if not (public.has_perm('orders.edit') and public.has_perm('delete')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'اكتب سبب الإلغاء' using errcode = 'P0001';
  end if;
  select * into t from public.deposit_transactions where id = p_id for update;
  if not found or t.voided_at is not null then
    raise exception 'الحركة غير موجودة أو ملغية بالفعل' using errcode = 'P0001';
  end if;
  select deposit_amount + case when t.kind = 'received' then -t.amount else t.amount end
    into v_balance from public.orders where id = t.order_id for update;
  if v_balance < 0 then
    raise exception 'الغي حركة الرد أو الخصم اللي بعدها الأول' using errcode = 'P0001';
  end if;
  update public.deposit_transactions set voided_at = now(), voided_by_name = public.staff_name(), void_reason = btrim(p_reason) where id = p_id;
  perform public.write_order_log(t.order_id, 'deposit', null, null, null, 'إلغاء حركة عربون بمبلغ ' || t.amount || ' - ' || btrim(p_reason), 'manual');
  update public.orders set deposit_amount = v_balance where id = t.order_id;
  perform public.sync_deposit_income(t.order_id);
end;
$$;

create or replace function public.log_deposit_request(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_due numeric(12,2);
begin
  if not public.has_perm('orders.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select deposit_required - deposit_amount into v_due from public.orders where id = p_order;
  if coalesce(v_due, 0) <= 0 then
    raise exception 'مفيش عربون مطلوب على الطلب' using errcode = 'P0001';
  end if;
  perform public.write_order_log(p_order, 'deposit', null, null, null, 'اتطلب من العميل عربون ' || v_due, 'manual');
end;
$$;

create or replace function public.add_order_note(p_order uuid, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_any_perm('orders.edit', 'shipments.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if length(coalesce(btrim(p_note), '')) not between 1 and 500 then
    raise exception 'اكتب الملاحظة (لحد 500 حرف)' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.orders where id = p_order) then
    raise exception 'الطلب غير موجود' using errcode = 'P0001';
  end if;
  perform public.write_order_log(p_order, 'note', null, null, null, p_note, 'manual');
end;
$$;

-- An order that still holds money cannot be deleted.
create or replace function public.trg_orders_before_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and old.deposit_amount > 0 then
    raise exception 'الطلب عليه عربون %. ردّه أو الغي حركته الأول', old.deposit_amount using errcode = 'P0001';
  end if;
  insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, notes)
  select product_id, (now() at time zone 'Africa/Cairo')::date, 'adjustment', -sum(quantity_change), 'عكس حركة الطلب المحذوف ' || old.order_number
    from public.inventory_transactions
   where order_id = old.id and movement_type in ('order_fulfillment', 'order_return')
   group by product_id
  having sum(quantity_change) <> 0;
  return old;
end;
$$;

-- 8) Exchange: the old item coming back -----------------------------------------------------------
alter table public.inventory_transactions drop constraint if exists inventory_transactions_movement_type_check;
alter table public.inventory_transactions add constraint inventory_transactions_movement_type_check
  check (movement_type in ('opening', 'purchase_received', 'manual_in', 'manual_out', 'damaged', 'adjustment',
                           'order_fulfillment', 'order_return', 'defective_return', 'exchange_return'));

create or replace function public.return_items_text(p_order uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select string_agg(p.sku || ' × ' || trim_scale(r.quantity), '، ' order by p.sku)
    from public.order_return_items r join public.products p on p.id = r.product_id
   where r.order_id = p_order
$$;
revoke execute on function public.return_items_text(uuid) from public, anon, authenticated;

create or replace function public.set_return_items(p_order uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_type text;
  v_before text;
  v_after text;
begin
  if not public.has_perm('orders.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  select order_type into v_type from public.orders where id = p_order for update;
  if not found then
    raise exception 'الطلب غير موجود' using errcode = 'P0001';
  end if;
  -- What has already arrived is not rewritten.
  if exists (select 1 from public.order_return_items where order_id = p_order and received_at is not null) then
    return;
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'بيانات غير صحيحة' using errcode = 'P0001';
  end if;
  v_before := public.return_items_text(p_order);
  delete from public.order_return_items where order_id = p_order;
  if v_type = 'exchange' then
    insert into public.order_return_items (order_id, product_id, quantity)
    select p_order, x.product_id, sum(x.quantity)
      from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
     where x.quantity > 0
     group by x.product_id;
  end if;
  v_after := public.return_items_text(p_order);
  if v_after is distinct from v_before then
    perform public.write_order_log(p_order, 'return_item', null, null, null,
      'القطع اللي هترجع من العميل: ' || coalesce(v_after, 'ولا حاجة'), 'manual');
  end if;
end;
$$;

create or replace function public.receive_return_items(p_order uuid, p_condition text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  o public.orders%rowtype;
  v_ids uuid[];
  v_text text;
begin
  if not public.has_any_perm('orders.edit', 'shipments.edit') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if p_condition not in ('good', 'damaged') or p_condition is null then
    raise exception 'حدد حالة القطعة' using errcode = 'P0001';
  end if;
  select * into o from public.orders where id = p_order for update;
  if not found or o.order_type <> 'exchange' then
    raise exception 'ده مش طلب استبدال' using errcode = 'P0001';
  end if;
  if o.order_status not in ('shipped', 'delivered') then
    raise exception 'القطعة القديمة بتتسجل بعد ما الاستبدال يتشحن' using errcode = 'P0001';
  end if;
  with got as (
    update public.order_return_items
       set received_at = now(), condition = p_condition, received_by_name = public.staff_name()
     where order_id = p_order and received_at is null
    returning id
  )
  select array_agg(id) into v_ids from got;
  if v_ids is null then
    raise exception 'مفيش قطع مستنية ترجع على الطلب ده' using errcode = 'P0001';
  end if;
  if p_condition = 'good' then
    insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, order_id, notes)
    select r.product_id, (now() at time zone 'Africa/Cairo')::date, 'exchange_return', sum(r.quantity), p_order,
           'القطعة الراجعة من استبدال ' || o.order_number
      from public.order_return_items r join public.products p on p.id = r.product_id
     where r.id = any(v_ids) and p.deduct_stock_on_fulfillment
     group by r.product_id;
  end if;
  select string_agg(p.sku || ' × ' || trim_scale(r.quantity), '، ') into v_text
    from public.order_return_items r join public.products p on p.id = r.product_id where r.id = any(v_ids);
  perform public.write_order_log(p_order, 'return_item', null, null, null,
    'القطعة القديمة وصلت المخزن ' || case when p_condition = 'good' then '(سليمة، اترجعت للمخزون)' else '(تالفة، ما اتضافتش للمخزون)' end || ': ' || v_text,
    'scan');
  return array_length(v_ids, 1);
end;
$$;

-- 9) Extra AWBs (for example a separate one for picking up the old item) --------------------------
create or replace function public.trg_order_awbs_check()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_other text;
begin
  new.created_by_name := public.staff_name();
  new.created_at := now();
  if exists (select 1 from public.orders where id = new.order_id and bosta_tracking = new.tracking_number)
     or exists (select 1 from public.shipments where order_id = new.order_id and tracking_number = new.tracking_number) then
    raise exception 'رقم التتبع ده متسجل على الطلب بالفعل' using errcode = 'P0001';
  end if;
  select o.order_number into v_other from public.orders o
   where o.id <> new.order_id
     and (o.bosta_tracking = new.tracking_number
          or exists (select 1 from public.shipments s where s.order_id = o.id and s.tracking_number = new.tracking_number))
   limit 1;
  if v_other is not null then
    raise exception 'رقم التتبع ده متسجل على طلب تاني (%)', v_other using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_order_awbs_check on public.order_awbs;
create trigger trg_order_awbs_check before insert on public.order_awbs
for each row execute function public.trg_order_awbs_check();

create or replace function public.trg_order_awbs_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_order_log(new.order_id, 'awb', null, null, new.tracking_number,
      case when new.leg = 'pickup' then 'بوليصة استلام من العميل' else 'بوليصة إرسال للعميل' end, 'manual');
  elsif exists (select 1 from public.orders where id = old.order_id) then
    perform public.write_order_log(old.order_id, 'awb', null, null, old.tracking_number, 'اتشالت البوليصة من الطلب', 'manual');
  end if;
  return null;
end;
$$;
drop trigger if exists trg_order_awbs_log on public.order_awbs;
create trigger trg_order_awbs_log after insert or delete on public.order_awbs
for each row execute function public.trg_order_awbs_log();
revoke execute on function public.trg_order_awbs_check(), public.trg_order_awbs_log(), public.trg_orders_log(),
  public.trg_shipments_log_awb() from public, anon;

-- 10) Bosta: nothing is sent while the deposit is missing, and its status change says where it came from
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
   where id = p_order and bosta_state is null and order_status in ('confirmed', 'preparing')
     and not (deposit_required > 0 and deposit_amount < deposit_required);
  return found;
end;
$$;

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
           order_status = case when order_status = 'confirmed' then 'preparing' else order_status end,
           status_source = 'bosta', status_note = 'اتبعت لبوسطة'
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

revoke execute on function public.record_deposit(uuid, text, numeric, date, text, text, text), public.void_deposit(uuid, text),
  public.log_deposit_request(uuid), public.add_order_note(uuid, text), public.set_return_items(uuid, jsonb),
  public.receive_return_items(uuid, text), public.bosta_claim(uuid), public.bosta_finish(uuid, text, text, text),
  public.settle_deposit(uuid, text, numeric, numeric, date, text, text) from public, anon;
grant execute on function public.record_deposit(uuid, text, numeric, date, text, text, text), public.void_deposit(uuid, text),
  public.log_deposit_request(uuid), public.add_order_note(uuid, text), public.set_return_items(uuid, jsonb),
  public.receive_return_items(uuid, text), public.bosta_claim(uuid), public.bosta_finish(uuid, text, text, text),
  public.settle_deposit(uuid, text, numeric, numeric, date, text, text) to authenticated;

commit;

notify pgrst, 'reload schema';
