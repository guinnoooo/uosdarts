-- profile_view includes the fantasy team, and working that out fills a
-- points cache the first time a gameweek is asked for. A STABLE function runs
-- in a read-only transaction through the API, so whenever the cache was cold
-- the call failed (HTTP 405) and My Profile wouldn't load. It's VOLATILE now.
alter function public.profile_view(text, text) volatile;
