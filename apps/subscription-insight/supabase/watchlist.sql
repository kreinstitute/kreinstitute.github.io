-- KREI 회원 관심목록: 아파트, 지역, 청약공고
-- Supabase SQL Editor에서 실행하세요. 다시 실행해도 저장된 자료는 지워지지 않습니다.

create table if not exists public.member_watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('apartment', 'region')),
  name text not null check (char_length(trim(name)) between 1 and 100),
  region text not null default '' check (char_length(region) <= 100),
  address text check (address is null or char_length(address) <= 200),
  memo text check (memo is null or char_length(memo) <= 300),
  created_at timestamptz not null default now()
);

-- 관심 공고: ref는 청약홈 주택관리번호-공고번호, 날짜는 저장한 시점의 접수기간이다.
alter table public.member_watchlist add column if not exists ref text not null default '';
alter table public.member_watchlist add column if not exists starts_on date;
alter table public.member_watchlist add column if not exists ends_on date;

alter table public.member_watchlist drop constraint if exists member_watchlist_item_type_check;
alter table public.member_watchlist add constraint member_watchlist_item_type_check
  check (item_type in ('apartment', 'region', 'notice'));
alter table public.member_watchlist drop constraint if exists member_watchlist_ref_check;
alter table public.member_watchlist add constraint member_watchlist_ref_check
  check ((item_type = 'notice') = (ref <> '') and (ref = '' or ref ~ '^[0-9]{1,20}-[0-9]{1,20}$'));
alter table public.member_watchlist drop constraint if exists member_watchlist_unique_item;
drop index if exists public.member_watchlist_unique_place;
create unique index member_watchlist_unique_place
  on public.member_watchlist (user_id, item_type, name, region) where item_type <> 'notice';
drop index if exists public.member_watchlist_unique_notice;
create unique index member_watchlist_unique_notice
  on public.member_watchlist (user_id, ref) where item_type = 'notice';

create index if not exists member_watchlist_user_created_idx
  on public.member_watchlist (user_id, created_at desc);

alter table public.member_watchlist enable row level security;

revoke all on table public.member_watchlist from anon, authenticated;
grant select, insert, delete on table public.member_watchlist to authenticated;

drop policy if exists "Members can read their own watchlist" on public.member_watchlist;
create policy "Members can read their own watchlist"
  on public.member_watchlist for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Members can insert their own watchlist" on public.member_watchlist;
create policy "Members can insert their own watchlist"
  on public.member_watchlist for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Members can delete their own watchlist" on public.member_watchlist;
create policy "Members can delete their own watchlist"
  on public.member_watchlist for delete
  to authenticated
  using (auth.uid() = user_id);

-- 무료 용량을 지키기 위해 회원당 100건으로 제한한다. 수정은 삭제 후 다시 저장하는 방식이라 수정 권한은 두지 않는다.
create or replace function public.krei_watchlist_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('member_watchlist' || new.user_id::text));
  if (select count(*) from public.member_watchlist where user_id = new.user_id) >= 100 then
    raise exception 'WATCHLIST_LIMIT' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists krei_member_watchlist_limit on public.member_watchlist;
create trigger krei_member_watchlist_limit before insert on public.member_watchlist
for each row execute function public.krei_watchlist_limit();
