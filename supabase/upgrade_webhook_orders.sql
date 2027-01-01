-- Axis Home | the store webhook adds the order itself, as «new», the moment it arrives
--   * no open screen and no button needed; the store order is still kept in inbound_orders
--   * only our own web server can call these: it proves the webhook address AND its own key
--   * what cannot become an order (unknown product, bad mobile) stays in the inbox for a person
-- Additive only; safe to run more than once. Needs migration 15.

begin;

create or replace function public.channel_verified(p_provider text, p_token text, p_key text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.sales_channels
     where provider = p_provider and enabled
       and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
       and key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex'))
$$;
revoke execute on function public.channel_verified(text, text, text) from public, anon, authenticated;

-- What the web server needs to read a store order. Null when adding by itself is switched off for this store.
create or replace function public.channel_context(p_provider text, p_token text, p_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.channel_verified(p_provider, p_token, p_key) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.sales_channels where provider = p_provider and auto_add) then
    return null;
  end if;
  return jsonb_build_object(
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sku', sku, 'product_name', product_name, 'variant_name', variant_name))
                            from public.products where active), '[]'::jsonb),
    'governorates', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by id) from public.governorates), '[]'::jsonb),
    'carriers', coalesce((select jsonb_agg(id) from public.shipping_carriers where active), '[]'::jsonb),
    'default_carrier', (select config ->> 'carrier_id' from public.integration_settings where provider = 'bosta'),
    'rates', coalesce((select jsonb_agg(to_jsonb(r)) from public.shipping_rates r), '[]'::jsonb));
end;
$$;

-- Turns a waiting store order into a «new» order: customer, order, lines and shipment, all or nothing.
-- Returns the order number, or null when there is nothing waiting under this store id (already added or ignored).
create or replace function public.channel_create_order(p_provider text, p_token text, p_key text, p_external_id text, p_order jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_in public.inbound_orders%rowtype;
  v_date date := (now() at time zone 'Africa/Cairo')::date;
  v_phone text := p_order ->> 'phone';
  v_governorate bigint := (p_order ->> 'governorate_id')::bigint;
  v_customer uuid;
  v_order uuid;
  v_number text;
  v_duplicate text;
  v_lines int;
  v_ship jsonb := p_order -> 'shipment';
begin
  if not public.channel_verified(p_provider, p_token, p_key)
     or not exists (select 1 from public.sales_channels where provider = p_provider and auto_add) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- The lock makes a repeated delivery, or the inbox screen, wait and then find it already added.
  select * into v_in from public.inbound_orders
   where provider = p_provider and external_id = left(p_external_id, 100) and status = 'pending'
     for update;
  if not found then
    return null;
  end if;
  if coalesce(v_phone, '') !~ '^01[0125][0-9]{8}$' then
    raise exception 'bad phone';
  end if;

  select o.order_number into v_duplicate
    from public.orders o join public.customers c on c.id = o.customer_id
   where c.primary_phone = v_phone
     and o.order_status in ('new', 'confirmed', 'awaiting_payment', 'postponed', 'preparing')
     and o.created_at >= now() - interval '48 hours'
   order by o.created_at desc limit 1;

  insert into public.customers (primary_phone, full_name, governorate_id, area, address)
  values (v_phone, nullif(v_in.full_name, ''), v_governorate, nullif(p_order ->> 'area', ''), nullif(v_in.address, ''))
  on conflict (primary_phone) do update set
    full_name = coalesce(excluded.full_name, customers.full_name),
    -- a new address replaces the old place entirely, so a parcel is never sent to the old governorate
    governorate_id = case when excluded.address is null then coalesce(excluded.governorate_id, customers.governorate_id) else excluded.governorate_id end,
    area = case when excluded.address is null then coalesce(excluded.area, customers.area) else excluded.area end,
    address = coalesce(excluded.address, customers.address),
    bosta_district_id = case
      when (excluded.address is not null and excluded.address is distinct from customers.address)
        or (excluded.governorate_id is not null and excluded.governorate_id is distinct from customers.governorate_id) then null
      else customers.bosta_district_id end
  returning id into v_customer;

  insert into public.orders (order_date, customer_id, order_type, order_status, source, shipping_offer_type,
                             shipping_customer_charge, shipping_customer_paid_amount, discount_amount, customer_total_amount,
                             customer_note, notes, status_source, status_note)
  values (v_date, v_customer, 'normal', 'new', 'store', p_order ->> 'shipping_offer_type',
          (p_order ->> 'shipping_customer_charge')::numeric, (p_order ->> 'advance_paid')::numeric,
          (p_order ->> 'discount')::numeric, (p_order ->> 'total')::numeric,
          nullif(v_in.note, ''),
          concat_ws(' — ', nullif(p_order ->> 'notes', ''),
                    case when v_duplicate is not null then 'راجع: ممكن يكون مكرر مع ' || v_duplicate end),
          'external', 'وصل من المتجر')
  returning id, order_number into v_order, v_number;

  insert into public.order_items (order_id, product_id, quantity, unit_sale_price, unit_purchase_cost, discount_amount, special_price, created_at)
  select v_order, x.product_id, x.quantity, x.unit_sale_price,
         coalesce((select h.purchase_cost from public.product_price_history h
                    where h.product_id = p.id and h.effective_from <= v_date order by h.effective_from desc limit 1),
                  p.purchase_cost),
         x.discount_amount,
         abs(x.unit_sale_price - coalesce(
           (select coalesce(h.discounted_sale_price, h.base_sale_price) from public.product_price_history h
             where h.product_id = p.id and h.effective_from <= v_date order by h.effective_from desc limit 1),
           p.discounted_sale_price, p.base_sale_price)) > 0.005,
         clock_timestamp()
    from jsonb_to_recordset(p_order -> 'items') as x(product_id uuid, quantity numeric, unit_sale_price numeric, discount_amount numeric)
    join public.products p on p.id = x.product_id;
  get diagnostics v_lines = row_count;
  if v_lines = 0 or v_lines <> jsonb_array_length(p_order -> 'items') then
    raise exception 'bad items';
  end if;

  if jsonb_typeof(v_ship) = 'object' then
    insert into public.shipments (order_id, carrier_id, governorate_id, shipment_type, shipment_status,
                                  actual_delivery_cost, customer_shipping_charge, business_shipping_support, rate_snapshot)
    values (v_order, (v_ship ->> 'carrier_id')::uuid, v_governorate, 'delivery', 'pending',
            (v_ship ->> 'actual_delivery_cost')::numeric, (v_ship ->> 'customer_shipping_charge')::numeric,
            (v_ship ->> 'business_shipping_support')::numeric, coalesce(v_ship -> 'rate_snapshot', '{}'::jsonb));
  end if;

  update public.inbound_orders set status = 'imported', order_id = v_order, handled_at = now(), error = null where id = v_in.id;
  return v_number;
end;
$$;

revoke execute on function public.channel_context(text, text, text), public.channel_create_order(text, text, text, text, jsonb) from public;
grant execute on function public.channel_context(text, text, text), public.channel_create_order(text, text, text, text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';

commit;
