-- One gift to several people at once: all of them get it, or none do. Each
-- kind of gift still goes through its own function, once a person.

create or replace function super_give_many(p_users uuid[], p_what text, p_args jsonb, p_note text default null) returns integer
language plpgsql security definer set search_path to 'public' as $$
declare us uuid[]; u uuid; cards text[]; many text[]; n int;
begin
  if not is_super() then raise exception 'Super admins only'; end if;
  us := array(select distinct x from unnest(p_users) x where x is not null);
  n := cardinality(us);
  if n = 0 then raise exception 'Choose who it''s for'; end if;
  if p_what not in ('pack', 'cards', 'packs', 'tokens') then raise exception 'There''s no gift called %', p_what; end if;
  -- Numbered cards need enough of the print run left for everyone.
  if p_what = 'pack' then
    cards := array(select s->>'card' from jsonb_array_elements(p_args->'slots') s, generate_series(1, least(101, greatest(1, coalesce((s->>'n')::int, 1)))) where s ? 'card');
  elsif p_what = 'cards' then
    cards := array(select jsonb_array_elements_text(p_args->'cards'));
  end if;
  if n > 1 and cardinality(cards) > 0 then
    many := array(select c from unnest(cards) c join card_catalogue k on k.id = c and k.print_run is not null, generate_series(1, n));
    perform _card_gift_stock(many);
  end if;
  foreach u in array us loop
    begin
      if p_what = 'pack' then perform super_give_pack(u, p_args->>'name', p_args->'slots', p_note);
      elsif p_what = 'cards' then perform super_give_cards(u, cards, p_note);
      elsif p_what = 'packs' then perform super_give_packs(u, p_args->>'pack', (p_args->>'qty')::int, p_note);
      else perform super_give_tokens(u, (p_args->>'tokens')::int, p_note);
      end if;
    exception when raise_exception then
      if n = 1 then raise exception '%', sqlerrm; end if;
      raise exception 'Nothing was given. %: %', (select coalesce(nullif(display_name, ''), split_part(email, '@', 1)) from accounts where user_id = u), sqlerrm;
    end;
  end loop;
  return n;
end $$;
revoke all on function super_give_many(uuid[], text, jsonb, text) from public, anon;
grant execute on function super_give_many(uuid[], text, jsonb, text) to authenticated;

-- The log shows the last 40 gifts, counting one to several people as one.
do $$
declare f text; n text;
begin
  f := pg_get_functiondef('super_gift_info()'::regprocedure);
  n := replace(f, 'from (select * from card_gifts order by id desc limit 40) g join', 'from (select * from card_gifts where given_at in (select given_at from card_gifts group by given_at order by given_at desc limit 40)) g join');
  if n = f then raise exception 'super_gift_info not patched'; end if;
  execute n;
end $$;
