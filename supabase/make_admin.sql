-- Axis Home | First administrator (run once, AFTER creating the user in Authentication > Users).
-- 1) Replace the email below with yours.   2) Press Run.   You should see one row with is_admin = true.
-- Everyone else is added from inside the app: "فريق العمل والصلاحيات".

insert into public.staff_members (user_id, email, is_admin, active)
select id, lower(email), true, true
  from auth.users
 where lower(email) = lower('you@example.com')      -- <<< your email here
on conflict (user_id) do update set is_admin = true, active = true, email = excluded.email
returning email, is_admin;
