-- Chopmaster: Sam can put anyone out at any time (through already or not),
-- put anyone back in whichever round they went out, or remove someone
-- altogether (added by mistake).
create or replace function chop_set_out(p_person bigint, p_out boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r chop_rounds; last int;
begin
  perform _chop_check();
  r := _chop_round();
  if p_out then
    select coalesce(r.n, max(n)) into last from chop_rounds;
    if last is null then raise exception 'Chopmaster hasn''t started'; end if;
    if r.n is not null then perform chop_unreply(p_person); end if;
    update chop_people set out_round = last where id = p_person and out_round is null;
  else
    if r.n is null then raise exception 'There''s no round on to put them back into'; end if;
    update chop_people set out_round = null where id = p_person;
  end if;
end $$;

create or replace function chop_remove_person(p_person bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _chop_check();
  -- Close the gap in this round's reply order first.
  if (_chop_round()).n is not null then perform chop_unreply(p_person); end if;
  update chop_rounds set chopmaster = null where chopmaster = p_person;
  delete from chop_people where id = p_person;
end $$;

revoke all on function chop_remove_person(bigint) from public, anon;
grant execute on function chop_remove_person(bigint) to authenticated;
