-- Round robin is back as a tournament format ('groups': everyone plays
-- everyone in their group, no knockout, top of the table wins).
--  - admin_group_places records each player's finishing place, which the
--    admin page now sends when a round robin is finished. A PC run as a round
--    robin doesn't send anyone to the Europa (there's no knockout to miss).
--  - Order of merit points for a round robin go by finishing place
--    (group_1, group_2, ...), and the recorded winner counts as the winner,
--    so it shows as a PC win where it matters.
do $$
declare d text; a text;
begin
  d := pg_get_functiondef('admin_group_places'::regproc);
  a := 'if not t.is_pc then return 0; end if;';
  if position(a in d) = 0 then raise exception 'group_places anchor missing'; end if;
  execute replace(d, a, 'if not t.is_pc or t.format = ''groups'' then return 0; end if;');

  d := pg_get_functiondef('admin_award_points'::regproc);
  a := 'case when reach.key = ''groups''';
  if position(a in d) = 0 then raise exception 'award anchor 1 missing'; end if;
  d := replace(d, a, 'case when reach.key = ''groups'' or t.format = ''groups''');
  a := 'when final_winner is not null and tp.player_id = final_winner then ''winner''';
  if position(a in d) = 0 then raise exception 'award anchor 2 missing'; end if;
  d := replace(d, a, 'when t.format = ''groups'' and tp.player_id = t.champion_id then ''winner''
      when t.format = ''groups'' then ''groups''
      ' || a);
  execute d;
end $$;
