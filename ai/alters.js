// When the computer alters a spell (D129, 3a). It weighs each spell as it is and again with
// each option that could matter, through the same sums, and an option has to earn its points.
                                                        
import { alterFits, alterLimit, alterSpell, pointsLeft } from '../engine/alters.js?v=mye0g5ha';
                                                 
import { defensesOf } from '../engine/effects.js?v=mye0g5ha';
import { damageMultiplier } from '../engine/attack.js?v=mye0g5ha';
import { creatureDistance } from '../engine/grid.js?v=mye0g5ha';
import { spellData, targetCountFor } from '../engine/spells.js?v=mye0g5ha';
                                                                    
                                                                
import { isLasting } from './lasting.js?v=mye0g5ha';

/** What is scored: enough of a candidate to put a price on it. */
                                                                                            

/** What a point is worth: little with all of them left, and more the fewer there are, so that some are kept for later fights. */
const pointWorth = (c           , pool         )         => {
  if (!pool) return 0;
  const it = Object.values(c.charms ?? {}).find(x => x.pool === pool);
  return it?.left ? 1.2 * it.uses  / it.left : 99;
};

/** Whether an option could do anything here. What it is worth, the score says. */
function could(c           , s           , x       , foes             , friends             , e           )                {
  const types = x.types ?? x.into;
  if (types) {
    // Only where what it deals is held off by somebody, and another type is not.
    const own = s.damageTypes[0]              , off = foes.filter(t => damageMultiplier(own, defensesOf(t)) < 1);
    if (!off.length) return null;
    const worth = (type            )         => foes.reduce((n, t) => n + damageMultiplier(type, defensesOf(t)), 0);
    const best = types.reduce((a, b) => (worth(b) > worth(a) ? b : a));
    return worth(best) > worth(own) ? `${x.name}/${best}` : null;
  }
  if (x.spares) return friends.some(f => f !== c && f.hp > 0) ? x.name : null;
  if (x.farther) return (s.range ?? 0) > 5 && !foes.some(t => creatureDistance(c, t, e.map) <= s.range ) ? x.name : null;
  if (x.adds) return x.name;
  // Hit Dice are for resting first: no more than half of them go on this.
  if (x.hitDice) return c.hitDice && c.hitDice.spent * 2 < c.hitDice.total ? x.name : null;
  // More targets, a longer time and silence are left to a player.
  return x.hinders || x.quick ? x.name : null;
}

/**
 * Every spell as it is, and each altered way of casting it worth weighing. What the caller
 * adds to `out` while it has one of them in hand is priced here, once it asks for the next.
 */
export function* versions(
  e           , c           , list                 , foes             , friends             , out          ,
)                                                   {
  const mine = e.turn.id === c.id, turn = mine ? e.turn : undefined, quick           = [], level = (name        )         => spellData(name).level;
  const ahead = foes.reduce((n, t) => n + t.hp, 0), done = ahead < 2 * (c.level ?? 1);
  for (const s of list) {
    let data           ;
    try { data = spellData(s.name); } catch { continue; }
    yield { s, data };
    if (!c.alters || s.reason) continue;
    const open = c.alters.filter(x => !alterFits(c, data, x) && pointsLeft(c, x.pool) >= (x.cost ?? 0)), beside = done ? [] : open.filter(x => x.beside);
    const singles = open.filter(x => !x.beside && (!isLasting(data) || x.quick) && (!done || x.spares)).flatMap(x => {
      const name = could(c, data, x, foes, friends, e);
      return name ? [{ x, names: [name] }] : [];
    });
    const pairs = alterLimit(c) > 1 ? singles.flatMap(a => (a.x.quick ? [] : singles.filter(b => b.x.quick).map(b => ({ x: b.x, names: [...a.names, ...b.names] })))) : [];
    const free = beside.map(x => x.name);
    const ways = [...(free.length ? [free] : []), ...[...singles, ...pairs].flatMap(({ names }) => (free.length ? [[...names, ...free], names] : [names]))];
    const tried = new Set        ();
    for (const names of ways) {
      const as = alterSpell(c, data, names, turn, foes);
      if ('problem' in as || tried.has(names.join())) continue;
      tried.add(names.join());
      const by = as.s.altered .by, from = out.length, fast = by.some(x => x.quick);
      yield { s: { ...s, range: as.s.range, cost: fast ? 'bonus' : s.cost, targetCount: targetCountFor(as.s, s.castAt) }, data: as.s };
      // What is paid for only when it is used mostly is.
      const price = by.reduce((n, x) => n + (x.hitDice ?? 0) * 3 + (x.cost ?? 1) * pointWorth(c, x.pool) * (x.beside ? 0.6 : 1), 0);
      for (const o of out.splice(from)) {
        if (!o.spell || o.score - price <= 0) continue;
        const it = { ...o, score: o.score - price, spell: { ...o.spell, alter: names, ...(fast ? { quick: true          } : {}) } };
        if (fast) quick.push(it); else out.push(it);
      }
    }
  }
  // With the action still there, a quickened spell leaves it for a cantrip; without that it gains nothing.
  const next = mine && e.turn.actionUsed ? 0 : Math.max(0, ...out.filter(o => o.spell && !o.spell.alter && level(o.spell.name) === 0).map(o => o.score));
  if (mine && e.turn.actionUsed || next > 0) out.push(...quick.map(o => ({ ...o, score: o.score + 0.8 * next })));
}
