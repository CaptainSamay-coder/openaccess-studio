-- Public submissions are allowed, but only the verified project owner can read reviews.
create table if not exists public.openaccess_reviews (
  id bigint generated always as identity primary key,
  email text,
  rating smallint not null check (rating between 1 and 5),
  comment text not null check (char_length(btrim(comment)) between 1 and 1500),
  created_at timestamptz not null default now(),
  constraint openaccess_reviews_email_valid check (
    email is null or (
      char_length(email) <= 254
      and position('@' in email) > 1
      and position('.' in split_part(email, '@', 2)) > 1
    )
  )
);

alter table public.openaccess_reviews enable row level security;
revoke all on table public.openaccess_reviews from anon, authenticated;
grant insert (email, rating, comment) on table public.openaccess_reviews to anon, authenticated;
grant select on table public.openaccess_reviews to authenticated;

drop policy if exists "Anyone can submit a valid review" on public.openaccess_reviews;
create policy "Anyone can submit a valid review"
on public.openaccess_reviews for insert to anon, authenticated
with check (
  rating between 1 and 5
  and char_length(btrim(comment)) between 1 and 1500
  and (
    email is null or (
      char_length(email) <= 254
      and position('@' in email) > 1
      and position('.' in split_part(email, '@', 2)) > 1
    )
  )
);

drop policy if exists "Only admins can read reviews" on public.openaccess_reviews;
create policy "Only admins can read reviews"
on public.openaccess_reviews for select to authenticated
using ((select public.oa_is_admin()));
