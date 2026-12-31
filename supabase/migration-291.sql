-- Gift packs and cards given straight to a collection can hold up to 100
-- cards (was 40), and can't ask for more of a numbered card than its print
-- run has left: a pack like that could never be opened.

create or replace function _card_gift_stock(p_cards text[]) returns void
language plpgsql stable security definer set search_path to 'public' as $$
declare r record;
begin
  for r in
    select c.name, x.n, greatest(0, c.print_run - (select count(*) from card_pulls p where p.card_id = c.id and p.serial between 1 and c.print_run)) as left_
      from (select id, count(*) as n from unnest(p_cards) id group by id) x join card_catalogue c on c.id = x.id
     where c.print_run is not null
  loop
    if r.n > r.left_ then raise exception 'Only % of that % card left', r.left_, r.name; end if;
  end loop;
end $$;
revoke all on function _card_gift_stock(text[]) from public, anon, authenticated;

do $$
declare f text; n text;
begin
  f := pg_get_functiondef('super_give_pack(uuid, text, jsonb, text)'::regprocedure);
  n := replace(f, 'if jsonb_array_length(out) not between 1 and 40 then raise exception ''A pack has 1 to 40 cards''; end if;',
    E'if jsonb_array_length(out) not between 1 and 100 then raise exception ''A pack has 1 to 100 cards''; end if;\n  perform _card_gift_stock(array(select e->>''card'' from jsonb_array_elements(out) e where e ? ''card''));');
  n := replace(n, 'n := greatest(1, coalesce((s->>''n'')::int, 1));', 'n := least(101, greatest(1, coalesce((s->>''n'')::int, 1)));');
  if position('_card_gift_stock' in n) = 0 or position('least(101' in n) = 0 then raise exception 'super_give_pack not patched'; end if;
  execute n;
  f := pg_get_functiondef('super_give_cards(uuid, text[], text)'::regprocedure);
  n := replace(f, 'not between 1 and 40 then raise exception ''Give 1 to 40 cards at a time''; end if;', E'not between 1 and 100 then raise exception ''Give 1 to 100 cards at a time''; end if;\n  perform _card_gift_stock(p_cards);');
  if n = f then raise exception 'super_give_cards not patched'; end if;
  execute n;
end $$;
