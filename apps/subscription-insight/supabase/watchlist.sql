-- KREI member watchlist: apartments and regions
-- Run once in Supabase SQL Editor. This is separate from the existing member profile schema.

create table if not exists public.member_watchlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in ('apartment', 'region')),
  name text not null check (char_length(trim(name)) between 1 and 100),
  region text not null default '' check (char_length(region) <= 100),
  address text check (address is null or char_length(address) <= 200),
  memo text check (memo is null or char_length(memo) <= 300),
  created_at timestamptz not null default now(),
  constraint member_watchlist_unique_item unique (user_id, item_type, name, region)
);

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

-- No update policy is needed: entries are currently edited by delete + re-add.
