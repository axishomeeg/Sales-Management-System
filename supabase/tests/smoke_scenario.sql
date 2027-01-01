insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'smoke@test.local') on conflict do nothing;
insert into public.staff_members (user_id, is_admin) values ('00000000-0000-0000-0000-000000000001', true) on conflict (user_id) do update set is_admin = true;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';
set role authenticated;
insert into customers (full_name, primary_phone, governorate_id) select 'أحمد', '01012345678', id from governorates where name='القاهرة';
insert into customers (full_name, primary_phone) values ('منى','01099999999');
insert into products (sku, product_name, variant_name, purchase_cost, base_sale_price, opening_stock) values ('P1','مخدة','طبية',100,250,10);
insert into orders (order_date, customer_id, order_status, customer_total_amount, additional_adjustment)
 select date '2027-12-10', id, 'new', 0, 0 from customers where primary_phone='01012345678';
insert into orders (order_date, customer_id, order_status) select date '2027-12-11', id, 'new' from customers where primary_phone='01012345678';
insert into orders (order_date, customer_id, order_status) select date '2027-11-30', id, 'new' from customers where primary_phone='01012345678';
select order_number, order_status from orders order by order_number;
select replace_order_items(o.id, jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', 2, 'unit_sale_price', 250, 'discount_amount', 20, 'special_price', false)))
  from orders o, products p where o.order_number='AX27-12-001';
update orders set order_status='shipped' where order_number='AX27-12-001';
select p.sku, v.current_stock from v_inventory_balances v join products p on p.id=v.product_id;
insert into shipments (order_id, shipment_type, actual_delivery_cost, customer_shipping_charge, business_shipping_support) select id,'delivery',80,55,25 from orders where order_number='AX27-12-001';
update orders set order_status='delivered' where order_number='AX27-12-001';
select p.sku, v.current_stock from v_inventory_balances v join products p on p.id=v.product_id;
select customer_code, internal_delivery_rate, customer_type, first_order_at, last_order_at from customers order by customer_code;
select order_number, products_revenue, products_cost, actual_shipping_cost, shipping_collected, estimated_order_profit from v_order_financials order by order_number;
-- return flow
-- a parcel that comes back must say whether the customer paid the FlexShip fee
update orders set order_status='return_to_sender', flex_paid=false, additional_adjustment=-100 where order_number='AX27-12-002';
update orders set order_status='delivered' where order_number='AX27-11-001' ;
select order_number, loss_amount from v_order_losses l join orders o on o.id=l.order_id order by 1;
select customer_code, internal_delivery_rate, customer_type from customers where primary_phone='01012345678';
insert into expenses (expense_date, description, amount) values ('2027-12-05','إعلانات',500);
select to_char(month_start,'YYYY-MM') m, orders_count, delivered_count, returned_count, sales, order_profit, losses, expenses, net_profit from v_monthly_summary order by 1;
-- edit items qty 2 -> 3 (lines and stock change together)
select replace_order_items(o.id, jsonb_build_array(jsonb_build_object('product_id', p.id, 'quantity', 3, 'unit_sale_price', 250, 'discount_amount', 20, 'special_price', false)))
  from orders o, products p where o.order_number='AX27-12-001';
select p.sku, v.current_stock from v_inventory_balances v join products p on p.id=v.product_id;
-- back to returned status and delete
update orders set order_status='cancelled' where order_number='AX27-12-001';
select p.sku, v.current_stock from v_inventory_balances v join products p on p.id=v.product_id;
update orders set order_status='shipped' where order_number='AX27-12-001';
delete from orders where order_number='AX27-12-001';
select p.sku, v.current_stock from v_inventory_balances v join products p on p.id=v.product_id;
select count(*) adj from order_financial_adjustments;
-- follow-ups: postpone day, shipping stamp, 7-day alert
update orders set order_status='postponed', follow_up_date=current_date - 1 where order_number='AX27-12-002';
select order_number, kind, is_due from v_order_alerts order by 1;
update orders set order_status='shipped' where order_number='AX27-12-002';
select order_number, shipped_at is not null as stamped from orders where order_number='AX27-12-002';
select count(*) as alerts_right_after_shipping from v_order_alerts;
update orders set shipped_at = now() - interval '8 days' where order_number='AX27-12-002';
select order_number, kind, days_shipped from v_order_alerts;
update orders set order_status='delivered' where order_number='AX27-12-002';
select count(*) as alerts_after_delivery from v_order_alerts;
reset role;
set role anon;
select count(*) from customers;
