-- Profiles and player pages are one page now. profile_view can find the
-- account linked to a player (p_slug), and includes the fantasy team.
drop function if exists public.profile_view(text);
create or replace function public.profile_view(p_name text default null, p_slug text default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare a accounts; pr account_profiles; cur date;
begin
  if p_slug is not null then
    select a2.* into a from accounts a2 join players p on p.id = a2.player_id where p.slug = p_slug;
  elsif p_name is null then
    select * into a from accounts where user_id = auth.uid();
  else
    select * into a from accounts where lower(display_name) = lower(trim(p_name));
  end if;
  if a.user_id is null then return null; end if;
  select * into pr from account_profiles where user_id = a.user_id;
  select max(gw) into cur from fantasy_gws() where locks_at <= now();
  return jsonb_build_object(
    'name', a.display_name,
    'joined', a.created_at,
    'me', a.user_id = auth.uid(),
    'bio', pr.bio,
    'hometown', pr.hometown,
    'banner', pr.banner_path,
    -- Their fantasy team as it was in the latest week that has started, so
    -- nobody sees next week's picks early.
    'fantasy', (select jsonb_build_object('user_id', t.user_id, 'name', t.name, 'gw', cur,
                   'week', case when cur is not null and exists (select 1 from fantasy_picks fp where fp.user_id = t.user_id and fp.gw <= cur)
                                then fantasy_team_points(t.user_id, cur) end)
                  from fantasy_teams t where t.user_id = a.user_id),
    'player', (select jsonb_build_object('id', p.id, 'name', p.name, 'slug', p.slug, 'photo', ph.url)
                 from players p left join player_photos ph on ph.player_id = p.id where p.id = a.player_id),
    'cards_owned', (select count(distinct cp.card_id) from card_pulls cp join card_catalogue c on c.id = cp.card_id and c.active where cp.user_id = a.user_id),
    'cards_total', (select count(*) from card_catalogue where active),
    'cards', coalesce((select jsonb_agg(x order by array_position(pr.pinned_cards, x.id)) from (
        select c.id, c.kind, c.player_slug, c.name, c.info, c.print_run,
               (array_agg(cp.serial order by cp.serial) filter (where cp.serial is not null))[1] as serial,
               coalesce(max(cp.prestige), 0)::int as prestige
          from card_catalogue c join card_pulls cp on cp.card_id = c.id and cp.user_id = a.user_id
         where c.id = any (coalesce(pr.pinned_cards, '{}'))
         group by c.id) x), '[]'::jsonb),
    'match', (select jsonb_build_object(
                 'id', m.id, 'event', case when coalesce(t.is_friendly, false) then 'Friendly' else t.name end,
                 'round', m.round, 'at', coalesce(m.finished_at, m.updated_at),
                 'p1', coalesce(p1.name, m.p1_name), 'p2', coalesce(p2.name, m.p2_name),
                 'p1_slug', p1.slug, 'p2_slug', p2.slug,
                 'p1_legs', m.p1_legs, 'p2_legs', m.p2_legs, 'p1_sets', m.p1_sets, 'p2_sets', m.p2_sets, 'sets', coalesce(m.sets_to_win, 0) > 0,
                 'p1_avg', (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) from visits v where v.match_id = m.id and v.player = 1),
                 'p2_avg', (select round(sum(v.score)::numeric / nullif(sum(v.darts), 0) * 3, 2) from visits v where v.match_id = m.id and v.player = 2),
                 'winner', match_winner_side(m))
                from matches m join tournaments t on t.id = m.tournament_id and t.deleted_at is null
                left join players p1 on p1.id = coalesce(m.player1_id, m.counted_p1_id)
                left join players p2 on p2.id = coalesce(m.player2_id, m.counted_p2_id)
               where m.id = pr.pinned_match and m.status = 'complete'));
end $$;
grant execute on function public.profile_view(text, text) to anon, authenticated;
