-- Draft pays fewer tokens: 25, 50, 75 and 250 for one to four wins (they were
-- 75, 100, 100 and 500). The packs are the same. With more specials in packs
-- since migration 290, a draft was giving back about 105% of its entry; this
-- makes it about 80%.
create or replace function _draft_rewards() returns jsonb
language sql immutable as $$
  select '[{"packs": {"standard": 1}, "tokens": 0}, {"packs": {"standard": 1}, "tokens": 25}, {"packs": {"premium": 1}, "tokens": 50},
           {"packs": {"premium": 2}, "tokens": 75}, {"packs": {"jumbo": 1}, "tokens": 250}]'::jsonb;
$$;
