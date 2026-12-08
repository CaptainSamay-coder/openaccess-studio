-- Repair the owner admin check for projects where the owner is confirmed but
-- the app_metadata claim was not present in an older access token.
-- This function returns only a boolean; it does not expose auth.users rows.
create or replace function public.oa_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users as owner_user
    where owner_user.id = (select auth.uid())
      and lower(coalesce(owner_user.email, '')) = 'captainsamay@gmail.com'
      and owner_user.email_confirmed_at is not null
  );
$$;

revoke all on function public.oa_is_admin() from public, anon;
grant execute on function public.oa_is_admin() to authenticated;

-- Keep the trusted claim up to date for the rest of the application too.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(coalesce(email, '')) = 'captainsamay@gmail.com'
  and email_confirmed_at is not null;

notify pgrst, 'reload schema';
