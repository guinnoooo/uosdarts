-- Jumbo packs: 13 cards at Standard odds and 2 at Holo-or-better odds
-- (was 14 and 1).

do $$
declare d text;
begin
  select pg_get_functiondef('public.card_open_pack'::regproc) into d;
  if position('array_fill(''std''::text, array[14]) || array[''hi'']' in d) = 0 then raise exception 'card_open_pack has changed'; end if;
  execute replace(d, 'array_fill(''std''::text, array[14]) || array[''hi'']', 'array_fill(''std''::text, array[13]) || array[''hi'', ''hi'']');
end $$;
