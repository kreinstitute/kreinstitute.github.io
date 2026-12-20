-- KREI 청약 인사이트 회원등급 테이블 보완
-- 기존 member_profiles/RLS를 건드리지 않고 앱에서 조회하는 준회원 등급만 추가합니다.
-- Supabase SQL Editor에서 한 번 실행해도 안전하도록 작성했습니다.

create table if not exists public.member_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  membership_tier text not null default 'associate'
    check (membership_tier in ('associate', 'regular')),
  created_at timestamptz not null default now()
);

alter table public.member_entitlements enable row level security;

revoke all on table public.member_entitlements from anon, authenticated;
grant select on table public.member_entitlements to authenticated;

drop policy if exists "Members can read their own entitlement" on public.member_entitlements;
create policy "Members can read their own entitlement"
  on public.member_entitlements
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.krei_handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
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

-- 기존에 가입한 테스트 계정도 등급 행을 갖도록 보완합니다.
insert into public.member_entitlements (user_id, membership_tier)
select id, 'associate'
from auth.users
on conflict (user_id) do nothing;
