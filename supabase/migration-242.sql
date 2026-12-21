-- Daily presents under the Christmas tree. At each UK midnight after the
-- event goes live (until it ends) a present appears; how good it is depends
-- on how many Snow Globes were on the shelf at that midnight (0 to 5). A
-- present opens like a pack, through card_open_pack with the slots below and
-- no price, but only from card_tree_open_present. Super admins testing
-- before launch get one present of each kind, opened and rolled back.

alter table card_pulls drop constraint card_pulls_pack_check;
alter table card_pulls add constraint card_pulls_pack_check check (pack = any (array['standard', 'premium', 'mythical', 'jumbo', 'pick', 'gift', 'prestige', 'sbc', 'christmas', 'present0', 'present1', 'present2', 'present3', 'present4', 'present5']));

-- When each Snow Globe went on the shelf and came off, so a present can count
-- what was up at its midnight.
create table if not exists card_tree_shelf (
  id bigserial primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  card_id text not null references card_catalogue (id),
  put_at timestamptz not null default now(),
  taken_at timestamptz
);
create index if not exists card_tree_shelf_user on card_tree_shelf (user_id);
alter table card_tree_shelf enable row level security;
revoke all on card_tree_shelf from anon, authenticated;
insert into card_tree_shelf (user_id, card_id, put_at)
select t.user_id, x, now() from card_tree t, unnest(t.shelved) x
 where not exists (select 1 from card_tree_shelf s where s.user_id = t.user_id and s.card_id = x and s.taken_at is null);

create table if not exists card_presents (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  tier int not null,
  opened_at timestamptz not null default now(),
  cards jsonb,
  primary key (user_id, day)
);
alter table card_presents enable row level security;
revoke all on card_presents from anon, authenticated;

-- How many Snow Globes (still owned) were on the shelf at a UK midnight.
create or replace function public._xmas_present_tier(p_user uuid, p_day date) returns int language sql stable security definer set search_path to 'public'
as $f$
  select least(5, count(distinct s.card_id))::int
    from card_tree_shelf s join card_catalogue c on c.id = s.card_id and c.kind = 'snowglobe'
   where s.user_id = p_user
     and s.put_at < (p_day::timestamp at time zone 'Europe/London')
     and (s.taken_at is null or s.taken_at >= (p_day::timestamp at time zone 'Europe/London'))
     and exists (select 1 from card_pulls p where p.user_id = p_user and p.card_id = s.card_id)
$f$;

-- Presents open through card_open_pack, and only from card_tree_open_present.
-- A 'top' slot is a Legend or better.
do $p$
declare d text := pg_get_functiondef('public.card_open_pack(text,bigint,boolean)'::regprocedure);
begin
  if position($o$    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']
  end;$o$ in d) = 0 then raise exception 'slots'; end if;
  d := replace(d, $o$    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']
  end;$o$, $o$    when 'christmas' then array['std', 'std', 'std', 'xmas', 'xmas5']
    when 'present0' then array['std', 'std', 'std', 'std', 'std']
    when 'present1' then array['std', 'std', 'std', 'xmas', 'xmas5']
    when 'present2' then array['std', 'std', 'std', 'xmas', 'xmas5', 'hi']
    when 'present3' then array['std', 'std', 'xmas', 'hi', 'hi', 'chase']
    when 'present4' then array['hi', 'hi', 'hi', 'hi', 'hi', 'chase', 'chase']
    when 'present5' then array['hi', 'hi', 'hi', 'hi', 'chase', 'chase', 'chase', 'top']
  end;
  if p_pack like 'present_' and coalesce(current_setting('uos.present', true), '') != 'on' then
    raise exception 'Presents are opened under the Christmas tree';
  end if;$o$);

  if position($o$      else 'chase'
    end;$o$ in d) = 0 then raise exception 'else'; end if;
  d := replace(d, $o$      else 'chase'
    end;$o$, $o$      when 'top' then 'top'
      else 'chase'
    end;$o$);

  if position($o$    if v_kind = 'chase' then$o$ in d) = 0 then raise exception 'chase'; end if;
  d := replace(d, $o$    if v_kind = 'chase' then$o$, $o$    if v_kind in ('chase', 'top') then$o$);

  if position($o$and cc.player_slug != all (v_used)
             and (cc.kind != 'totw'$o$ in d) = 0 then raise exception 'kinds'; end if;
  d := replace(d, $o$and cc.player_slug != all (v_used)
             and (cc.kind != 'totw'$o$, $o$and cc.player_slug != all (v_used)
             and (v_kind = 'chase' or cc.kind in ('legend', 'one-of-one', 'tribute', 'special'))
             and (cc.kind != 'totw'$o$);
  execute d;
end $p$;

-- Shelving a Snow Globe is logged for the presents.
do $p$
declare d text := pg_get_functiondef('public.card_tree_place(text,boolean)'::regprocedure);
begin
  if position($o$  return card_tree();$o$ in d) = 0 then raise exception 'place'; end if;
  d := replace(d, $o$  return card_tree();$o$, $o$  if k = 'snowglobe' then
    if p_on then
      insert into card_tree_shelf (user_id, card_id) select uid, p_card
       where not exists (select 1 from card_tree_shelf where user_id = uid and card_id = p_card and taken_at is null);
    else
      update card_tree_shelf set taken_at = now() where user_id = uid and card_id = p_card and taken_at is null;
    end if;
  end if;
  return card_tree();$o$);
  execute d;
end $p$;

-- The tree lists the presents waiting under it.
do $p$
declare d text := pg_get_functiondef('public.card_tree()'::regprocedure);
begin
  if position($o$    'star', t.star);$o$ in d) = 0 then raise exception 'tree'; end if;
  d := replace(d, $o$    'star', t.star);$o$, $o$    'star', t.star,
    'presents', case when test then (select jsonb_agg(jsonb_build_object('day', null, 'tier', i) order by i) from generate_series(0, 5) i)
      else (select coalesce(jsonb_agg(jsonb_build_object('day', g.d::date, 'tier', _xmas_present_tier(uid, g.d::date)) order by g.d), '[]'::jsonb)
              from generate_series(date_trunc('day', ((select (value->>'started')::timestamptz from card_settings where key = 'christmas') at time zone 'Europe/London')) + interval '1 day',
                                   (least(now(), _xmas_ends() - interval '1 second') at time zone 'Europe/London'), interval '1 day') g(d)
             where not exists (select 1 from card_presents pr where pr.user_id = uid and pr.day = g.d::date)) end);$o$);
  execute d;
end $p$;

create or replace function public.card_tree_open_present(p_day date default null, p_tier int default null) returns jsonb language plpgsql security definer set search_path to 'public'
as $f$
declare uid uuid := auth.uid(); test boolean := is_super() and not _xmas_live(); started timestamptz; m timestamptz; v_tier int; r jsonb;
begin
  if uid is null then raise exception 'Log in to open presents'; end if;
  if not _xmas_tree_open() then raise exception 'The Christmas tree isn''t up'; end if;
  if now() >= _xmas_ends() then raise exception 'The Christmas tree has come down for this year'; end if;
  if test then
    if p_tier is null or p_tier not between 0 and 5 then raise exception 'Pick a test present'; end if;
    begin
      perform set_config('uos.present', 'on', true);
      r := card_open_pack('present' || p_tier);
      raise exception using errcode = 'P0099', message = 'test', detail = r::text;
    exception when sqlstate 'P0099' then
      get stacked diagnostics r = pg_exception_detail;
    end;
    perform set_config('uos.present', 'off', true);
    return jsonb_build_object('tier', p_tier, 'cards', (select jsonb_agg(e - 'pull_id') from jsonb_array_elements(r) e),
      'tokens', case when p_tier = 5 then 1000 else 0 end, 'test', true);
  end if;
  started := (select (value->>'started')::timestamptz from card_settings where key = 'christmas');
  m := p_day::timestamp at time zone 'Europe/London';
  if p_day is null or started is null or m <= started or m > now() or m >= _xmas_ends() then raise exception 'There''s no present for that day'; end if;
  perform pg_advisory_xact_lock(hashtext('present:' || uid::text || p_day::text));
  if exists (select 1 from card_presents where user_id = uid and day = p_day) then raise exception 'You''ve already opened that present'; end if;
  v_tier := _xmas_present_tier(uid, p_day);
  perform set_config('uos.present', 'on', true);
  r := card_open_pack('present' || v_tier);
  perform set_config('uos.present', 'off', true);
  if v_tier = 5 then update accounts set tokens = tokens + 1000 where user_id = uid; end if;
  insert into card_presents (user_id, day, tier, cards) values (uid, p_day, v_tier, r);
  return jsonb_build_object('tier', v_tier, 'cards', r, 'tokens', case when v_tier = 5 then 1000 else 0 end);
end $f$;
revoke all on function public.card_tree_open_present(date, int) from public, anon;
grant execute on function public.card_tree_open_present(date, int) to authenticated;

-- Launching records when the event started; presents come at each midnight after.
do $p$
declare d text := pg_get_functiondef('public.super_christmas_launch()'::regprocedure);
begin
  if position($o$'{"live": true}'::jsonb$o$ in d) = 0 then raise exception 'launch'; end if;
  d := replace(d, $o$'{"live": true}'::jsonb$o$, $o$jsonb_build_object('live', true, 'started', coalesce(value->'started', to_jsonb(now())))$o$);
  execute d;
end $p$;
