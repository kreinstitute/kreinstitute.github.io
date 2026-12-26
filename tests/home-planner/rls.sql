-- 빈 PostgreSQL에서 home-planner.sql의 권한과 제한을 확인한다. 운영 데이터베이스에서는 실행하지 않는다.
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; grant usage on schema auth to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
-- Supabase와 같이 새 테이블에 기본 권한이 붙는 상태에서 시작한다.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

\ir ../../apps/subscription-insight/supabase/home-planner.sql
\ir ../../apps/subscription-insight/supabase/home-planner.sql

create function public.expect_error(statement text, state text) returns void language plpgsql as $$
begin
  begin execute statement; exception when others then
    if sqlstate = state then return; end if;
    raise exception '예상과 다른 오류 %: % (%)', sqlstate, sqlerrm, statement;
  end;
  raise exception '막혀야 하는 요청이 실행됨: %', statement;
end $$;
create function public.expect(ok boolean, label text) returns void language plpgsql as $$ begin if ok is not true then raise exception '실패: %', label; end if; end $$;
grant execute on all functions in schema public to anon, authenticated, service_role;

-- 회원 A
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.home_planner_plans (title, input, engine_version, policy_version, basis_date) values ('A의 계획', '{"cash":"1000"}', '2.0.0', '2026-12-26', '2026-12-26');
insert into public.home_planner_reports (title, snapshot, engine_version, policy_version, basis_date) values ('A의 리포트', '{}', '2.0.0', '2026-12-26', '2026-12-26');
select public.expect((select count(*) from public.home_planner_plans) = 1, 'A는 자기 계획을 읽는다');
select public.expect_error($$insert into public.home_planner_plans (user_id, title, input, engine_version, policy_version, basis_date) values ('00000000-0000-0000-0000-00000000000b', 'x', '{}', '1', '1', '2026-12-26')$$, '42501');
select public.expect_error($$update public.home_planner_plans set user_id = '00000000-0000-0000-0000-00000000000b'$$, '42501');
select public.expect_error($$update public.home_planner_reports set title = 'x'$$, '42501');
select public.expect_error($$select * from public.home_planner_policies$$, '42501');
select public.expect_error($$insert into public.home_planner_policies (version, policy, note) values ('2026-12-27', '{}', 'x')$$, '42501');

-- 회원 B는 A의 자료를 읽거나 고치거나 지울 수 없다
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select public.expect((select count(*) from public.home_planner_plans) = 0, 'B에게 A의 계획이 보이지 않는다');
select public.expect((select count(*) from public.home_planner_reports) = 0, 'B에게 A의 리포트가 보이지 않는다');
update public.home_planner_plans set title = '침입';
delete from public.home_planner_plans; delete from public.home_planner_reports;

-- 비회원
reset role; set role anon; set request.jwt.claim.sub = '';
select public.expect_error($$select * from public.home_planner_plans$$, '42501');
select public.expect_error($$select * from public.home_planner_reports$$, '42501');
select public.expect_error($$select * from public.home_planner_policies$$, '42501');

reset role;
select public.expect((select title from public.home_planner_plans) = 'A의 계획', 'B의 수정·삭제가 반영되지 않는다');
select public.expect((select count(*) from public.home_planner_reports) = 1, 'A의 리포트가 남아 있다');

-- 수정 시각, 개수 제한, 크기 제한
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update public.home_planner_plans set title = '새 이름';
select public.expect((select title = '새 이름' and updated_at >= created_at from public.home_planner_plans), '본인 수정');
insert into public.home_planner_plans (title, input, engine_version, policy_version, basis_date) select 'p' || n, '{}', '1', '1', '2026-12-26' from generate_series(1, 19) n;
select public.expect_error($$insert into public.home_planner_plans (title, input, engine_version, policy_version, basis_date) values ('21번째', '{}', '1', '1', '2026-12-26')$$, 'P0001');
delete from public.home_planner_plans where title = 'p1';
select public.expect_error($$insert into public.home_planner_plans (title, input, engine_version, policy_version, basis_date) values ('큰 자료', jsonb_build_object('x', repeat('a', 70000)), '1', '1', '2026-12-26')$$, '23514');
select public.expect_error($$insert into public.home_planner_plans (title, input, engine_version, policy_version, basis_date) values (' ', '{}', '1', '1', '2026-12-26')$$, '23514');

-- 서버 역할만 기준을 추가하고, 이력은 고치거나 지울 수 없다
reset role; set role service_role;
insert into public.home_planner_policies (version, policy, note) values ('2026-12-27.1', '{"rules":[]}', '시험');
select public.expect_error($$insert into public.home_planner_policies (version, policy, note) values ('2026-12-27.1', '{}', '중복')$$, '23505');
select public.expect_error($$update public.home_planner_policies set note = 'x'$$, '42501');
select public.expect_error($$delete from public.home_planner_policies$$, '42501');

-- 탈퇴하면 함께 삭제
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select public.expect((select count(*) from public.home_planner_plans) + (select count(*) from public.home_planner_reports) = 0, '탈퇴 시 삭제');

-- 관심목록(아파트, 지역, 청약공고). 예전 형태의 표가 이미 있어도 자료를 지우지 않고 바뀌어야 한다.
reset role;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a');
create table public.member_watchlist (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('apartment', 'region')), name text not null, region text not null default '',
  address text, memo text, created_at timestamptz not null default now(),
  constraint member_watchlist_unique_item unique (user_id, item_type, name, region));
insert into public.member_watchlist (user_id, item_type, name, region) values ('00000000-0000-0000-0000-00000000000b', 'region', '기존 지역', '기존 지역');
\ir ../../apps/subscription-insight/supabase/watchlist.sql
\ir ../../apps/subscription-insight/supabase/watchlist.sql
select public.expect((select count(*) from public.member_watchlist) = 1, '기존 관심목록이 남아 있다');

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into public.member_watchlist (user_id, item_type, name, region, ref, starts_on, ends_on) values ('00000000-0000-0000-0000-00000000000a', 'notice', '같은 단지', '서울', '2026000001-2026000001', '2026-12-28', '2026-12-30');
insert into public.member_watchlist (user_id, item_type, name, region, ref) values ('00000000-0000-0000-0000-00000000000a', 'notice', '같은 단지', '서울', '2026000002-2026000002');
insert into public.member_watchlist (user_id, item_type, name, region) values ('00000000-0000-0000-0000-00000000000a', 'apartment', '같은 단지', '서울');
select public.expect((select count(*) from public.member_watchlist) = 3, 'A는 자기 관심목록만 읽는다');
select public.expect_error($$insert into public.member_watchlist (user_id, item_type, name, ref) values ('00000000-0000-0000-0000-00000000000a', 'notice', 'x', '2026000001-2026000001')$$, '23505');
select public.expect_error($$insert into public.member_watchlist (user_id, item_type, name, region) values ('00000000-0000-0000-0000-00000000000a', 'apartment', '같은 단지', '서울')$$, '23505');
select public.expect_error($$insert into public.member_watchlist (user_id, item_type, name) values ('00000000-0000-0000-0000-00000000000a', 'notice', '번호 없음')$$, '23514');
select public.expect_error($$insert into public.member_watchlist (user_id, item_type, name) values ('00000000-0000-0000-0000-00000000000b', 'region', 'x')$$, '42501');
select public.expect_error($$update public.member_watchlist set name = 'x'$$, '42501');
insert into public.member_watchlist (user_id, item_type, name) select '00000000-0000-0000-0000-00000000000a', 'region', 'r' || n from generate_series(1, 97) n;
select public.expect_error($$insert into public.member_watchlist (user_id, item_type, name) values ('00000000-0000-0000-0000-00000000000a', 'region', '101번째')$$, 'P0001');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from public.member_watchlist where item_type = 'notice';
reset role; set role anon; set request.jwt.claim.sub = '';
select public.expect_error($$select * from public.member_watchlist$$, '42501');
reset role;
select public.expect((select count(*) from public.member_watchlist where item_type = 'notice') = 2, 'B는 A의 관심 공고를 지울 수 없다');
\echo '권한 검사 통과'
