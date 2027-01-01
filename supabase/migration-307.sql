-- The throwing game feels the same everywhere. How it feels is kept in
-- card_settings 'throwing': the lab can save it, and battles and the tutorial
-- play with it. odds are how often a decent thrower hits a double (d) and a
-- treble (t) with each rating from 50 to 100, which is how well the other side
-- finishes, so neither has an edge (oddsOf in throwing.js).
insert into card_settings (key, value) values ('throwing', '{"tight":[30,8.5],"wide":[80,48],"sway":[16,5],"beat":[0.85,2],"mid":85,"odds":{"d":[0.166,0.17,0.174,0.178,0.182,0.186,0.19,0.194,0.199,0.203,0.208,0.212,0.217,0.222,0.227,0.232,0.237,0.242,0.247,0.253,0.259,0.264,0.27,0.276,0.282,0.289,0.295,0.302,0.309,0.316,0.323,0.331,0.338,0.346,0.355,0.363,0.372,0.381,0.391,0.4,0.411,0.421,0.432,0.444,0.456,0.468,0.481,0.495,0.509,0.524,0.539],"t":[0.125,0.129,0.132,0.136,0.14,0.144,0.148,0.152,0.156,0.161,0.165,0.17,0.175,0.18,0.185,0.19,0.196,0.202,0.207,0.213,0.22,0.226,0.233,0.24,0.247,0.254,0.262,0.27,0.278,0.286,0.295,0.304,0.313,0.323,0.332,0.343,0.353,0.364,0.375,0.386,0.398,0.41,0.423,0.436,0.449,0.463,0.477,0.491,0.506,0.521,0.537]}}')
on conflict (key) do update set value = excluded.value;

create or replace function _throw_feel() returns jsonb
language sql stable security definer set search_path to 'public' as $$ select value - 'odds' from card_settings where key = 'throwing' $$;
revoke all on function _throw_feel() from public, anon, authenticated;

-- What's saved, or with p_feel saves it first (super admins).
create or replace function super_throw_feel(p_feel jsonb default null, p_odds jsonb default null) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare k text; r text;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  if p_feel is not null then
    foreach k in array array['tight', 'wide', 'sway', 'beat'] loop
      if jsonb_typeof(p_feel->k) is distinct from 'array' or jsonb_array_length(p_feel->k) != 2 or jsonb_typeof(p_feel->k->0) != 'number' or jsonb_typeof(p_feel->k->1) != 'number' then raise exception 'Those settings don''t look right'; end if;
    end loop;
    if (p_feel->>'mid')::numeric not between 80 and 95 or p_feel->'mid' is null then raise exception 'An 85 card has to feel like 80 to 95'; end if;
    foreach r in array array['d', 't'] loop
      if jsonb_typeof(p_odds->r) is distinct from 'array' or jsonb_array_length(p_odds->r) != 51 or exists (select 1 from jsonb_array_elements_text(p_odds->r) x where x::numeric not between 0 and 1) then raise exception 'Those settings don''t look right'; end if;
    end loop;
    insert into card_settings (key, value) values ('throwing', jsonb_build_object('tight', p_feel->'tight', 'wide', p_feel->'wide', 'sway', p_feel->'sway', 'beat', p_feel->'beat', 'mid', p_feel->'mid', 'odds', p_odds))
    on conflict (key) do update set value = excluded.value;
  end if;
  return _throw_feel();
end $$;
revoke all on function super_throw_feel(jsonb, jsonb) from public, anon;
grant execute on function super_throw_feel(jsonb, jsonb) to authenticated;

do $do$
declare r record; f text; n text;
begin
  for r in select * from (values
    ('_squad_run', 'v0 int; n int := 0;', 'v0 int; n int := 0; od jsonb := (select value->''odds'' from card_settings where key = ''throwing''); hit_d float8[] := array(select e::float8 from jsonb_array_elements_text(od->''d'') with ordinality y(e, o) order by o); hit_t float8[] := array(select e::float8 from jsonb_array_elements_text(od->''t'') with ordinality y(e, o) order by o); rt int;'),
    ('_squad_run', 'ov := greatest(0, (_squad_ovr(av) - 50) / 50);', 'rt := round(greatest(50, least(100, _squad_ovr(av))))::int - 49;'),
    ('_squad_run', '0.17 + 0.32 * power(ov, 1.7) + case', 'hit_d[rt] + case'),
    ('_squad_run', '0.12 + 0.36 * power(ov, 1.5)', 'hit_t[rt]'),
    ('_squad_run', ' ov float8;', ''),
    ('_squad_battle', '''id'', b.id,', '''id'', b.id, ''feel'', _throw_feel(),'),
    ('squad_state', '''live'', _squad_live(),', '''live'', _squad_live(), ''feel'', _throw_feel(),')) v(fn, was, now_)
  loop
    f := pg_get_functiondef(r.fn::regproc);
    n := replace(f, r.was, r.now_);
    if n = f then raise exception 'Nothing to change in %: %', r.fn, r.was; end if;
    execute n;
  end loop;
end $do$;
