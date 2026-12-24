-- Run only after the FEOL owner has registered and confirmed their Supabase Auth account.
-- Replace the email below with the exact verified owner email.
insert into public.staff_roles (user_id, role, permissions)
select id, 'owner', '{"all":true}'::jsonb
from auth.users
where lower(email) = lower('OWNER_EMAIL_HERE')
on conflict (user_id) do update set role='owner', permissions='{"all":true}'::jsonb, updated_at=now();

-- Verify exactly one owner account was assigned:
select u.email, r.role, r.permissions
from public.staff_roles r join auth.users u on u.id=r.user_id
where r.role='owner';
