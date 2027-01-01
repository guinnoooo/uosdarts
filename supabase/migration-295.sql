-- The Draft leaderboard: the ten best-rated teams anyone has drafted. A team's
-- rating is now kept from when its last card is picked, so the weekly ratings
-- update doesn't change drafts that have already been played.

alter table drafts add column if not exists rating smallint;

create or replace function _draft_rate() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.rating is null and cardinality(new.squad) = 6 then new.rating := _draft_team(new.squad); end if;
  return new;
end $$;
revoke all on function _draft_rate() from public, anon, authenticated;
drop trigger if exists draft_rate on drafts;
create trigger draft_rate before insert or update of squad on drafts for each row execute function _draft_rate();

update drafts set rating = _draft_team(squad) where rating is null and cardinality(squad) = 6 and ver = 3;
create index if not exists drafts_best on drafts (rating desc, wins desc, id) where status = 'done' and not test and ver = 3;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('draft_state()'::regprocedure);
  n := replace(f, '''rating'', _draft_team(x.squad)', '''rating'', x.rating');
  n := replace(n, '''rating'', case when cardinality(d.squad) = 6 then _draft_team(d.squad) end', '''rating'', d.rating');
  if position('_draft_team' in n) > 0 or n = f then raise exception 'draft_state not patched'; end if;
  execute n;
end $$;

-- Best rating first, then how far it got, then whoever did it first.
create or replace function draft_top() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  perform _draft_check();
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'name', coalesce(nullif(a.display_name, ''), split_part(a.email, '@', 1)), 'mine', d.user_id = auth.uid(),
      'rating', d.rating, 'wins', d.wins, 'at', d.created_at,
      'squad', (select jsonb_agg(_draft_card(x.id) order by x.o) from unnest(d.squad) with ordinality x(id, o)))
      order by d.rating desc, d.wins desc, d.id), '[]')
    from (select t.* from drafts t join accounts b using (user_id)
           where t.status = 'done' and not t.test and t.ver = 3 and t.rating is not null and not b.banned
           order by t.rating desc, t.wins desc, t.id limit 10) d
    join accounts a using (user_id));
end $$;
revoke all on function draft_top() from public, anon;
grant execute on function draft_top() to authenticated;
