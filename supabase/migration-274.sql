-- Chopmaster's market settles everyone out of the competition:
-- - anyone on the market who isn't in Chopmaster at all (or has been
--   removed from it) is settled as lost, and reopened if they're added back;
-- - adding or removing someone syncs the market straight away;
-- - the two selections settled by hand when their players went out
--   (Mikey Guinness, Henry Gascoigne) are recorded as Chopmaster's, so Put
--   back reopens them like anyone else.
do $$
declare d text := pg_get_functiondef('_chop_futures_sync()'::regprocedure);
  a text := $a$  update futures_selections set proposed = null, proposed_reason = null, proposed_at = null, proposed_form = null
   where market_id = c.futures_market and result is not null and proposed_reason like 'Chopmaster:%';$a$;
  b text := $b$  -- On the market but not in Chopmaster: out of the competition.
  for r in select s.id from futures_selections s
            where s.market_id = c.futures_market and s.result is null
              and not exists (select 1 from chop_people p where _chop_sel(p.id) = s.id) loop
    perform settle_future_selection(r.id, 'lost');
    insert into chop_settled values (r.id) on conflict do nothing;
  end loop;
  update futures_selections set proposed = null, proposed_reason = null, proposed_at = null, proposed_form = null
   where market_id = c.futures_market and result is not null and proposed_reason like 'Chopmaster:%';$b$;
begin
  if position('not in Chopmaster: out of the competition' in d) = 0 then
    if position(a in d) = 0 then raise exception '_chop_futures_sync has changed'; end if;
    execute replace(d, a, b);
  end if;

  d := pg_get_functiondef('chop_add_person(text,uuid)'::regprocedure);
  if position('_chop_futures_sync' in d) = 0 then
    if position('  return id;' in d) = 0 then raise exception 'chop_add_person has changed'; end if;
    execute replace(d, '  return id;', E'  perform _chop_futures_sync();\n  return id;');
  end if;

  d := pg_get_functiondef('chop_remove_person(bigint)'::regprocedure);
  if position('_chop_futures_sync' in d) = 0 then
    if position('end $function$' in d) = 0 then raise exception 'chop_remove_person has changed'; end if;
    execute regexp_replace(d, E'end \\$function\\$\\s*$', E'  perform _chop_futures_sync();\nend $function$\n');
  end if;
end $$;

insert into chop_settled (selection)
select s.id from chop_people p join futures_selections s on s.id = _chop_sel(p.id)
 where p.out_round is not null and s.result = 'lost'
on conflict do nothing;

select _chop_futures_sync();
