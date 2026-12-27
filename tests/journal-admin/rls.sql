-- 빈 PostgreSQL에서 journal.sql의 권한과 제한을 확인한다. tests/home-planner/rls.sql 다음에 실행한다. 운영 데이터베이스에서는 실행하지 않는다.
\set ON_ERROR_STOP on
\ir ../../apps/subscription-insight/supabase/journal.sql
\ir ../../apps/subscription-insight/supabase/journal.sql

set role service_role;
insert into public.journal_drafts (issue, version, stage, content) values ('2027-02', 1, 'DRAFT', '{"issue":{"title":"비공개 초안"}}');
select public.expect((select count(*) from public.journal_drafts) = 1, '서버는 초안을 읽고 쓴다');
select public.expect_error($$insert into public.journal_drafts (issue, version, stage, content) values ('2027-02', 1, 'DRAFT', '{}')$$, '23505');
select public.expect_error($$insert into public.journal_drafts (issue, version, stage, content) values ('2027-13', 1, 'DRAFT', '{}')$$, '23514');
select public.expect_error($$insert into public.journal_drafts (issue, version, stage, content) values ('2027-02', 2, 'PUBLISHED', '{}')$$, '23514');
select public.expect_error($$insert into public.journal_drafts (issue, version, stage, content) values ('2027-02', 2, 'DRAFT', '[]')$$, '23514');
select public.expect_error($$update public.journal_drafts set stage = 'APPROVED'$$, '42501');
select public.expect_error($$delete from public.journal_drafts$$, '42501');

reset role; set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.expect_error($$select * from public.journal_drafts$$, '42501');
select public.expect_error($$insert into public.journal_drafts (issue, version, stage, content) values ('2027-02', 2, 'DRAFT', '{}')$$, '42501');

reset role; set role anon; set request.jwt.claim.sub = '';
select public.expect_error($$select * from public.journal_drafts$$, '42501');
reset role;
\echo journal access rules OK
