-- KREI 청약 인사이트 회원 인증 및 개인 프로필 저장
-- Supabase SQL Editor에서 운영 프로젝트에 한 번 실행하세요.
-- 클라이언트에는 anon key만 사용하며, 회원별 데이터는 RLS로 분리합니다.

create table if not exists public.member_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  membership_tier text not null default 'associate'
    check (membership_tier in ('associate', 'regular')),
  created_at timestamptz not null default now()
);

create table if not exists public.member_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '',
  profile_data jsonb not null default '{}'::jsonb
    check (jsonb_typeof(profile_data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.member_entitlements enable row level security;
alter table public.member_profiles enable row level security;

revoke all on table public.member_entitlements from anon, authenticated;
grant select on table public.member_entitlements to authenticated;

revoke all on table public.member_profiles from anon, authenticated;
grant select, insert, update, delete on table public.member_profiles to authenticated;

drop policy if exists "Members can read their own entitlement" on public.member_entitlements;
create policy "Members can read their own entitlement"
  on public.member_entitlements for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Members can read their own profile" on public.member_profiles;
create policy "Members can read their own profile"
  on public.member_profiles for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Members can insert their own profile" on public.member_profiles;
create policy "Members can insert their own profile"
  on public.member_profiles for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Members can update their own profile" on public.member_profiles;
create policy "Members can update their own profile"
  on public.member_profiles for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Members can delete their own profile" on public.member_profiles;
create policy "Members can delete their own profile"
  on public.member_profiles for delete
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.krei_set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists krei_member_profiles_updated_at on public.member_profiles;
create trigger krei_member_profiles_updated_at
before update on public.member_profiles
for each row execute function public.krei_set_updated_at();

-- 신규 가입 회원은 자동으로 무료 준회원(associate)이 됩니다.
create or replace function public.krei_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.member_entitlements (user_id, membership_tier)
  values (new.id, 'associate')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_krei on auth.users;
create trigger on_auth_user_created_krei
after insert on auth.users
for each row execute procedure public.krei_handle_new_user();

-- 정회원 승격은 운영자만 SQL Editor 등 신뢰된 관리 경로에서 수행합니다.
-- 예시:
-- update public.member_entitlements
-- set membership_tier = 'regular'
-- where user_id = '<auth.users.id>';
