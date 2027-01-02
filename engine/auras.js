// Auras (D129, 3b): what somebody gives everybody on their side who stands near them.
//
// A trait has `aura: { feet, gives }`. Who is in it is worked out from where everybody
// stands, each time it is asked, and never written down, so nothing has to be put on or
// taken off as they move. effects.ts folds the answer in with everything else on a
// creature, so a save, the odds of one and a condition held off all know about it.
//
// A creature only knows itself. In a fight where somebody has an aura, each also carries
// where to look for the others, under a symbol: that is copied with `{ ...c }`, so asking
// "what if I stood there" works, and it is never saved.
import { CELL_FEET, hasLineOfSight, occupiedCells, sightCell, xy } from './grid.js?v=mye1qhee';
                                           
import { holds } from './traits.js?v=mye1qhee';
                                         
                                          
                                            

const HALO = Symbol('auras');
                                                               
                              

/** Whether anybody in their fight has an aura at all: asked first, as most fights have none. */
export const inHalo = (c        )          => Boolean((c        )[HALO]);

/** Tells everybody in a fight who has an aura. Asked for whenever its list of creatures is made or grows. */
export function spreadAuras                                                       (e   )    {
  const from = e.combatants.filter(c => c.traits?.some(t => t.aura));
  for (const c of e.combatants                        ) {
    if (from.length) c[HALO] = { fight: e, from };
    else if (c[HALO]) delete c[HALO];
  }
  return e;
}

// Whose they are, and not whose side they are made to fight on: a dominated friend is still one.
const same = (a           , b           )          => (a.own ?? a.side) === (b.own ?? b.side);

function reaches(map           , by           , c           , feet        )          {
  if (by.id === c.id) return true;
  if (!by.position || !c.position) return false;
  // The squares any Emanation covers (areaCells, saves.ts), asked about one creature.
  const at = sightCell(by);
  return occupiedCells(map, c.position, c.footprint).some(i => {
    const p = xy(map, i);
    return Math.hypot(p.x - at.x, p.y - at.y) <= feet / CELL_FEET + 0.001 && hasLineOfSight(map, at, p);
  });
}

/** Whether whoever has it stands with a friend who can act, and it is that friend or themselves who is asked about. */
const company = (halo      , by           , c           , feet        )          => {
  const able = (x           )          => x.hp > 0 && !x.conditions.some(y => y.name === 'incapacitated');
  return able(by) && (c.id !== by.id ? able(c) : (halo.fight                                          ).combatants.some(x => x.id !== by.id && same(x, by) && able(x) && reaches(halo.fight.map, by, x, feet)));
};

const live = (by           )          => (by.hp > 0 ? (by.traits ?? []).filter(t => t.aura && holds(by, t)) : []);
/** Of two auras of one name only the better counts. */
const size = (g       )         => g.saveAll ?? 0;

/** What the auras around somebody give them now. */
export function aurasOn(c           , about                       )                                                   {
  const halo = (c        )[HALO];
  if (!halo) return [];
  const best = new Map                                                        ();
  for (const it of halo.from) {
    if (!same(it, c)) continue;
    // A copy asked about stands where the copy stands.
    const by = it.id === c.id ? c : it;
    for (const t of live(by)) {
      const { feet, gives } = t.aura , had = best.get(t.name);
      if (t.aura .company && !company(halo, by, c, feet)) continue;
      if (about(gives) && (!had || size(gives) > size(had.gives)) && reaches(halo.fight.map, by, c, feet)) best.set(t.name, { gives, name: t.name, source: by.id });
    }
  }
  return [...best.values()];
}

/** How far their own aura goes now, and what it is called; null without one, or while it is out. */
export function auraOf(c           )                                           {
  const on = live(c);
  return on.length ? { feet: Math.max(...on.map(t => t.aura .feet)), names: on.map(t => t.name) } : null;
}

/** How many friends would be in an aura with this one standing there: theirs around the friends, or a friend's around them. */
export function auraCompany(c           , at                       )         {
  const halo = (c        )[HALO];
  if (!halo || !at) return 0;
  const me = { ...c, position: at }, friends = halo.from.filter(x => x.id !== c.id && x.hp > 0 && same(x, c));
  const mine = auraOf(c);
  return friends.filter(x => { const a = auraOf(x); return a && reaches(halo.fight.map, x, me, a.feet); }).length
    + (mine ? (halo.fight                                          ).combatants.filter(x => x.id !== c.id && x.hp > 0 && same(x, c) && reaches(halo.fight.map, me, x, mine.feet)).length : 0);
}
