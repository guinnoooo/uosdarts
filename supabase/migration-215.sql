-- New tiers for laughies (1, 5, 25, 100, 500), chat messages (1, 25, 100,
-- 500, 1,000) and legs in 21 darts or fewer (1, 5, 25, 100, 250). The old
-- ones go (and come off anyone's pinned badges); everyone's are worked out
-- again straight away.

delete from public.badge_defs where family in ('laugh', 'msg', 'sheet');

insert into public.badge_defs (key, family, label, icon, goal, stacks, tier, sort) values
  ('sheet-1',   'sheet', 'Win a leg in 21 darts or fewer',     '⚡', 1,   false, 1, 300),
  ('sheet-5',   'sheet', 'Win 5 legs in 21 darts or fewer',    '⚡', 5,   false, 2, 301),
  ('sheet-25',  'sheet', 'Win 25 legs in 21 darts or fewer',   '⚡', 25,  false, 3, 302),
  ('sheet-100', 'sheet', 'Win 100 legs in 21 darts or fewer',  '⚡', 100, false, 4, 303),
  ('sheet-250', 'sheet', 'Win 250 legs in 21 darts or fewer',  '⚡', 250, false, 5, 304),
  ('laugh-1',   'laugh', 'Get a laughie',       '😆', 1,   false, 1, 500),
  ('laugh-5',   'laugh', 'Get 5 laughies',      '😆', 5,   false, 2, 501),
  ('laugh-25',  'laugh', 'Get 25 laughies',     '😆', 25,  false, 3, 502),
  ('laugh-100', 'laugh', 'Get 100 laughies',    '😆', 100, false, 4, 503),
  ('laugh-500', 'laugh', 'Get 500 laughies',    '😆', 500, false, 5, 504),
  ('msg-1',    'msg', 'Send a chat message',      '💬', 1,    false, 1, 600),
  ('msg-25',   'msg', 'Send 25 chat messages',    '💬', 25,   false, 2, 601),
  ('msg-100',  'msg', 'Send 100 chat messages',   '💬', 100,  false, 3, 602),
  ('msg-500',  'msg', 'Send 500 chat messages',   '💬', 500,  false, 4, 603),
  ('msg-1000', 'msg', 'Send 1,000 chat messages', '💬', 1000, false, 5, 604);

-- Pinned badges that no longer exist come off.
update public.account_profiles p
   set pinned_badges = coalesce((select array_agg(x order by o) from unnest(p.pinned_badges) with ordinality u(x, o)
                                  where exists (select 1 from public.badge_defs d where d.key = x)), '{}')
 where cardinality(pinned_badges) > 0;

select public.refresh_badges();
