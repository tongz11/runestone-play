// What an attack gains from who stands where, and from what came before it this turn
// (D139): a friend beside the target, blows already landed on them, a friend's hands
// holding them. All of it is a word in a `Trait`. Also what a Dash or a Disengage brings
// besides, and acting through being Incapacitated.
import * as C from '../conditions.js?v=mye1qhee';
import { armLength } from '../effects.js?v=mye1qhee';
import { CELL_FEET, creatureDistance, speedOf } from '../grid.js?v=mye1qhee';
import { holds } from '../traits.js?v=mye1qhee';
                                                            
                                                 
import { give } from './effects.js?v=mye1qhee';
import { takes } from './reacts.js?v=mye1qhee';
import { living, say } from './shared.js?v=mye1qhee';

const has = (c           , what                               )          => Boolean(c.traits?.some(t => t[what] && holds(c, t)));
const landed = (c           , t           )         => `landed/${c.id}>${t.id}`;

/** Remembers a melee hit, for somebody whose next ones are worth more. */
export function wasLanded(e           , c           , t           )       {
  if (has(c, 'combos')) e.turn.fired = [...(e.turn.fired ?? []), landed(c, t)];
}

/** What goes on the damage of this attack besides what it always deals. */
export function moreHarm(e           , c           , t           , p               )         {
  if (!c.traits || p.magic || !p.damage.length) return 0;
  let n = 0;
  const melee = p.attackType !== 'ranged' && Boolean(c.position && t.position) && creatureDistance(c, t, e.map) <= armLength(c, p);
  if (melee && has(c, 'bands')) {
    const beside = living(e).filter(x => x.side === c.side && x.id !== c.id && x.id !== t.id && x.position && C.canAct(x) && creatureDistance(x, t, e.map) <= CELL_FEET);
    if (beside.length) n += beside.some(x => has(x, 'bands')) ? c.proficiencyBonus : Math.floor(c.proficiencyBonus / 2);
  }
  if (p.unarmed && has(c, 'combos')) n += (e.turn.fired ?? []).filter(k => k === landed(c, t)).length;
  return n;
}

/** The friend whose grip on the target is this attacker's Advantage, by name. */
export function heldFor(e           , c           , t           )                {
  const by = C.find(t, 'grappled')?.source;
  const who = by && by !== c.id ? living(e).find(x => x.id === by && x.side === c.side) : undefined;
  return who && has(who, 'offers') ? who.name : null;
}

/** As somebody's turn starts, those they hold are hurt by it: the one nearest to falling. */
export function squeeze(e           , c           , harm                                                   )       {
  const it = c.traits?.find(t => t.squeezes && holds(c, t));
  const t = it && living(e).filter(x => x.side !== c.side && C.find(x, 'grappled')?.source === c.id).sort((a, b) => a.hp - b.hp)[0];
  if (t) harm(t, it .squeezes , it .name);
}

/** What a Dash or a Disengage brings besides. Returns the feet on top of a Dash. */
export function strideOn(e           , c           , on                      )         {
  let feet = 0;
  for (const t of c.traits ?? []) if (t.strides?.on === on && holds(c, t)) {
    feet += t.strides.feet ?? 0;
    if (t.strides.clears) give(e, c, { spell: t.name, source: c.id, appliesTo: [], gives: { surefoot: true }, turns: 1 });
  }
  return feet;
}

/** Why they cannot Disengage: marked by somebody it does not get away from. */
export const hemmed = (e           , c           )                => {
  const by = (c.boons ?? []).map(b => ({ b, who: living(e).find(x => x.id === b.source) })).find(({ b, who }) => who && who.side !== c.side && who.traits?.some(t => t.hems === b.spell && holds(who, t)));
  return by ? `${by.b.spell}: ${by.who .name} does not let go` : null;
};

/** Feet it takes them to get up. */
export const riseCost = (e           , c           )         => {
  const half = Math.floor(speedOf(c, e.zones, e.map) / 2);
  return c.traits?.some(t => t.rises && holds(c, t)) ? Math.min(half, CELL_FEET) : half;
};

/** Before their turn is made up: whether they act though Incapacitated, for a level of Exhaustion. */
export function pushOn(e           , c           )       {
  const t = c.hp > 0 && c.traits?.find(x => x.wills);
  if (!t || !C.incapacitated(c) || C.has(c, 'unconscious') || C.exhaustionLevel(c) >= 5) return;
  const level = C.exhaustionLevel(c) + 1;
  if (!takes(e, c, t.name, level < 3, `${c.name} is Incapacitated`, `${t.name}: act all the same, for Exhaustion (level ${level})`, 'Act', c)) return;
  C.apply(c, { name: 'exhaustion', until: 'permanent', level: 1 });
  c.willed = true;
  say(e, c, 'note', `${c.name} acts all the same (${t.name}): Exhaustion ${level}.`, { detail: { target: c.id } });
}
