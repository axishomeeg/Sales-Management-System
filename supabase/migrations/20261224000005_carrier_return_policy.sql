-- Axis Home | Per-carrier return pricing policy
-- return_standalone = true  → the carrier bills a returned parcel ONLY at the return price (e.g. Bosta);
--                             the delivery price is not charged on top.
-- return_standalone = false → a returned order costs delivery price + return price (the workbook default).
begin;
alter table public.shipping_carriers
  add column if not exists return_standalone boolean not null default false;
commit;

-- PostgREST caches the schema: without this the API says "Could not find the 'return_standalone' column ... in the schema cache"
notify pgrst, 'reload schema';
