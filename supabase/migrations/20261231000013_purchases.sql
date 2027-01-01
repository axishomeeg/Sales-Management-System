-- Axis Home | Purchases and suppliers
--   * an invoice is a draft until the goods are received; receiving adds stock and updates the product cost
--   * supplier payments (in full, part or on account) and returns to the supplier are kept with their dates
--   * buying goods is NOT an expense: profit only feels it through the cost of what was sold
-- Additive only; safe to run more than once. Works without any external integration.

begin;

-- 1) Columns on the tables that already existed --------------------------------------------------
alter table public.suppliers add column if not exists active boolean not null default true;

alter table public.purchases add column if not exists ref_number text;
alter table public.purchases add column if not exists status text not null default 'draft';
alter table public.purchases add column if not exists received_at timestamptz;
alter table public.purchases add column if not exists discount_amount numeric(12,2) not null default 0;
alter table public.purchases add column if not exists extra_costs numeric(12,2) not null default 0;
alter table public.purchases add column if not exists extra_to_supplier boolean not null default true;
alter table public.purchases add column if not exists payment_method text;
alter table public.purchases add column if not exists created_by_name text;
alter table public.purchases add column if not exists updated_at timestamptz not null default now();
alter table public.purchases drop constraint if exists purchases_status_check;
alter table public.purchases add constraint purchases_status_check check (status in ('draft', 'received'));
alter table public.purchases drop constraint if exists purchases_money_check;
alter table public.purchases add constraint purchases_money_check check (discount_amount >= 0 and extra_costs >= 0);
create unique index if not exists uq_purchases_ref on public.purchases(ref_number);
create index if not exists idx_purchases_supplier on public.purchases(supplier_id);

alter table public.purchase_items add column if not exists position int not null default 0;
alter table public.purchase_items add column if not exists landed_unit_cost numeric(12,2);
alter table public.purchase_items add column if not exists cost_before numeric(12,2);
alter table public.purchase_items add column if not exists cost_after numeric(12,2);

alter table public.inventory_transactions drop constraint if exists inventory_transactions_movement_type_check;
alter table public.inventory_transactions add constraint inventory_transactions_movement_type_check
  check (movement_type in ('opening','purchase_received','manual_in','manual_out','damaged','adjustment','order_fulfillment','order_return','defective_return','exchange_return','purchase_return'));

-- 2) New tables ----------------------------------------------------------------------------------
create table if not exists public.purchase_counters (
  year int primary key,
  last_number int not null default 0
);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_id uuid references public.purchases(id) on delete set null,
  kind text not null default 'payment' check (kind in ('payment', 'refund')),
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null,
  method text,
  note text,
  user_name text,
  created_at timestamptz not null default clock_timestamp(),
  voided_at timestamptz,
  voided_by_name text,
  void_reason text
);
create index if not exists idx_supplier_payments_supplier on public.supplier_payments(supplier_id, paid_on);
create index if not exists idx_supplier_payments_purchase on public.supplier_payments(purchase_id);

create table if not exists public.purchase_returns (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  purchase_item_id uuid not null references public.purchase_items(id) on delete cascade,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_value numeric(12,4) not null check (unit_value >= 0),
  returned_on date not null,
  reason text,
  user_name text,
  created_at timestamptz not null default clock_timestamp(),
  voided_at timestamptz,
  voided_by_name text,
  void_reason text
);
create index if not exists idx_purchase_returns_purchase on public.purchase_returns(purchase_id);

-- Supplier invoice photos and documents, kept in the database so the normal backup covers them.
create table if not exists public.purchase_attachments (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.purchases(id) on delete cascade,
  file_name text not null,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes int not null check (size_bytes > 0 and size_bytes <= 1500000),
  data text not null check (length(data) <= 2100000),
  created_by_name text,
  created_at timestamptz not null default now()
);
create index if not exists idx_purchase_attachments_purchase on public.purchase_attachments(purchase_id);

create table if not exists public.purchase_settings (
  id boolean primary key default true check (id),
  cost_method text not null default 'weighted_average' check (cost_method in ('weighted_average', 'last_price', 'manual'))
);
insert into public.purchase_settings (id) values (true) on conflict do nothing;

do $$
declare
  t text;
begin
  foreach t in array array['purchase_counters', 'supplier_payments', 'purchase_returns', 'purchase_attachments', 'purchase_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  foreach t in array array['supplier_payments', 'purchase_returns', 'purchase_attachments', 'purchase_settings'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('drop policy if exists staff_select on public.%I', t);
    execute format('create policy staff_select on public.%I for select to authenticated using ((select public.has_perm(''finance'')))', t);
  end loop;
end $$;
grant update on public.purchase_settings to authenticated;
drop policy if exists staff_update on public.purchase_settings;
create policy staff_update on public.purchase_settings for update to authenticated
  using ((select public.has_perm('finance'))) with check ((select public.has_perm('finance')));
grant insert, delete on public.purchase_attachments to authenticated;
drop policy if exists staff_insert on public.purchase_attachments;
create policy staff_insert on public.purchase_attachments for insert to authenticated
  with check ((select public.has_perm('finance')));
drop policy if exists staff_delete on public.purchase_attachments;
create policy staff_delete on public.purchase_attachments for delete to authenticated
  using ((select public.has_perm('finance')) and (select public.has_perm('delete')));

-- Invoices and their lines change only through the functions below, so stock can never disagree.
revoke insert, update, delete on public.purchases, public.purchase_items from authenticated;

-- A supplier with invoices or payments is stopped, not deleted.
create or replace function public.trg_suppliers_keep_history()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.purchases where supplier_id = old.id)
     or exists (select 1 from public.supplier_payments where supplier_id = old.id) then
    raise exception 'المورد عليه فواتير أو دفعات. أوقفه بدل ما تمسحه' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
drop trigger if exists trg_suppliers_keep_history on public.suppliers;
create trigger trg_suppliers_keep_history before delete on public.suppliers
  for each row execute function public.trg_suppliers_keep_history();

-- 3) Invoices that were typed in before this screen existed ---------------------------------------
do $$
declare
  p record;
  n int;
begin
  for p in select id, purchase_date from public.purchases where ref_number is null order by purchase_date, created_at loop
    insert into public.purchase_counters (year, last_number) values (extract(year from p.purchase_date)::int, 1)
      on conflict (year) do update set last_number = purchase_counters.last_number + 1
      returning last_number into n;
    update public.purchases set
      ref_number = 'PUR-' || to_char(p.purchase_date, 'YY') || '-' || lpad(n::text, 4, '0'),
      status = case when exists (select 1 from public.inventory_transactions t join public.purchase_items i on i.id = t.purchase_item_id where i.purchase_id = p.id)
                    then 'received' else 'draft' end
     where id = p.id;
    insert into public.supplier_payments (supplier_id, purchase_id, amount, paid_on, note)
    select supplier_id, id, amount_paid, purchase_date, 'مسجل قبل تحديث النظام'
      from public.purchases where id = p.id and amount_paid > 0 and supplier_id is not null;
  end loop;
end $$;

-- 4) Totals --------------------------------------------------------------------------------------
create or replace view public.v_purchase_totals with (security_invoker = on) as
select
  p.id, p.ref_number, p.supplier_id, s.name as supplier_name, p.invoice_number, p.purchase_date, p.status, p.payment_method,
  p.discount_amount, p.extra_costs, p.extra_to_supplier, p.created_at,
  coalesce(i.gross, 0) as gross,
  coalesce(i.units, 0) as units,
  coalesce(i.lines, 0) as lines,
  round(coalesce(i.gross, 0) - p.discount_amount + case when p.extra_to_supplier then p.extra_costs else 0 end, 2) as supplier_total,
  coalesce(r.returns_value, 0) as returns_value,
  round(coalesce(i.gross, 0) - p.discount_amount + case when p.extra_to_supplier then p.extra_costs else 0 end - coalesce(r.returns_value, 0), 2) as net_total,
  coalesce(m.paid, 0) as paid,
  round(coalesce(i.gross, 0) - p.discount_amount + case when p.extra_to_supplier then p.extra_costs else 0 end - coalesce(r.returns_value, 0) - coalesce(m.paid, 0), 2) as remaining
from public.purchases p
left join public.suppliers s on s.id = p.supplier_id
left join lateral (
  select sum(round(x.quantity_received * x.unit_cost, 2)) as gross, sum(x.quantity_received) as units, count(*) as lines
    from public.purchase_items x where x.purchase_id = p.id
) i on true
left join lateral (
  select round(sum(x.quantity * x.unit_value), 2) as returns_value
    from public.purchase_returns x where x.purchase_id = p.id and x.voided_at is null
) r on true
left join lateral (
  select sum(case when x.kind = 'payment' then x.amount else -x.amount end) as paid
    from public.supplier_payments x where x.purchase_id = p.id and x.voided_at is null
) m on true;

-- What we owe each supplier: received invoices minus everything paid (on an invoice or on account).
create or replace view public.v_supplier_balances with (security_invoker = on) as
select
  s.id, s.name, s.phone, s.email, s.address, s.notes, s.active,
  coalesce(t.invoices, 0) as invoices,
  coalesce(t.total, 0) as purchases_total,
  coalesce(m.paid, 0) as paid,
  round(coalesce(t.total, 0) - coalesce(m.paid, 0), 2) as due,
  t.last_purchase
from public.suppliers s
left join lateral (
  select count(*) as invoices, sum(v.net_total) as total, max(v.purchase_date) as last_purchase
    from public.v_purchase_totals v where v.supplier_id = s.id and v.status = 'received'
) t on true
left join lateral (
  select sum(case when x.kind = 'payment' then x.amount else -x.amount end) as paid
    from public.supplier_payments x where x.supplier_id = s.id and x.voided_at is null
) m on true;

revoke all on public.v_purchase_totals, public.v_supplier_balances from anon;
grant select on public.v_purchase_totals, public.v_supplier_balances to authenticated;

-- 5) Saving a draft -------------------------------------------------------------------------------
create or replace function public.require_finance(p_delete boolean default false)
returns void
language plpgsql
stable
set search_path = public
as $$
begin
  if not public.has_perm('finance') or (p_delete and not public.has_perm('delete')) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.purchase_save(p_id uuid, p_header jsonb, p_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := p_id;
  v_status text;
  v_supplier uuid := nullif(p_header ->> 'supplier_id', '')::uuid;
  v_date date := nullif(p_header ->> 'purchase_date', '')::date;
  v_discount numeric := coalesce((p_header ->> 'discount_amount')::numeric, 0);
  v_extra numeric := coalesce((p_header ->> 'extra_costs')::numeric, 0);
  v_gross numeric;
  v_year int;
  n int;
begin
  perform public.require_finance();
  if v_date is null then raise exception 'تاريخ الشراء مطلوب' using errcode = 'P0001'; end if;
  if v_id is not null then
    select status into v_status from public.purchases where id = v_id for update;
    if not found then raise exception 'الفاتورة غير موجودة' using errcode = 'P0001'; end if;
    -- After the goods are in, only the paperwork can be corrected; lines need «إلغاء الاستلام» first.
    if v_status = 'received' then
      update public.purchases set invoice_number = nullif(btrim(p_header ->> 'invoice_number'), ''), purchase_date = v_date,
             payment_method = nullif(p_header ->> 'payment_method', ''), notes = nullif(btrim(p_header ->> 'notes'), ''), updated_at = now()
       where id = v_id;
      return v_id;
    end if;
  end if;

  if v_supplier is null or not exists (select 1 from public.suppliers where id = v_supplier) then
    raise exception 'اختار المورد' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then raise exception 'ضيف صنف واحد على الأقل' using errcode = 'P0001'; end if;
  if exists (select 1 from jsonb_to_recordset(p_items) as x(product_id uuid, quantity_received numeric, quantity_defective numeric, unit_cost numeric)
              where x.product_id is null or coalesce(x.quantity_received, 0) < 0 or coalesce(x.quantity_defective, 0) < 0
                 or coalesce(x.quantity_received, 0) + coalesce(x.quantity_defective, 0) <= 0 or x.unit_cost is null or x.unit_cost < 0) then
    raise exception 'كل صنف محتاج منتج وكمية وسعر شراء' using errcode = 'P0001';
  end if;
  select coalesce(sum(round(coalesce(x.quantity_received, 0) * x.unit_cost, 2)), 0) into v_gross
    from jsonb_to_recordset(p_items) as x(quantity_received numeric, unit_cost numeric);
  if v_discount < 0 or v_extra < 0 then raise exception 'الخصم والتكاليف لا يمكن أن تكون بالسالب' using errcode = 'P0001'; end if;
  if v_discount > v_gross then raise exception 'الخصم أكبر من قيمة الأصناف' using errcode = 'P0001'; end if;

  if v_id is null then
    v_year := extract(year from v_date)::int;
    insert into public.purchase_counters (year, last_number) values (v_year, 1)
      on conflict (year) do update set last_number = purchase_counters.last_number + 1
      returning last_number into n;
    insert into public.purchases (supplier_id, purchase_date, ref_number, created_by_name)
    values (v_supplier, v_date, 'PUR-' || to_char(v_date, 'YY') || '-' || lpad(n::text, 4, '0'), public.staff_name())
    returning id into v_id;
  elsif exists (select 1 from public.supplier_payments where purchase_id = v_id and voided_at is null and supplier_id <> v_supplier) then
    raise exception 'الفاتورة عليها دفعة لمورد تاني. الغي الدفعة الأول' using errcode = 'P0001';
  end if;

  update public.purchases set
    supplier_id = v_supplier,
    purchase_date = v_date,
    invoice_number = nullif(btrim(p_header ->> 'invoice_number'), ''),
    payment_method = nullif(p_header ->> 'payment_method', ''),
    discount_amount = v_discount,
    extra_costs = v_extra,
    extra_to_supplier = coalesce((p_header ->> 'extra_to_supplier')::boolean, true),
    notes = nullif(btrim(p_header ->> 'notes'), ''),
    updated_at = now()
  where id = v_id;

  delete from public.purchase_items where purchase_id = v_id;
  insert into public.purchase_items (purchase_id, product_id, unit_cost, quantity_received, quantity_defective, units_per_carton, line_notes, position)
  select v_id, (e.value ->> 'product_id')::uuid, (e.value ->> 'unit_cost')::numeric,
         coalesce((e.value ->> 'quantity_received')::numeric, 0), coalesce((e.value ->> 'quantity_defective')::numeric, 0),
         nullif(e.value ->> 'units_per_carton', '')::numeric, nullif(btrim(e.value ->> 'line_notes'), ''), e.ordinality::int
    from jsonb_array_elements(p_items) with ordinality as e(value, ordinality);
  return v_id;
end;
$$;

-- 6) Cost of a product: today's value on the product and in its price history ----------------------
create or replace function public.set_product_cost(p_product uuid, p_cost numeric, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Africa/Cairo')::date;
  v_old numeric;
  v_price numeric;
  v_disc numeric;
begin
  select purchase_cost, base_sale_price, discounted_sale_price into v_old, v_price, v_disc from public.products where id = p_product for update;
  if v_old is not distinct from p_cost then return; end if;
  -- Orders dated before today keep the old cost, even for a product that never had a price history.
  if not exists (select 1 from public.product_price_history where product_id = p_product) then
    insert into public.product_price_history (product_id, effective_from, purchase_cost, base_sale_price, discounted_sale_price, notes)
    values (p_product, date '2000-01-01', v_old, v_price, v_disc, 'التكلفة قبل أول فاتورة شراء');
  end if;
  select base_sale_price, discounted_sale_price into v_price, v_disc from public.product_price_history
   where product_id = p_product and effective_from <= v_today order by effective_from desc limit 1;
  if not found then
    select base_sale_price, discounted_sale_price into v_price, v_disc from public.products where id = p_product;
  end if;
  insert into public.product_price_history (product_id, effective_from, purchase_cost, base_sale_price, discounted_sale_price, notes)
  values (p_product, v_today, p_cost, v_price, v_disc, p_note)
  on conflict (product_id, effective_from) do update set purchase_cost = excluded.purchase_cost, notes = excluded.notes;
  update public.product_price_history set purchase_cost = p_cost where product_id = p_product and effective_from > v_today;
  update public.products set purchase_cost = p_cost where id = p_product;
end;
$$;
revoke execute on function public.set_product_cost(uuid, numeric, text) from public, anon, authenticated;

create or replace function public.stock_of(p_product uuid)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select p.opening_stock + coalesce((select sum(t.quantity_change) from public.inventory_transactions t where t.product_id = p.id), 0)
    from public.products p where p.id = p_product
$$;
revoke execute on function public.stock_of(uuid) from public, anon, authenticated;

-- 7) Receiving the goods, and undoing it -----------------------------------------------------------
create or replace function public.purchase_receive(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.purchases%rowtype;
  v_gross numeric;
  v_units numeric;
  v_method text;
  r record;
  v_stock numeric;
  v_old numeric;
  v_new numeric;
  v_deducts boolean;
begin
  perform public.require_finance();
  select * into v from public.purchases where id = p_id for update;
  if not found then raise exception 'الفاتورة غير موجودة' using errcode = 'P0001'; end if;
  if v.status = 'received' then raise exception 'البضاعة دي اتستلمت قبل كده' using errcode = 'P0001'; end if;
  select coalesce(sum(round(quantity_received * unit_cost, 2)), 0), coalesce(sum(quantity_received), 0)
    into v_gross, v_units from public.purchase_items where purchase_id = p_id;
  if v_units <= 0 then raise exception 'مفيش كمية سليمة تدخل المخزن' using errcode = 'P0001'; end if;
  select cost_method into v_method from public.purchase_settings;

  -- The discount and the extra costs are shared over the lines by value (by piece when everything is free).
  update public.purchase_items set landed_unit_cost = round(
      case when v_gross > 0 then unit_cost * (v_gross - v.discount_amount + v.extra_costs) / v_gross
           else v.extra_costs / v_units end, 2)
   where purchase_id = p_id;

  for r in
    select product_id, sum(quantity_received) as qty, sum(quantity_received * landed_unit_cost) as value
      from public.purchase_items where purchase_id = p_id and quantity_received > 0 group by product_id order by product_id
  loop
    select purchase_cost, deduct_stock_on_fulfillment into v_old, v_deducts from public.products where id = r.product_id for update;
    v_stock := public.stock_of(r.product_id);
    v_new := case
      when v_method = 'manual' then v_old
      -- An average needs a real old cost and a stock count that goes down when orders ship.
      when v_method = 'last_price' or v_stock <= 0 or v_old <= 0 or not v_deducts then round(r.value / r.qty, 2)
      else round((v_stock * v_old + r.value) / (v_stock + r.qty), 2)
    end;
    insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, purchase_item_id, notes)
    select product_id, (now() at time zone 'Africa/Cairo')::date, 'purchase_received', quantity_received, id, 'فاتورة شراء ' || v.ref_number
      from public.purchase_items where purchase_id = p_id and product_id = r.product_id and quantity_received > 0;
    update public.purchase_items set cost_before = v_old, cost_after = v_new where purchase_id = p_id and product_id = r.product_id;
    perform public.set_product_cost(r.product_id, v_new, 'من فاتورة شراء ' || v.ref_number);
  end loop;

  update public.purchases set status = 'received', received_at = now(), updated_at = now() where id = p_id;
end;
$$;

create or replace function public.purchase_unreceive(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v public.purchases%rowtype;
  r record;
begin
  perform public.require_finance();
  select * into v from public.purchases where id = p_id for update;
  if not found or v.status <> 'received' then raise exception 'الفاتورة مش مستلمة' using errcode = 'P0001'; end if;
  if exists (select 1 from public.purchase_returns where purchase_id = p_id and voided_at is null) then
    raise exception 'فيه مرتجع للمورد على الفاتورة دي. الغيه الأول' using errcode = 'P0001';
  end if;
  for r in
    select product_id, sum(quantity_received) as qty, max(cost_before) as cost_before, max(cost_after) as cost_after
      from public.purchase_items where purchase_id = p_id and quantity_received > 0 group by product_id order by product_id
  loop
    insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, notes)
    values (r.product_id, (now() at time zone 'Africa/Cairo')::date, 'adjustment', -r.qty, 'إلغاء استلام فاتورة ' || v.ref_number);
    -- The cost goes back only if nothing has changed it since this receipt.
    if r.cost_before is not null and exists (select 1 from public.products where id = r.product_id and purchase_cost = r.cost_after) then
      perform public.set_product_cost(r.product_id, r.cost_before, 'إلغاء استلام فاتورة ' || v.ref_number);
    end if;
  end loop;
  update public.purchase_items set landed_unit_cost = null, cost_before = null, cost_after = null where purchase_id = p_id;
  update public.purchases set status = 'draft', received_at = null, updated_at = now() where id = p_id;
end;
$$;

create or replace function public.purchase_delete(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.require_finance(true);
  perform 1 from public.purchases where id = p_id and status = 'draft' for update;
  if not found then raise exception 'الفاتورة المستلمة متتمسحش. الغي الاستلام الأول' using errcode = 'P0001'; end if;
  if exists (select 1 from public.supplier_payments where purchase_id = p_id and voided_at is null) then
    raise exception 'الفاتورة عليها دفعات. الغي الدفعات الأول' using errcode = 'P0001';
  end if;
  delete from public.purchases where id = p_id;
end;
$$;

-- 8) Returning goods to the supplier ---------------------------------------------------------------
create or replace function public.purchase_return(p_item uuid, p_quantity numeric, p_date date, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i public.purchase_items%rowtype;
  v public.purchases%rowtype;
  v_gross numeric;
begin
  perform public.require_finance();
  select * into i from public.purchase_items where id = p_item;
  if not found then raise exception 'الصنف غير موجود' using errcode = 'P0001'; end if;
  select * into v from public.purchases where id = i.purchase_id for update;
  select * into i from public.purchase_items where id = p_item;
  if v.status <> 'received' then raise exception 'استلم الفاتورة الأول' using errcode = 'P0001'; end if;
  if p_date is null then raise exception 'تاريخ المرتجع مطلوب' using errcode = 'P0001'; end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity > i.quantity_received - i.quantity_returned then
    raise exception 'الكمية لازم تكون من 1 لحد %', (i.quantity_received - i.quantity_returned)::float8 using errcode = 'P0001';
  end if;
  if p_quantity > public.stock_of(i.product_id) then
    raise exception 'الرصيد الحالي (%) أقل من الكمية المرتجعة', public.stock_of(i.product_id)::float8 using errcode = 'P0001';
  end if;
  select sum(round(quantity_received * unit_cost, 2)) into v_gross from public.purchase_items where purchase_id = v.id;
  insert into public.purchase_returns (purchase_id, purchase_item_id, quantity, unit_value, returned_on, reason, user_name)
  values (v.id, i.id, p_quantity, round(case when v_gross > 0 then i.unit_cost * (v_gross - v.discount_amount) / v_gross else 0 end, 4), p_date, nullif(btrim(p_reason), ''), public.staff_name());
  update public.purchase_items set quantity_returned = quantity_returned + p_quantity where id = i.id;
  insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, purchase_item_id, notes)
  values (i.product_id, p_date, 'purchase_return', -p_quantity, i.id, 'مرتجع للمورد من فاتورة ' || v.ref_number);
end;
$$;

create or replace function public.purchase_return_void(p_return uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.purchase_returns%rowtype;
  v_product uuid;
  v_ref text;
begin
  perform public.require_finance(true);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'اكتب سبب الإلغاء' using errcode = 'P0001'; end if;
  select * into r from public.purchase_returns where id = p_return and voided_at is null for update;
  if not found then raise exception 'المرتجع ده مش موجود أو ملغي' using errcode = 'P0001'; end if;
  select ref_number into v_ref from public.purchases where id = r.purchase_id for update;
  select product_id into v_product from public.purchase_items where id = r.purchase_item_id;
  update public.purchase_returns set voided_at = now(), voided_by_name = public.staff_name(), void_reason = btrim(p_reason) where id = r.id;
  update public.purchase_items set quantity_returned = quantity_returned - r.quantity where id = r.purchase_item_id;
  insert into public.inventory_transactions (product_id, transaction_date, movement_type, quantity_change, purchase_item_id, notes)
  values (v_product, (now() at time zone 'Africa/Cairo')::date, 'adjustment', r.quantity, r.purchase_item_id, 'إلغاء مرتجع المورد من فاتورة ' || v_ref);
end;
$$;

-- 9) Money paid to (or given back by) a supplier ---------------------------------------------------
create or replace function public.supplier_pay(p_supplier uuid, p_purchase uuid, p_kind text, p_amount numeric, p_date date, p_method text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_supplier uuid := p_supplier;
  v_remaining numeric;
begin
  perform public.require_finance();
  if p_kind not in ('payment', 'refund') then raise exception 'نوع الحركة غير معروف' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'اكتب المبلغ' using errcode = 'P0001'; end if;
  if p_date is null then raise exception 'تاريخ الدفع مطلوب' using errcode = 'P0001'; end if;
  if p_purchase is not null then
    select supplier_id into v_supplier from public.purchases where id = p_purchase for update;
    if not found or v_supplier is null then raise exception 'الفاتورة غير موجودة' using errcode = 'P0001'; end if;
    select remaining into v_remaining from public.v_purchase_totals where id = p_purchase;
  else
    perform 1 from public.suppliers where id = v_supplier for update;
    if not found then raise exception 'المورد غير موجود' using errcode = 'P0001'; end if;
    select due into v_remaining from public.v_supplier_balances where id = v_supplier;
  end if;
  if p_kind = 'payment' and p_purchase is not null and p_amount > v_remaining + 0.001 then
    raise exception 'المبلغ أكبر من المتبقي على الفاتورة (%)', greatest(v_remaining, 0) using errcode = 'P0001';
  end if;
  if p_kind = 'refund' and p_amount > -v_remaining + 0.001 then
    raise exception 'مفيش رصيد لينا عند المورد بالمبلغ ده' using errcode = 'P0001';
  end if;
  insert into public.supplier_payments (supplier_id, purchase_id, kind, amount, paid_on, method, note, user_name)
  values (v_supplier, p_purchase, p_kind, round(p_amount, 2), p_date, nullif(p_method, ''), nullif(btrim(p_note), ''), public.staff_name());
  update public.purchases set amount_paid = (select coalesce(paid, 0) from public.v_purchase_totals where id = p_purchase) where id = p_purchase;
end;
$$;

create or replace function public.supplier_payment_void(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purchase uuid;
begin
  perform public.require_finance(true);
  if coalesce(btrim(p_reason), '') = '' then raise exception 'اكتب سبب الإلغاء' using errcode = 'P0001'; end if;
  update public.supplier_payments set voided_at = now(), voided_by_name = public.staff_name(), void_reason = btrim(p_reason)
   where id = p_id and voided_at is null returning purchase_id into v_purchase;
  if not found then raise exception 'الحركة دي مش موجودة أو ملغية' using errcode = 'P0001'; end if;
  update public.purchases set amount_paid = (select coalesce(paid, 0) from public.v_purchase_totals where id = v_purchase) where id = v_purchase;
end;
$$;

revoke execute on function
  public.purchase_save(uuid, jsonb, jsonb), public.purchase_receive(uuid), public.purchase_unreceive(uuid), public.purchase_delete(uuid),
  public.purchase_return(uuid, numeric, date, text), public.purchase_return_void(uuid, text),
  public.supplier_pay(uuid, uuid, text, numeric, date, text, text), public.supplier_payment_void(uuid, text)
  from public, anon;
grant execute on function
  public.purchase_save(uuid, jsonb, jsonb), public.purchase_receive(uuid), public.purchase_unreceive(uuid), public.purchase_delete(uuid),
  public.purchase_return(uuid, numeric, date, text), public.purchase_return_void(uuid, text),
  public.supplier_pay(uuid, uuid, text, numeric, date, text, text), public.supplier_payment_void(uuid, text)
  to authenticated;

commit;

notify pgrst, 'reload schema';
