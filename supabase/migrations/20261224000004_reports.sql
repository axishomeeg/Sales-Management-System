-- Axis Home | Reporting views
-- Accounting rules (same as the Excel workbook):
--   order profit  = products after discount - product cost - actual shipping + shipping collected   (delivered normal orders only)
--   losses        = returned: actual shipping (+ return fees) + extras; cancelled/customer refused: extras only;
--                   exchange/return orders: net shipping cost (actual - collected) when delivered
--   net profit    = order profit - losses - operating expenses.  Purchases are NOT cost of goods and never enter profit.

begin;

create or replace view public.v_order_losses with (security_invoker = on) as
select
  f.order_id,
  f.order_date,
  case
    when f.order_type = 'normal' and f.order_status in ('returned', 'return_to_sender')
      then f.actual_shipping_cost + f.extra_costs - f.additional_income
    when f.order_type = 'normal' and f.order_status in ('cancelled', 'customer_refused')
      then f.extra_costs - f.additional_income
    when f.order_type <> 'normal' and f.order_status = 'delivered'
      then f.actual_shipping_cost - f.shipping_collected + f.extra_costs - f.additional_income
    when f.order_type <> 'normal' and f.order_status in ('returned', 'return_to_sender')
      then f.actual_shipping_cost + f.extra_costs - f.additional_income
    when f.order_type <> 'normal' and f.order_status in ('cancelled', 'customer_refused')
      then f.extra_costs - f.additional_income
    else 0
  end as loss_amount
from public.v_order_financials f;

create or replace view public.v_monthly_summary with (security_invoker = on) as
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

create or replace view public.v_top_products with (security_invoker = on) as
select
  p.id as product_id, p.sku, p.product_name, p.variant_name,
  sum(oi.quantity) as units_sold,
  sum(oi.quantity * oi.unit_sale_price - oi.discount_amount) as revenue
from public.order_items oi
join public.orders o on o.id = oi.order_id and o.order_type = 'normal' and o.order_status = 'delivered'
join public.products p on p.id = oi.product_id
group by p.id, p.sku, p.product_name, p.variant_name;

revoke all on public.v_order_losses, public.v_monthly_summary, public.v_top_products from anon;
-- these views are created after migration 02, so grant them here
grant select on public.v_order_losses, public.v_monthly_summary, public.v_top_products to authenticated;

commit;

notify pgrst, 'reload schema';
