// Marks (D129): Hunter's Mark and Hex. A mark is an ordinary boon on an enemy which knows who
// put it there. Its dice go on that one's attack rolls only, and are handed to
// `attackOptions` with a Sneak Attack's, so the odds shown, the computer's sums and the
// roll are one answer. When its bearer falls it can be moved for a Bonus Action.
                                          
import { defensesOf, ruleOf } from '../effects.js?v=mye1qhee';
import { bodySees, creatureDistance } from '../grid.js?v=mye1qhee';
                                       
import { holds } from '../traits.js?v=mye1qhee';
                                              
                                                   
                                                 
import { give } from './effects.js?v=mye1qhee';
import { living, say } from './shared.js?v=mye1qhee';
import { hurt } from './sure.js?v=mye1qhee';
import { smokeBetween } from './targeting.js?v=mye1qhee';

/** What the attacker's own marks on this target add to a hit. */
export const markDice = (c           , t           )          => (t.boons ?? []).flatMap(b =>
  (b.gives?.marked && b.source === c.id ? [{ name: b.spell, key: `mark/${b.spell}`, count: b.gives.marked.count, die: b.gives.marked.die, bonus: 0, type: b.gives.marked.type  }] : []));

/** Somebody fell: whoever still concentrates on a mark they bear can put it on the next one. */
export function loosen(e           , fallen           )       {
  for (const b of fallen.boons ?? []) {
    const when = ruleOf(b.spell)?.moves, c = when && e.combatants.find(x => x.id === b.source);
    if (c && c.concentration?.spell === b.spell) c.concentration.loose = when;
  }
}

/** A mark that had to wait for its caster's next turn can be moved from now on. */
export function ripen(c           )       {
  if (c.concentration?.loose) c.concentration.loose = 'now';
}

/** Takes the mark off the fallen and puts it on somebody new, as it was cast. */
export function moveMark(e           , c           , s           , t           )       {
  const mine = (b      )          => b.spell === s.name && b.source === c.id;
  const old = e.combatants.flatMap(x => x.boons ?? []).find(mine);
  for (const x of e.combatants) if (x.boons?.some(mine)) x.boons = x.boons.filter(b => !mine(b));
  c.concentration = { spell: s.name, school: s.school, targets: [t.id] };
  say(e, c, 'attack', `${c.name} moves their ${s.name} to ${t.name}.`, { detail: { target: t.id } });
  give(e, t, { spell: s.name, source: c.id, appliesTo: [], gives: structuredClone(old?.gives ?? ruleOf(s.name) .gives ) });
  readPrey(e, c, t, s.name);
}

/** Hunter's Lore: what a marked creature shrugs off, and what hurts it more. */
export function readPrey(e           , c           , t           , mark        )       {
  const lore = c.traits?.find(x => x.reads === mark && holds(c, x));
  if (!lore) return;
  const d = defensesOf(t), immune = [...d.immunities, ...d.conditionImmunities];
  const told = [
    immune.length && `immune to ${immune.join(', ')}`, d.resistances.length && `resists ${[...new Set(d.resistances)].join(', ')}`,
    d.vulnerabilities.length && `takes double from ${d.vulnerabilities.join(', ')}`,
  ].filter(Boolean).join('; ');
  say(e, c, 'note', `  ${lore.name}: ${t.name} ${told || 'has no immunity, resistance or vulnerability'}.`, { detail: { target: t.id } });
}

/** Superior Hunter's Prey: harm to a marked creature carries the mark's dice to another enemy near it, once a turn. */
export function spreadHarm(e           , t           , c                       , taken        )       {
  if (!c?.traits || taken <= 0 || c.side === t.side || !t.position) return;
  for (const x of c.traits) {
    const key = `${x.name}/${c.id}`, mark = x.spreads && t.boons?.find(b => b.spell === x.spreads .mark && b.source === c.id)?.gives?.marked;
    if (!mark || e.turn.fired?.includes(key) || !holds(c, x)) continue;
    // The one nearest to falling: the choice is made for them.
    const next = living(e).filter(o => o !== t && o.side !== c.side && o.position && creatureDistance(t, o, e.map) <= x.spreads .feet
      && bodySees(e.map, c        , o        , e.objects) && !smokeBetween(e, c, o)).sort((a, b) => a.hp - b.hp)[0];
    if (!next) continue;
    e.turn.fired = [...(e.turn.fired ?? []), key];
    hurt(e, c, next, x.name, [{ count: mark.count, die: mark.die, bonus: 0, type: mark.type  }]);
  }
}
