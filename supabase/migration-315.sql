-- Ranked battles can be against anyone within 350 points (or your nearest 25),
-- and the ranking lists people still in their placement battles, with their
-- rating, under everyone who's placed.
do $do$
declare r record; f text; n text;
begin
  for r in select * from (values
    ('_squad_pool', 'abs(x.elo - me.r) <= 200 or row_number() over (order by abs(x.elo - me.r), x.user_id) <= 15', 'abs(x.elo - me.r) <= 350 or row_number() over (order by abs(x.elo - me.r), x.user_id) <= 25'),
    ('squad_ranking', $a$      'last', (select$a$, $a$      'placing_now', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'rating', round(r.rating), 'played', r.played, 'won', r.won, 'me', r.user_id = auth.uid()) order by r.rating desc, r.name), '[]') from r where r.at is null and r.played > 0),
      'last', (select$a$)) v(fn, was, now_)
  loop
    f := pg_get_functiondef(r.fn::regproc);
    n := replace(f, r.was, r.now_);
    if n = f then raise exception 'Nothing to change in %', r.fn; end if;
    execute n;
  end loop;
end $do$;
