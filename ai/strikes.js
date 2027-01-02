// How the computer player uses strikes made with a Bonus Action, and what goes with them
// (Flurry of Blows, Stunning Strike, Step of the Wind, Patient Defense; D129). As in
// stances.ts nothing is named: it reads what the creature has, and weighs it with the
// engine's own previews (D12).
import { attackOptions, attacksPerAction, inRange, living, occupancy } from '../engine/encounter.js?v=mydz9lb8';
                                                                
import { previewAttack } from '../engine/attack.js?v=mydz9lb8';
import * as C from '../engine/conditions.js?v=mydz9lb8';
import { canStopAt, creatureDistance, xy } from '../engine/grid.js?v=mydz9lb8';
import { defensesOf, effectOf, givesAny, typeOf } from '../engine/effects.js?v=mydz9lb8';
import { armsFor } from '../engine/encounter/lasting.js?v=mydz9lb8';
import { creatureTargetProblem } from '../engine/encounter/spellcasting.js?v=mydz9lb8';
                                                 
import { charmOf, charmReady } from '../engine/magic.js?v=mydz9lb8';
import { landingChance, poolOf, strikesLeft, strikesNow } from '../engine/encounter/strikes.js?v=mydz9lb8';
import { beyondHelp, profileFor } from '../engine/encounter/shared.js?v=mydz9lb8';
import { castable, slotsRemaining, spellData } from '../engine/spells.js?v=mydz9lb8';
                                                        
                                                           

                                                  
/** What policy.ts already knows how to work out about the ground. */
                                                                              

const foesOf = (e           , c           )              => living(e).filter(t => t.side !== c.side && t.position && C.canTarget(c, t));

/** Their Unarmed Strike as the attack it is on this one. */
function fistAt(c           , t           , by         )                {
  for (const a of c.actions) {
    const i = a.attacks?.findIndex(p => p.unarmed) ?? -1;
    if (i >= 0) return { type: 'attack', targetId: t.id, actionName: a.name, profileIndex: i, ...(by ? { by } : {}) };
  }
  return null;
}

function worthOf(e           , c           , t           , by        )         {
  const it = fistAt(c, t, by), p = it && profileFor(c, it);
  return p && inRange(e, c, t, p).can ? previewAttack(c, t, p, attackOptions(e, c, t, p)).expectedDamage : 0;
}

/** The nearest square they could walk to that `good` likes, not counting the one they are on. */
function squareWhere(e           , c           , ground        , good                        )               {
  const cm = ground.walk(), occ = occupancy(e);
  let best = -1;
  for (let i = 0; i < cm.cost.length; i++) {
    if (!Number.isFinite(cm.cost[i]) || !(cm.cost[i] > 0) || (best >= 0 && cm.cost[i] >= cm.cost[best])) continue;
    const at = xy(e.map, i);
    if (canStopAt(e.map, at, c.footprint, occ, c.id) && good(at)) best = i;
  }
  return best < 0 ? null : xy(e.map, best);
}

/** Something their body can do that is these things at once, if it can be paid for. */
const artThat = (c           , act                  )                     =>
  Object.keys(c.charms ?? {}).find(n => charmReady(c, n) && c.charms [n].feature && c.spells?.includes(n) && spellData(n).acts?.includes(act));

/**
 * What to do instead of `next`, for somebody who strikes with a Bonus Action: a Dash to get
 * to grips first, then the strikes once the Attack action is done, or a way out for
 * somebody badly hurt.
 */
export function bodily(e           , c           , next        , ground        )                                               {
  if (!c.strikes?.length || !c.position) return null;
  const foes = foesOf(e, c), fist = foes[0] && fistAt(c, foes[0]), p = fist && profileFor(c, fist);
  if (!p) return null;
  const low = c.hp * 3 < c.maxHp, begun = c.strikes.some(x => strikesLeft(e, c, x.name));
  const from = (at       ) => { const as = { ...c, position: at }; return foes.some(t => inRange(e, as, t, p).can); };
  const near = from(c.position);
  const shot = next.type === 'attack' && !near;

  // Out of reach even at a walk: the Bonus Action closes the distance and the action is kept.
  if (!e.turn.actionUsed && !e.turn.bonusUsed && !low && !near && c.features?.nimble && (shot || ['move', 'end', 'dodge', 'watch'].includes(next.type))
    && !squareWhere(e, c, ground, from)) return { intent: { type: 'dash', bonus: true }, rationale: 'a Dash to get to grips' };

  const danger = low && ground.threat(c.position) > 0;
  const done = next.type === 'end' || (next.type === 'move' && e.turn.actionUsed && e.turn.attacksRemaining <= 0);
  if (!done && !(danger && next.type === 'move')) return null;

  const kinds = strikesNow(e, c), best = (by        ) => foes.map(t => ({ t, n: worthOf(e, c, t, by) })).filter(x => x.n > 0)
    .sort((a, b) => Number(b.t.hp <= b.n) - Number(a.t.hp <= a.n) || Number(C.has(b.t, 'stunned')) - Number(C.has(a.t, 'stunned')) || b.n - a.n || a.t.hp - b.t.hp)[0];
  if (danger && !begun && !e.turn.bonusUsed && (!done || !foes.some(t => kinds[0] && t.hp <= worthOf(e, c, t, kinds[0].name)))) {
    const guard = artThat(c, 'dodge');
    if (guard) return { intent: { type: 'cast', spell: guard, targetId: c.id }, rationale: `badly hurt: ${guard}` };
    if (c.features?.nimble) return { intent: { type: 'disengage', bonus: true }, rationale: 'badly hurt, and getting out' };
  }
  if (!done) return null;
  if (kinds.length) {
    // More strikes for a point, while there is more to hit than one of them would finish.
    const ahead = foes.reduce((n, t) => n + (worthOf(e, c, t, kinds[0].name) ? t.hp : 0), 0);
    const kind = begun ? kinds[0] : [...kinds].sort((a, b) => b.count - a.count).find(x => {
      const one = best(x.name);
      return one && (!x.pool || ahead > one.n * 1.5);
    }) ?? kinds.find(x => !x.pool);
    const at = kind && best(kind.name);
    if (at) return { intent: fistAt(c, at.t, kind .name) , rationale: `${kind .name} on ${at.t.name}` };
    if (kind && !near && !low && e.turn.movementRemaining > 0) {
      const to = squareWhere(e, c, ground, from);
      if (to) return { intent: { type: 'move', to }, rationale: `a step closer for ${kind.name}` };
    }
  }
  if (danger) {
    const dash = e.turn.fleet && artThat(c, 'dash');
    if (dash) return { intent: { type: 'cast', spell: dash, targetId: c.id }, rationale: `badly hurt: ${dash}` };
    const away = e.turn.disengaged && e.turn.movementRemaining > 0 && squareWhere(e, c, ground, at => ground.threat(at) === 0);
    if (away) return { intent: { type: 'move', to: away }, rationale: 'badly hurt, and getting out of reach' };
  }
  return null;
}

/** What one more round of this creature costs the other side, in damage. */
function dangerOf(e           , c           , t           )         {
  if (!C.canAct(t)) return 0;
  const best = t.actions.flatMap(a => a.attacks ?? []).reduce((m, p) => Math.max(m, previewAttack(t, c, p, { cover: 'none' }).expectedDamage), 0);
  return best * attacksPerAction(t);
}

const HELPLESS = ['incapacitated', 'paralyzed', 'stunned', 'unconscious'];
/**
 * What a choice does to somebody it lands on, in points of damage and before the chance of
 * a hit. `drops` is what pushing them is worth, which stances.ts works out.
 */
export function landingWorth(e           , c           , t           , x              , by                    , drops                          )         {
  const it = x.lands , chance = landingChance(c, t, x);
  if (it.condition && C.has(t, it.condition)) return 0;
  const more = Math.max(0, e.turn.attacksRemaining - (by ? 0 : 1)) + (by ? Math.max(0, (strikesLeft(e, c, by) || c.strikes .find(s => s.name === by) .count) - 1) : 0);
  let worth = 0;
  if (it.condition === 'prone') worth = 1 + more * 1.5;
  else if (it.condition && !HELPLESS.includes(it.condition)) worth = 1;            // a pack of somebody's own may ask for any of them
  else if (it.condition) worth = chance > 0 ? dangerOf(e, c, t) + 2 + more : 0;   // whoever it is can do nothing for a turn
  if (it.push) worth = drops(it.push);
  if (it.gives) worth = 0.5;
  worth *= chance;
  if (it.onSave) worth += (1 - chance) * 1.5;
  if (it.save && t.legendaryResistances) worth *= 0.5;
  if (!x.pool) return worth;
  // Points are for whoever will still be standing, and the last one for somebody dangerous.
  const left = poolOf(c, x.pool)?.left ?? 0;
  return t.hp > 2 * (c.level ?? 1) + 4 && worth >= (left > 2 ? 3 : 6) ? worth : 0;
}

                                                         

/**
 * A spell that rides on the blow that has just landed (Divine Smite): the free cast, or the
 * slot whose dice are worth most above what a slot costs. A critical is where a great slot goes.
 */
export function rideTheBlow(e           , c           )       {
  const hit = e.turn.struck, t = hit ? foesOf(e, c).find(x => x.id === hit.id) : undefined;
  if (!t) return null;
  const d = defensesOf(t), slots = slotsRemaining(c);
  let best                                                      = null;
  for (const s of castable(c, e.turn)) {
    const fx = effectOf(s.name), dice = fx?.strike;
    if (!dice || dice === true || s.reason || (s.cost === 'bonus' && e.turn.bonusUsed) || (fx .bonded && !hit .bonded) || (s.concentration && c.concentration) || t.boons?.some(b => b.spell === s.name)) continue;
    const type = dice.type , times = d.immunities.includes(type) ? 0 : (d.resistances.includes(type) ? 0.5 : 1) * (d.vulnerabilities.includes(type) ? 2 : 1);
    const more = fx .strikeMore?.against.includes(typeOf(t)) ? fx .strikeMore.count : 0, free = charmReady(c, s.name);
    const levels = c.spellSlots?.length ? slots.flatMap((n, i) => (n > 0 && i + 1 >= s.level && !(free && i + 1 === s.level) ? [i + 1] : [])) : [];
    if (free || !c.spellSlots?.length) levels.push(s.level);
    for (const castAt of levels) {
      const own = charmOf(c, s.name), each = spellData(s.name).brought ? dice.count * (own?.times ?? 1) * ((own?.die ?? dice.die) + 1) / 2 : (dice.count + castAt - s.level) * (dice.die + 1) / 2, now = (each + more * (dice.die + 1) / 2) * (hit .crit ? 2 : 1) * times;
      // What goes on burning, or leaves it open to the rest of the party, is worth something only on somebody left standing.
      const after = t.hp > now ? (fx .gives?.eachTurn ? each * times : fx .gives?.attacked ? 4 : 0) : 0;
      const n = Math.min(t.hp, now) + after - (free && castAt === s.level ? 0 : 1 + (c.features?.respite ? 2.5 : 4.5) * castAt);
      if (n > (best?.n ?? 1)) best = { n, spell: s.name, castAt };
    }
  }
  return best && { intent: { type: 'cast', spell: best.spell, targetId: t.id, castAt: best.castAt }, rationale: `${best.spell} on the blow that landed` };
}

/**
 * A healing touch out of a pool, for somebody within reach who needs it: enough to stand and
 * take a blow for whoever is down, and for the badly hurt as much as they lack.
 */
export function tendTo(e           , c           )       {
  const name = !e.turn.bonusUsed && Object.keys(c.charms ?? {}).find(n => effectOf(n)?.tends && charmReady(c, n));
  if (!name) return null;
  const s = spellData(name), left = c.charms [name].left ?? 0, fx = effectOf(name) ;
  const near = e.combatants.filter(t => t.side === c.side && t.position && !beyondHelp(t) && !givesAny(t, 'noHealing') && !creatureTargetProblem(e, c, s, t));
  const t = near.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
  if (t && t.hp < t.maxHp * 0.4) {
    const amount = t.hp > 0 ? Math.min(left, t.maxHp - t.hp) : Math.min(left, Math.max(5, Math.ceil(t.maxHp / 3)));
    return { intent: { type: 'cast', spell: name, targetId: t.id, amount }, rationale: `${name}: ${amount} for ${t.name}` };
  }
  const ill = left >= fx.tends .lifts ? near.find(x => x.hp > 0 && fx.lifts?.some(n => C.has(x, n))) : undefined;
  return ill ? { intent: { type: 'cast', spell: name, targetId: ill.id, amount: 0, lifts: true }, rationale: `${name}: ${ill.name} is ill` } : null;
}

/** A weapon made better for nothing but a use of a pool, once there is somebody to swing it at. */
export function blessTheBlade(e           , c           )       {
  if (e.turn.actionUsed || e.turn.id !== c.id) return null;
  const name = Object.keys(c.charms ?? {}).find(n => effectOf(n)?.weapon?.aims && charmReady(c, n) && spellData(n).castingTime === 'free' && !c.boons?.some(b => b.gives?.arms));
  if (!name || !armsFor(c, c, spellData(name), 1, effectOf(name) )) return null;
  const foes = foesOf(e, c), near = foes.some(t => creatureDistance(c, t, e.map) <= 5 + e.turn.movementRemaining);
  return near && foes.reduce((n, t) => n + t.hp, 0) >= 4 * (c.level ?? 1) ? { intent: { type: 'cast', spell: name, targetId: c.id }, rationale: `${name}: there is a fight to be had` } : null;
}
