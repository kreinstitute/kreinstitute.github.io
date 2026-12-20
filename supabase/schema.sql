-- KREI member profile foundation
-- Run this script in Supabase Dashboard > SQL Editor.
-- Private member data is scoped to the authenticated user through RLS.

create table if not exists public.member_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  profile_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint member_profiles_display_name_length
    check (display_name is null or char_length(display_name) <= 80),
  constraint member_profiles_data_object
    check (jsonb_typeof(profile_data) = 'object')
);

alter table public.member_profiles enable row level security;

revoke all on table public.member_profiles from anon;
grant select, insert, update, delete on table public.member_profiles to authenticated;

drop policy if exists "Members can read their own profile" on public.member_profiles;
create policy "Members can read their own profile"
  on public.member_profiles
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Members can create their own profile" on public.member_profiles;
create policy "Members can create their own profile"
  on public.member_profiles
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Members can update their own profile" on public.member_profiles;
create policy "Members can update their own profile"
  on public.member_profiles
  for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Members can delete their own profile" on public.member_profiles;
create policy "Members can delete their own profile"
  on public.member_profiles
  for delete
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.set_member_profiles_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_member_profiles_updated_at on public.member_profiles;
create trigger set_member_profiles_updated_at
  before update on public.member_profiles
  for each row
  execute function public.set_member_profiles_updated_at();

-- Create an empty profile automatically when a new Auth user signs up.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.member_profiles (user_id, display_name)
  values (
    new.id,
    nullif(trim(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', '')), '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_member_profile on auth.users;
create trigger on_auth_user_created_member_profile
  after insert on auth.users
  for each row
  execute procedure public.handle_new_auth_user();
