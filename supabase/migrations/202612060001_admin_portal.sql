-- Cloud profiles for OpenAccess Studio. Reviews are sent through the user's email app.
-- User credentials stay in Supabase Auth; this schema never stores passwords.

create table if not exists public.openaccess_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

-- Only a verified account for the project owner's address receives the admin claim.
-- The address is kept in this server-side migration, not in the distributed app.
create or replace function public.oa_assign_owner_admin_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) = 'captainsamay@gmail.com' and new.email_confirmed_at is not null then
    new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb;
  elsif lower(coalesce(new.email, '')) <> 'captainsamay@gmail.com'
      and coalesce(new.raw_app_meta_data ->> 'role', '') = 'admin' then
    new.raw_app_meta_data := new.raw_app_meta_data - 'role';
  end if;
  return new;
end;
$$;

drop trigger if exists oa_assign_owner_admin_role_insert on auth.users;
drop trigger if exists oa_assign_owner_admin_role_update on auth.users;
create trigger oa_assign_owner_admin_role_insert
before insert on auth.users
for each row execute function public.oa_assign_owner_admin_role();
create trigger oa_assign_owner_admin_role_update
before update on auth.users
for each row execute function public.oa_assign_owner_admin_role();

-- Also promote the owner if the verified Auth account already exists.
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"admin"}'::jsonb
where lower(email) = 'captainsamay@gmail.com'
  and email_confirmed_at is not null;

create or replace function public.oa_sync_auth_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.openaccess_profiles (id, email, created_at)
  values (new.id, coalesce(new.email, ''), coalesce(new.created_at, now()))
  on conflict (id) do update set email = excluded.email;
  return new;
end;
$$;

drop trigger if exists oa_auth_user_profile on auth.users;
create trigger oa_auth_user_profile
after insert or update on auth.users
for each row execute function public.oa_sync_auth_profile();

insert into public.openaccess_profiles (id, email, created_at)
select id, coalesce(email, ''), created_at from auth.users
on conflict (id) do update set email = excluded.email;

create or replace function public.oa_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

alter table public.openaccess_profiles enable row level security;
revoke all on table public.openaccess_profiles from anon, authenticated;
grant select on table public.openaccess_profiles to authenticated;

drop policy if exists "Users read own profile or admin reads all" on public.openaccess_profiles;
create policy "Users read own profile or admin reads all"
on public.openaccess_profiles for select to authenticated
using (id = (select auth.uid()) or (select public.oa_is_admin()));


