-- Chopmaster's final. When two are left there's one more round with no
-- Chopmaster: someone outside the competition sends the chop and the first of
-- the two to reply wins. It comes whenever two are left, whatever the
-- schedule says, and before that at least two always go through.

alter table chop_rounds add column if not exists final boolean not null default false;

create or replace function chop_close_round() returns integer
language plpgsql security definer set search_path to 'public' as $$
declare r chop_rounds; c chop_config; first bigint; left_in int; fin boolean;
begin
  perform _chop_check();
  r := _chop_round();
  if r.n is null then raise exception 'There''s no round on'; end if;
  perform pg_advisory_xact_lock(hashtext('chop:' || r.n));
  select * into c from chop_config;
  select count(*) into left_in from chop_people where out_round is null;
  -- The final needs its winner first, unless the other one has dropped out.
  if r.final and left_in > 1 and not exists (select 1 from chop_replies where round = r.n) then
    raise exception 'Nobody has replied yet. Record who replied first, then end the final';
  end if;
  if not (r.final and left_in = 1) then
    update chop_people p set out_round = r.n
     where p.out_round is null and not exists (select 1 from chop_replies x where x.round = r.n and x.person = p.id);
  end if;
  update chop_rounds set closed_at = now() where n = r.n;
  select person into first from chop_replies where round = r.n order by ord nulls last, at limit 1;
  select count(*) into left_in from chop_people where out_round is null;
  if left_in > 1 then
    fin := left_in = 2;
    if fin then first := null; end if;
    insert into chop_rounds (n, places, entrants, starts_at, ends_at, chopmaster, final)
    values (r.n + 1, case when fin then 1 else least(greatest(coalesce(c.schedule[r.n + 1], 2), 2), left_in - 1) end, left_in,
            r.ends_at + make_interval(hours => c.break_hours),
            r.ends_at + make_interval(hours => c.break_hours + c.window_hours), first, fin);
    if first is not null then insert into chop_replies (round, person, ord) values (r.n + 1, first, null); end if;
  end if;
  perform _chop_futures_sync();
  return r.n;
end $$;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('chop_edit_round(timestamptz, integer, bigint)'::regprocedure);
  n := replace(f, E'  select * into c from chop_config;\n', E'  select * into c from chop_config;\n  -- The final only has its time to change.\n  if r.final then p_places := 1; p_chopmaster := null; end if;\n');
  if n = f then raise exception 'chop_edit_round not patched'; end if;
  execute n;
end $$;

-- This Chopmaster: round 10 had just ended with two left.
update chop_config set schedule = schedule || 1 where schedule[cardinality(schedule)] = 2;
insert into chop_rounds (n, places, entrants, starts_at, ends_at, chopmaster, final)
select r.n + 1, 1, 2, r.ends_at + make_interval(hours => c.break_hours), r.ends_at + make_interval(hours => c.break_hours + c.window_hours), null, true
  from chop_rounds r, chop_config c
 where r.n = (select max(n) from chop_rounds) and r.closed_at is not null
   and (select count(*) from chop_people where out_round is null) = 2;
