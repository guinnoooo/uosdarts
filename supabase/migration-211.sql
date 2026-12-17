-- Profiles: a name of your own (shown above your real name), and which of
-- the pinned cards, favourite match and fantasy team sections show, in your
-- order. Nothing shows until you turn it on.

alter table public.account_profiles add column if not exists title text check (char_length(title) <= 40);
alter table public.account_profiles add column if not exists sections text[] not null default '{}'
  check (sections <@ array['cards','match','fantasy'] and cardinality(sections) <= 3);

-- Anyone who already pinned something keeps it showing.
update public.account_profiles
   set sections = array_remove(array[case when cardinality(pinned_cards) > 0 then 'cards' end,
                                     case when pinned_match is not null then 'match' end], null)
 where sections = '{}';

-- profile_save now takes the name and sections too. A null leaves that
-- part as it is, so older pages that only send bio and hometown still work.
drop function if exists public.profile_save(text, text);
create or replace function public.profile_save(p_bio text, p_hometown text, p_title text default null, p_sections text[] default null)
returns void language plpgsql security definer set search_path to 'public' as $$
declare uid uuid := auth.uid(); secs text[];
begin
  if not exists (select 1 from accounts where user_id = uid and not banned) then raise exception 'Log in first'; end if;
  if p_sections is not null then
    select coalesce(array_agg(x order by o), '{}') into secs
      from (select distinct on (x) x, o from unnest(p_sections) with ordinality u(x, o)
             where x in ('cards', 'match', 'fantasy') order by x, o) d;
  end if;
  insert into account_profiles (user_id, bio, hometown, title, sections)
  values (uid, nullif(left(trim(p_bio), 200), ''), nullif(left(trim(p_hometown), 40), ''),
          nullif(left(trim(p_title), 40), ''), coalesce(secs, '{}'))
  on conflict (user_id) do update set
    bio = excluded.bio, hometown = excluded.hometown,
    title = case when p_title is null then account_profiles.title else excluded.title end,
    sections = coalesce(secs, account_profiles.sections),
    updated_at = now();
end $$;
revoke all on function public.profile_save(text, text, text, text[]) from public, anon;
grant execute on function public.profile_save(text, text, text, text[]) to authenticated;

do $t$
declare d text; n text;
begin
  d := pg_get_functiondef('public.profile_view(text,text)'::regprocedure);
  n := replace(d, $$'banner', pr.banner_path,$$, $$'banner', pr.banner_path,
    'title', pr.title,
    'sections', coalesce(to_jsonb(pr.sections), '[]'::jsonb),$$);
  if n = d then raise exception 'pattern not found'; end if;
  execute n;
end $t$;
