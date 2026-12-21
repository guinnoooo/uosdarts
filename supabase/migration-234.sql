-- Profile sections are on unless someone turns one off. hidden_sections
-- holds the ones they've switched off; sections keeps their order.
alter table public.account_profiles add column if not exists hidden_sections text[] not null default '{}';

do $p$
declare d text := pg_get_functiondef('public.profile_view(text,text)'::regprocedure);
begin
  if position($o$'sections', coalesce(to_jsonb(pr.sections), '[]'::jsonb),$o$ in d) = 0 then raise exception 'missing sections'; end if;
  d := replace(d, $o$'sections', coalesce(to_jsonb(pr.sections), '[]'::jsonb),$o$,
$o$'sections', (select coalesce(jsonb_agg(k order by o), '[]'::jsonb) from (
        select k, min(o) as o from (
          select k, o from unnest(coalesce(pr.sections, '{}')) with ordinality u(k, o)
          union all
          select k, 100 + o from unnest(array['cards', 'badges', 'players', 'match', 'fantasy']) with ordinality u(k, o)) x
         where k in ('cards', 'badges', 'players', 'match', 'fantasy')
           and k != all (coalesce(pr.hidden_sections, '{}'))
         group by k) y),
    'hidden_sections', coalesce(to_jsonb(pr.hidden_sections), '[]'::jsonb),$o$);
  execute d;
end $p$;

create or replace function public.profile_hide_sections(p_hidden text[])
returns void language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); h text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  select coalesce(array_agg(distinct x), '{}') into h
    from unnest(coalesce(p_hidden, '{}')) x where x in ('cards', 'match', 'fantasy', 'badges', 'players');
  insert into account_profiles (user_id, hidden_sections) values (uid, h)
  on conflict (user_id) do update set hidden_sections = h, updated_at = now();
end $$;

revoke all on function public.profile_hide_sections(text[]) from public, anon;
grant execute on function public.profile_hide_sections(text[]) to authenticated;
