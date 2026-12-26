-- KREI 저널 초안 보관. Supabase SQL Editor에서 한 번 실행한다. 다시 실행해도 저장된 초안은 그대로다.
-- 저장소가 공개되어 있어 발행 전 원고는 여기에만 둔다.
-- 브라우저에서는 접근할 수 없고, 관리자 인증을 거친 서버(/api/admin)만 읽고 쓴다.
-- 고친 내용은 덮어쓰지 않고 새 행으로 쌓는다.
create table if not exists public.journal_drafts (
  id bigint generated always as identity primary key,
  issue text not null check (issue ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  version integer not null check (version > 0),
  stage text not null check (stage in ('DRAFT', 'REVIEW', 'APPROVED')),
  content jsonb not null check (jsonb_typeof(content) = 'object' and octet_length(content::text) <= 600000),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  -- 두 창에서 같은 판을 고치면 나중 저장이 거절된다.
  unique (issue, version)
);

alter table public.journal_drafts enable row level security;
revoke all on table public.journal_drafts from anon, authenticated, service_role;
grant select, insert on table public.journal_drafts to service_role;
