-- Seed data generated from the Axis Home workbook (governorates, expense categories, Bosta base prices).
-- Safe to re-run: uses ON CONFLICT DO NOTHING.

insert into public.governorates (name) values
  ('القاهرة'),
  ('الجيزة'),
  ('الإسكندرية'),
  ('القليوبية'),
  ('الشرقية'),
  ('الدقهلية'),
  ('الغربية'),
  ('المنوفية'),
  ('البحيرة'),
  ('كفر الشيخ'),
  ('دمياط'),
  ('بورسعيد'),
  ('الإسماعيلية'),
  ('السويس'),
  ('الفيوم'),
  ('بني سويف'),
  ('المنيا'),
  ('أسيوط'),
  ('سوهاج'),
  ('قنا'),
  ('الأقصر'),
  ('أسوان'),
  ('البحر الأحمر'),
  ('الوادي الجديد'),
  ('مطروح'),
  ('شمال سيناء'),
  ('جنوب سيناء'),
  ('الساحل الشمالي')
on conflict (name) do nothing;

insert into public.expense_categories (name) values
  ('إعلانات وتسويق'),
  ('رواتب'),
  ('اشتراكات وبرامج'),
  ('تغليف وتعبئة'),
  ('مصروفات تشغيلية'),
  ('مصروفات إدارية'),
  ('مصروفات أخرى')
on conflict (name) do nothing;

insert into public.shipping_carriers (name, notes, return_standalone) values ('بوسطة', 'أسعار الأساس بدون ضريبة ورسوم فتح الشحنة؛ أكمل سعر الشحن على العميل لكل محافظة', true)
on conflict (name) do nothing;

-- An earlier version of this file dated the starting prices 2027-01-01, so older orders found no price.
update public.shipping_rates sr
   set effective_from = date '2020-01-01'
  from public.shipping_carriers c
 where c.id = sr.carrier_id and c.name = 'بوسطة' and sr.effective_from = date '2027-01-01'
   and sr.notes in ('القاهرة والجيزة', 'الإسكندرية', 'الدلتا والقناة والبحيرة والقليوبية', 'الصعيد القريب',
                    'الصعيد البعيد ومطروح', 'سيناء والوادي الجديد', 'الساحل الشمالي')
   and not exists (select 1 from public.shipping_rates o where o.carrier_id = sr.carrier_id
                    and o.governorate_id = sr.governorate_id and o.effective_from < sr.effective_from);

-- Bosta base prices per governorate (delivery, returned shipment, pickup from customer, exchange). Tax 14%. Customer price and opening fee are left at 0 for you to fill in.
insert into public.shipping_rates (carrier_id, governorate_id, effective_from, delivery_base_cost, opening_fee, tax_rate, customer_shipping_price, return_base_cost, exchange_base_cost, pickup_base_cost, notes)
select c.id, g.id, date '2020-01-01', v.d, 0, 0.14, 0, v.r, v.x, v.p, v.region
from (values
  ('القاهرة', 87, 75, 98, 103, 'القاهرة والجيزة'),
  ('الجيزة', 87, 75, 98, 103, 'القاهرة والجيزة'),
  ('الإسكندرية', 94, 82, 105, 111, 'الإسكندرية'),
  ('القليوبية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('الشرقية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('الدقهلية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('الغربية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('المنوفية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('البحيرة', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('كفر الشيخ', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('دمياط', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('بورسعيد', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('الإسماعيلية', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('السويس', 100, 89, 112, 117, 'الدلتا والقناة والبحيرة والقليوبية'),
  ('الفيوم', 118, 107, 130, 135, 'الصعيد القريب'),
  ('بني سويف', 118, 107, 130, 135, 'الصعيد القريب'),
  ('المنيا', 118, 107, 130, 135, 'الصعيد القريب'),
  ('أسيوط', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('سوهاج', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('قنا', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('الأقصر', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('أسوان', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('البحر الأحمر', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('الوادي الجديد', 156, 144, 167, 173, 'سيناء والوادي الجديد'),
  ('مطروح', 135, 123, 146, 152, 'الصعيد البعيد ومطروح'),
  ('شمال سيناء', 156, 144, 167, 173, 'سيناء والوادي الجديد'),
  ('جنوب سيناء', 156, 144, 167, 173, 'سيناء والوادي الجديد'),
  ('الساحل الشمالي', 138, 126, 150, 155, 'الساحل الشمالي')
) as v(gov, d, r, p, x, region)
join public.governorates g on g.name = v.gov
join public.shipping_carriers c on c.name = 'بوسطة'
where not exists (select 1 from public.shipping_rates sr where sr.carrier_id = c.id and sr.governorate_id = g.id);
