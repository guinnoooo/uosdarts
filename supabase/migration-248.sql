-- Snow Globe trade-in is now 3 for 1, and Snow Globes on the shelf can't be
-- handed in. If you have two copies of a shelved globe, the spare can go; the
-- last copy stays.
do $o$ declare d text := pg_get_functiondef('public.card_tree_swap(bigint[],text)'::regprocedure);
begin
  if position('then 10 else 5 end;' in d) = 0 or position('  delete from card_pulls where id = any (ids);' in d) = 0 then
    raise exception 'card_tree_swap has changed';
  end if;
  d := replace(d, 'then 10 else 5 end;', 'then 10 else 3 end;');
  d := replace(d, '  delete from card_pulls where id = any (ids);', $p$  if c.kind = 'snowglobe' and exists (
       select 1 from card_tree t, unnest(coalesce(t.shelved, '{}')) s
        where t.user_id = uid
          and exists (select 1 from card_pulls p where p.id = any (ids) and p.card_id = s)
          and not exists (select 1 from card_pulls p where p.user_id = uid and p.card_id = s and p.id != all (ids))) then
    raise exception 'Snow Globes on your shelf can''t be traded in';
  end if;
  delete from card_pulls where id = any (ids);$p$);
  execute d;
end $o$;
