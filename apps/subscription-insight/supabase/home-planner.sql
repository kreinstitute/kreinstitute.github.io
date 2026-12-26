-- KREI 내 집 마련 설계: 회원 저장, 리포트 보관, 계산 기준 이력
-- Supabase SQL Editor에서 운영 프로젝트에 한 번 실행하세요. 다시 실행해도 저장된 자료는 지워지지 않습니다.
-- 회원 재무정보는 본인만 읽고 쓸 수 있으며, 탈퇴하면 함께 삭제됩니다.

create table if not exists public.home_planner_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 60),
  input jsonb not null check (jsonb_typeof(input) = 'object' and octet_length(input::text) <= 60000),
  summary jsonb not null default '{}'::jsonb check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 4000),
  engine_version text not null check (char_length(engine_version) <= 20),
  policy_version text not null check (char_length(policy_version) <= 40),
  basis_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.home_planner_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 60),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object' and octet_length(snapshot::text) <= 300000),
  engine_version text not null check (char_length(engine_version) <= 20),
  policy_version text not null check (char_length(policy_version) <= 40),
  basis_date date not null,
  created_at timestamptz not null default now()
);

create index if not exists home_planner_plans_user_idx on public.home_planner_plans (user_id, updated_at desc);
create index if not exists home_planner_reports_user_idx on public.home_planner_reports (user_id, created_at desc);

alter table public.home_planner_plans enable row level security;
alter table public.home_planner_reports enable row level security;

revoke all on table public.home_planner_plans from anon, authenticated;
revoke all on table public.home_planner_reports from anon, authenticated;
grant select, insert, update, delete on table public.home_planner_plans to authenticated;
-- 리포트는 작성 시점의 기록이므로 수정 권한을 주지 않는다.
grant select, insert, delete on table public.home_planner_reports to authenticated;

drop policy if exists "Members manage their own plans" on public.home_planner_plans;
create policy "Members manage their own plans"
  on public.home_planner_plans for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Members read their own reports" on public.home_planner_reports;
create policy "Members read their own reports"
  on public.home_planner_reports for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Members add their own reports" on public.home_planner_reports;
create policy "Members add their own reports"
  on public.home_planner_reports for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Members delete their own reports" on public.home_planner_reports;
create policy "Members delete their own reports"
  on public.home_planner_reports for delete to authenticated
  using ((select auth.uid()) = user_id);

-- 무료 용량을 지키기 위해 회원당 분석과 리포트를 각각 20건으로 제한한다.
create or replace function public.krei_home_planner_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  saved integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(tg_table_name || new.user_id::text));
  execute pg_catalog.format('select count(*) from public.%I where user_id = $1', tg_table_name) into saved using new.user_id;
  if saved >= 20 then
    raise exception 'HOME_PLANNER_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists krei_home_planner_plans_limit on public.home_planner_plans;
create trigger krei_home_planner_plans_limit before insert on public.home_planner_plans
for each row execute function public.krei_home_planner_limit();

drop trigger if exists krei_home_planner_reports_limit on public.home_planner_reports;
create trigger krei_home_planner_reports_limit before insert on public.home_planner_reports
for each row execute function public.krei_home_planner_limit();

create or replace function public.krei_home_planner_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = pg_catalog.now();
  new.created_at = old.created_at;
  return new;
end;
$$;

drop trigger if exists krei_home_planner_plans_touch on public.home_planner_plans;
create trigger krei_home_planner_plans_touch before update on public.home_planner_plans
for each row execute function public.krei_home_planner_touch();

-- 계산 기준 이력. 브라우저에서는 접근할 수 없고, 관리자 인증을 거친 서버(/api/admin)만 읽고 쓴다.
-- 고친 내용은 덮어쓰지 않고 새 행으로 쌓는다.
create table if not exists public.home_planner_policies (
  id bigint generated always as identity primary key,
  version text not null unique check (version ~ '^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$'),
  policy jsonb not null check (jsonb_typeof(policy) = 'object' and octet_length(policy::text) <= 200000),
  note text not null check (char_length(trim(note)) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.home_planner_policies enable row level security;
revoke all on table public.home_planner_policies from anon, authenticated, service_role;
grant select, insert on table public.home_planner_policies to service_role;
