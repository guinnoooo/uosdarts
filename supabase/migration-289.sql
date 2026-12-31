-- A free draft every day, from 1 January 2027. It doesn't stack: a day's free
-- draft is there until the day ends, used or not. It goes first, then any
-- saved free drafts (migration 288), then tokens. drafts.daily is the day it
-- was for.

alter table drafts add column if not exists daily date;

-- 'ready', 'used', or null before it starts or while Draft is closed.
create or replace function _draft_daily() returns text
language sql stable security definer set search_path to 'public' as $$
  select case when not _draft_live() or _daily_today() < date '2027-01-01' then null
              when exists (select 1 from drafts where user_id = auth.uid() and daily = _daily_today()) then 'used'
              else 'ready' end;
$$;
revoke all on function _draft_daily() from public, anon, authenticated;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('draft_start()'::regprocedure);
  n := replace(f, 'used boolean := false;', 'used boolean := false; day date;');
  n := replace(n, E'  if live then\n    update card_pack_vouchers', E'  if _draft_daily() = ''ready'' then\n    day := _daily_today(); used := true;\n  elsif live then\n    update card_pack_vouchers');
  n := replace(n, '(user_id, test, free, offer, ver) values (auth.uid(), not live, used, _draft', '(user_id, test, free, daily, offer, ver) values (auth.uid(), not live, used, day, _draft');
  if position('day date' in n) = 0 or position('elsif live' in n) = 0 or position('free, daily, offer' in n) = 0 then raise exception 'draft_start not patched'; end if;
  execute n;
  f := pg_get_functiondef('draft_state()'::regprocedure);
  n := replace(f, 'and pack = ''draft''), 0),', 'and pack = ''draft''), 0) + case when _draft_daily() = ''ready'' then 1 else 0 end, ''daily'', _draft_daily(),');
  if n = f then raise exception 'draft_state not patched'; end if;
  execute n;
  f := pg_get_functiondef('card_shop()'::regprocedure);
  n := replace(f, 'and pack = ''draft''), 0),', 'and pack = ''draft''), 0) + case when _draft_daily() = ''ready'' then 1 else 0 end,');
  if n = f then raise exception 'card_shop not patched'; end if;
  execute n;
end $$;
