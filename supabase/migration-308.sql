-- Gifts: a custom pack can come with tokens and free drafts (kept in detail,
-- and given when it's opened), and free drafts can be given on their own.

drop function super_give_pack(uuid, text, jsonb, text);
create function super_give_pack(p_user uuid, p_name text, p_slots jsonb, p_note text default null, p_tokens int default 0, p_drafts int default 0) returns bigint
language plpgsql security definer set search_path to 'public' as $$
declare s jsonb; out jsonb := '[]'::jsonb; n int; nid bigint; pools text[] := _card_gift_pools();
begin
  perform _card_gift_check(p_user);
  if jsonb_typeof(p_slots) != 'array' then raise exception 'Expected a list of slots'; end if;
  if coalesce(p_tokens, 0) not between 0 and 100000 then raise exception 'A pack can come with up to 100,000 tokens'; end if;
  if coalesce(p_drafts, 0) not between 0 and 50 then raise exception 'A pack can come with up to 50 free drafts'; end if;
  for s in select * from jsonb_array_elements(p_slots) loop
    n := least(101, greatest(1, coalesce((s->>'n')::int, 1)));
    if s ? 'card' then
      if not exists (select 1 from card_catalogue where id = s->>'card') then raise exception 'There''s no card %', s->>'card'; end if;
      out := out || (select jsonb_agg(jsonb_build_object('card', s->>'card')) from generate_series(1, n));
    elsif s ? 'pool' then
      if not (s->>'pool' = any (pools)) then raise exception 'There''s no pool called %', s->>'pool'; end if;
      out := out || (select jsonb_agg(jsonb_build_object('pool', s->>'pool')) from generate_series(1, n));
    else raise exception 'Each slot needs a card or a pool';
    end if;
  end loop;
  if jsonb_array_length(out) not between 1 and 100 then raise exception 'A pack has 1 to 100 cards'; end if;
  perform _card_gift_stock(array(select e->>'card' from jsonb_array_elements(out) e where e ? 'card'));
  insert into card_gifts (user_id, what, name, slots, detail, note, given_by)
  values (p_user, 'pack', coalesce(nullif(trim(p_name), ''), 'Special Delivery'), out,
          case when p_tokens > 0 then jsonb_build_object('tokens', p_tokens) else '{}' end || case when p_drafts > 0 then jsonb_build_object('drafts', p_drafts) else '{}' end, nullif(trim(p_note), ''), auth.uid())
  returning id into nid;
  return nid;
end $$;
revoke all on function super_give_pack(uuid, text, jsonb, text, int, int) from public, anon;
grant execute on function super_give_pack(uuid, text, jsonb, text, int, int) to authenticated;

do $do$
declare r record; f text; n text;
begin
  for r in select * from (values
    ('super_give_many', 'p_args->''slots'', p_note);', 'p_args->''slots'', p_note, coalesce((p_args->>''tokens'')::int, 0), coalesce((p_args->>''drafts'')::int, 0));'),
    ('super_give_packs', '''xmasjumbo'')', '''xmasjumbo'', ''draft'')'),
    ('card_open_gift', '  insert into card_pack_log', '  if (g.detail->>''tokens'')::int > 0 then update accounts set tokens = tokens + (g.detail->>''tokens'')::int where user_id = auth.uid(); end if;
  if (g.detail->>''drafts'')::int > 0 then
    insert into card_pack_vouchers (user_id, pack, qty) values (auth.uid(), ''draft'', (g.detail->>''drafts'')::int)
    on conflict (user_id, pack) do update set qty = card_pack_vouchers.qty + excluded.qty;
  end if;
  insert into card_pack_log'),
    ('card_shop', '''note'', g.note', '''note'', g.note, ''tokens'', coalesce((g.detail->>''tokens'')::int, 0), ''drafts'', coalesce((g.detail->>''drafts'')::int, 0)')) v(fn, was, now_)
  loop
    f := pg_get_functiondef(r.fn::regproc);
    n := replace(f, r.was, r.now_);
    if n = f then raise exception 'Nothing to change in %: %', r.fn, r.was; end if;
    execute n;
  end loop;
end $do$;

-- ------------------------------------- Squad Battles, ready for everyone

-- How many times someone's played another person today, ranked or friendly.
-- Once is the most.
create or replace function _squad_today(p_home uuid, p_away uuid) returns int
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from squad_battles where kind in ('ranked', 'friendly') and home = p_home and away = p_away
     and created_at >= date_trunc('day', now() at time zone 'Europe/London') at time zone 'Europe/London';
$$;

-- Everyone's team, for the list of who to play. Working them all out takes
-- half a second, so they're kept for ten minutes. Starting a battle always
-- works the two teams out again.
create table if not exists squad_cache (
  user_id uuid primary key references auth.users(id) on delete cascade,
  team jsonb,
  rating int,
  at timestamptz not null default now()
);
alter table squad_cache enable row level security;
create or replace function _squad_fill() returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if not exists (select 1 from accounts a left join squad_cache c on c.user_id = a.user_id where not a.banned and (c.at is null or c.at < clock_timestamp() - interval '10 minutes')) then return; end if;
  -- One at a time: anyone else waits, then finds it done.
  perform pg_advisory_xact_lock(hashtext('squad_cache'));
  insert into squad_cache (user_id, team, rating, at)
  select x.user_id, x.team, _squad_rating(x.team), clock_timestamp()
    from (select a.user_id, _squad_any(a.user_id) as team from accounts a left join squad_cache c on c.user_id = a.user_id
           where not a.banned and (c.at is null or c.at < clock_timestamp() - interval '9 minutes') order by a.user_id) x
  on conflict (user_id) do update set team = excluded.team, rating = excluded.rating, at = excluded.at;
end $$;
create or replace function _squad_pool(p_user uuid) returns table (user_id uuid, team jsonb, rating int, elo numeric, played int, near boolean)
language sql stable security definer set search_path to 'public' as $$
  with s as (select id from squad_seasons where ended_at is null),
  me as materialized (select coalesce((select k.rating from squad_ranks k, s where k.season = s.id and k.user_id = p_user), 1000) as r),
  x as (select a.user_id, c.team, c.rating, coalesce(k.rating, 1000) as elo, coalesce(k.played, 0) as played
          from accounts a cross join s join squad_cache c on c.user_id = a.user_id and c.team is not null
          left join squad_ranks k on k.season = s.id and k.user_id = a.user_id where a.user_id != p_user and not a.banned)
  select x.user_id, x.team, x.rating, x.elo, x.played, abs(x.elo - me.r) <= 200 or row_number() over (order by abs(x.elo - me.r), x.user_id) <= 15 from x, me;
$$;
revoke all on function _squad_fill() from public, anon, authenticated;

-- How well each battle's attacker finished: n darts at a double, hit how many
-- went in, and exp how many a decent thrower with those cards would hit (with
-- its variance, var). Battles are thrown on people's own devices, so this is
-- how to spot darts that are too good to be true before paying anyone.
alter table squad_battles add column if not exists form jsonb not null default '{"n": 0, "hit": 0, "exp": 0, "var": 0}';
create or replace function super_squad_form() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('name', _squad_name(z.away), 'n', z.n, 'hit', round(100 * z.hit / z.n), 'exp', round(100 * z.exp / z.n), 'odd', z.hit - z.exp > 4 * sqrt(z.var) and z.hit / z.n > 0.6) order by (z.hit - z.exp) / sqrt(z.var) desc), '[]')
    from (select b.away, sum((b.form->>'n')::numeric) as n, sum((b.form->>'hit')::numeric) as hit, sum((b.form->>'exp')::numeric) as exp, sum((b.form->>'var')::numeric) as var
            from squad_battles b where b.kind in ('ranked', 'friendly') and b.away is not null and b.created_at >= (select started_at from squad_seasons where ended_at is null)
           group by b.away having sum((b.form->>'n')::numeric) >= 20) z);
end $$;
revoke all on function super_squad_form() from public, anon;
grant execute on function super_squad_form() to authenticated;

-- Opens Squad Battles to everyone, or closes it. The first time clears
-- whatever was left from testing and starts the season then; after that the
-- ranking is real, so it's kept.
create or replace function _squad_opened() returns boolean
language sql stable security definer set search_path to 'public' as $$ select coalesce((select value ? 'opened' from card_settings where key = 'squads'), false) $$;
revoke all on function _squad_opened() from public, anon, authenticated;
create or replace function super_squad_live(p_live boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_live and not _squad_opened() then
    delete from squad_ranks where season = (select id from squad_seasons where ended_at is null);
    delete from squad_battles where true;
    update squad_seasons set started_at = now() where ended_at is null;
    insert into card_settings (key, value) values ('squads', jsonb_build_object('live', true, 'opened', now())) on conflict (key) do update set value = excluded.value;
  else
    update card_settings set value = value || jsonb_build_object('live', coalesce(p_live, false)) where key = 'squads';
  end if;
  return jsonb_build_object('live', _squad_live());
end $$;
revoke all on function super_squad_live(boolean) from public, anon;
grant execute on function super_squad_live(boolean) to authenticated;

do $do$
declare r record; f text; n text;
begin
  for r in select * from (values
    ('_squad_rank', 'm := case _squad_today(p_home, p_away) when 0 then 1 when 1 then 0.5 else 0 end;
', ''),
    ('_squad_rank', 'm * (x->>', '(x->>'),
    ('_squad_rank', ' m numeric;', ''),
    ('squad_battle', '  mine := _squad_any(auth.uid());', '  perform _squad_fill();
  mine := _squad_any(auth.uid());'),
    ('squad_battle', '''near'', r.near,', '''near'', r.near, ''today'', _squad_today(r.user_id, auth.uid()),'),
    ('squad_battle', 'jsonb_build_object(''today'', _squad_today(r.user_id, auth.uid()),
                     ''stakes''', 'jsonb_build_object(''stakes'''),
    ('squad_attack', '  select r.team, r.near into h, near_ from _squad_pool(auth.uid()) r where r.user_id = p_user;
', '  if _squad_today(p_user, auth.uid()) > 0 then raise exception ''You''''ve already played them today. Try again tomorrow.''; end if;
  if p_user != auth.uid() and exists (select 1 from accounts where user_id = p_user and not banned) then h := _squad_any(p_user); end if;
'),
    ('squad_attack', '  if not near_ and not p_friendly then', '  if not p_friendly then perform _squad_fill(); select r.near into near_ from _squad_pool(auth.uid()) r where r.user_id = p_user; end if;
  if not p_friendly and not coalesce(near_, false) then'),
    ('squad_dart', 'left_ int; was int;', 'left_ int; was int; at int; p numeric;'),
    ('squad_dart', '  t := t || jsonb_build_object(''left'', left_,', '  at := (t->>''left'')::int;
  if at = 50 or (at <= 40 and at % 2 = 0) then
    p := (select (value->''odds''->''d''->>(greatest(50, least(100, (t->>''ovr'')::int)) - 50))::numeric from card_settings where key = ''throwing'') * case when at = 50 then 0.6 else 1 end;
    update squad_battles set form = jsonb_build_object(''n'', (form->>''n'')::int + 1, ''hit'', (form->>''hit'')::int + out_::int, ''exp'', round((form->>''exp'')::numeric + p, 3), ''var'', round((form->>''var'')::numeric + p * (1 - p), 3)) where id = b.id;
  end if;
  t := t || jsonb_build_object(''left'', left_,'),
    ('super_squad_sim', 'if _squad_live() then raise exception ''It''''s open now,', 'if _squad_opened() then raise exception ''It''''s been opened,'),
    ('super_squad_clear', 'if _squad_live() then raise exception ''It''''s open now,', 'if _squad_opened() then raise exception ''It''''s been opened,'),
    ('super_squad_setup', '  return jsonb_build_object(', '  return jsonb_build_object(''live'', _squad_live(), ''opened'', _squad_opened(),'),
    -- Walking away from a battle doesn't save anyone from losing it.
    ('super_squad_season_end', '  update squad_seasons set ended_at', '  for r in select id from squad_battles where status != ''done'' and kind = ''ranked'' and created_at < now() - interval ''1 day'' loop perform _squad_finish(r.id, true); end loop;
  update squad_seasons set ended_at')) v(fn, was, now_)
  loop
    f := pg_get_functiondef(r.fn::regproc);
    n := replace(f, r.was, r.now_);
    if n = f then raise exception 'Nothing to change in %: %', r.fn, r.was; end if;
    execute n;
  end loop;
end $do$;
