-- Tokens for finishing a ranked battle: a bonus for the first of the day,
-- then an amount for winning or losing, for up to `most` battles a day.
-- Giving up, running out of time, tests and friendlies pay nothing.
insert into card_settings (key, value) values ('squad_pay', '{"first": 150, "win": 75, "lose": 30, "most": 10}')
on conflict (key) do nothing;
alter table squad_battles add column if not exists paid int;

create or replace function _squad_pay() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select value from card_settings where key = 'squad_pay'), '{"first": 0, "win": 0, "lose": 0, "most": 0}')
$$;
revoke all on function _squad_pay() from public, anon, authenticated;

create or replace function _squad_finish(p_id bigint, p_home_won boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare b squad_battles; c jsonb; pay jsonb := _squad_pay(); n int; amt int := null;
begin
  select * into b from squad_battles where id = p_id and status != 'done' for update;
  if b.id is null then return; end if;
  if b.kind = 'ranked' then c := _squad_rank(b.home, b.away, p_home_won, b.home_team, b.away_team); end if;
  if b.kind = 'ranked' and b.away is not null and coalesce((b.game->>'done')::boolean, false) then
    perform pg_advisory_xact_lock(hashtext('squad_pay' || b.away::text));
    select count(*) into n from squad_battles where away = b.away and paid is not null
       and moved_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
    if n < (pay->>'most')::int then
      amt := case when p_home_won then (pay->>'lose')::int else (pay->>'win')::int end + case when n = 0 then (pay->>'first')::int else 0 end;
      if amt > 0 then update accounts set tokens = tokens + amt where user_id = b.away; end if;
    end if;
  end if;
  update squad_battles set status = 'done', home_won = p_home_won, change = c, paid = amt, moved_at = now() where id = p_id;
end $$;

-- Super admins set the amounts in Setup.
create or replace function super_squad_pay(p_pay jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare k text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  foreach k in array array['first', 'win', 'lose', 'most'] loop
    if jsonb_typeof(p_pay->k) is distinct from 'number' or (p_pay->>k)::numeric not between 0 and 5000 or (p_pay->>k)::numeric != floor((p_pay->>k)::numeric) then raise exception 'Each amount has to be a whole number from 0 to 5,000'; end if;
  end loop;
  insert into card_settings (key, value) values ('squad_pay', jsonb_build_object('first', p_pay->'first', 'win', p_pay->'win', 'lose', p_pay->'lose', 'most', p_pay->'most'))
  on conflict (key) do update set value = excluded.value;
  return _squad_pay();
end $$;
revoke all on function super_squad_pay(jsonb) from public, anon;
grant execute on function super_squad_pay(jsonb) to authenticated;

do $do$
declare r record; f text; n text;
begin
  for r in select * from (values
    ('_squad_battle', '''gave_up'', not coalesce((b.game->>''done'')::boolean, false))', '''gave_up'', not coalesce((b.game->>''done'')::boolean, false), ''paid'', b.paid, ''tokens'', (select tokens from accounts where user_id = b.away))'),
    ('squad_state', '''feel'', _throw_feel(),', '''feel'', _throw_feel(), ''pay'', _squad_pay(),'),
    ('super_squad_setup', '''opened'', _squad_opened(),', '''opened'', _squad_opened(), ''pay'', _squad_pay(),')) v(fn, was, now_)
  loop
    f := pg_get_functiondef(r.fn::regproc);
    n := replace(f, r.was, r.now_);
    if n = f then raise exception 'Nothing to change in %: %', r.fn, r.was; end if;
    execute n;
  end loop;
end $do$;
