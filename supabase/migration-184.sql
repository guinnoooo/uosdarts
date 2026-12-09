-- New accounts start with 5,000 tokens (was 10,000). Existing balances are
-- unchanged. Committee logins (@uosdarts.com) still start with 0.

do $$
declare d text;
begin
  select pg_get_functiondef('public.make_account'::regproc) into d;
  if position('else 10000 end' in d) = 0 then raise exception 'make_account has changed: starting tokens not found'; end if;
  execute replace(d, 'else 10000 end', 'else 5000 end');
end $$;

alter table public.accounts alter column tokens set default 5000;
