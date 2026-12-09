-- The six Season 2 signatures are each player's nickname, written in the
-- signature font (info.sig is what the card writes; without it, the name).
update card_catalogue c set info = c.info || jsonb_build_object('sig', v.sig)
from (values ('signature:tom-halliday--s2', 'Package'), ('signature:danny-hartland--s2', 'Throb'), ('signature:aidan-wood--s2', 'Pummer'),
             ('signature:jack-warby--s2', 'Warby'), ('signature:adam-khalil--s2', 'Sex God'), ('signature:tom-graham--s2', 'TG')) v(id, sig)
where c.id = v.id;
