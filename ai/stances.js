// How the computer player uses what goes on while it is fed (Rage) and what is chosen with
// an attack (Reckless Attack, Brutal Strike), D129. It names none of them: it finds them on
// the creature, and weighs them with the engine's own previews (D12). Marks are below.
import { attackOptions, attacksPerAction, living, reachOf } from '../engine/encounter.js?v=mye0g5ha';
                                                                
import { previewAttack } from '../engine/attack.js?v=mye0g5ha';
import { armLength, flySpeed, keepsUp, ruleOf, stateProblem } from '../engine/effects.js?v=mye0g5ha';
import { creatureDistance, speedOf } from '../engine/grid.js?v=mye0g5ha';
import { charmReady } from '../engine/magic.js?v=mye0g5ha';
import { choiceProblem } from '../engine/encounter/stances.js?v=mye0g5ha';
import { profileFor } from '../engine/encounter/shared.js?v=mye0g5ha';
import { shove } from '../engine/encounter/shove.js?v=mye0g5ha';
import * as C from '../engine/conditions.js?v=mye0g5ha';
                                                        
                                                                   
import { creatureTargetProblem } from '../engine/encounter/spellcasting.js?v=mye0g5ha';
import { castable, damageOf, isHealing, slotsRemaining, spellCost, spellData } from '../engine/spells.js?v=mye0g5ha';
import { takeOn } from '../engine/forms.js?v=mye0g5ha';
import { shapeProblem } from '../engine/encounter/shapes.js?v=mye0g5ha';
import { beyondHelp } from '../engine/encounter/shared.js?v=mye0g5ha';
import { landingWorth } from './strikes.js?v=mye0g5ha';

                                                  
const foesOf = (e           , c           )              => living(e).filter(t => t.side !== c.side && t.position);
const states = (c           )           => (c.spells ?? []).filter(name => ruleOf(name)?.state);

/**
 * A state worth beginning now: somebody is close enough to fight this turn, and there is
 * enough of them left to be worth one of a few uses. The last use waits for more.
 */
export function worthBeginning(e           , c           )                {
  if (e.turn.bonusUsed) return null;
  // What makes every spell better for a minute is for a fight with more than one turn in it.
  const calls = (c.spells ?? []).find(name => ruleOf(name)?.gives?.casting);
  if (calls && charmReady(c, calls) && !stateProblem(c, calls)) {
    const foes = foesOf(e, c), left = c.charms [calls].left ?? 9;
    if (foes.some(t => creatureDistance(c, t, e.map) <= 60) && foes.reduce((n, t) => n + t.hp, 0) >= (left > 1 ? 4 : 7) * (c.level ?? 1)) return calls;
  }
  for (const name of states(c)) {
    if (!charmReady(c, name) || keepsUp(c, name) || stateProblem(c, name)) continue;
    const foes = foesOf(e, c), pounce = c.traits?.some(t => t.pounces) ? speedOf(c, e.zones, e.map) / 2 : 0;
    if (!foes.some(t => creatureDistance(c, t, e.map) <= e.turn.movementRemaining + pounce + reachOf(c))) continue;
    const ahead = foes.reduce((n, t) => n + t.hp, 0), left = c.charms [name].left ?? 9;
    if (ahead >= (left > 1 ? 4 : 7) * (c.level ?? 1) || c.hp * 2 < c.maxHp) return name;
  }
  return null;
}

/** What a turn of attacks comes to against whoever it does most to. */
function blows(e           , c           , foes             )         {
  const all = c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []));
  return Math.max(0, ...all.flatMap(p => foes.map(t => previewAttack(c, t, p, attackOptions(e, c, t, p)).expectedDamage * attacksPerAction(c, p))));
}

/**
 * The shape of a beast, on or off (Wild Shape). Somebody who can cast takes one once their
 * best spells are gone, or while one they hold goes on by itself, and somebody hurt takes one
 * for the hit points. It has to get to somebody and bite about as hard as they would hit
 * themselves. They leave it where there is nobody for a beast to get to, or a friend is down
 * whom a spell could raise.
 */
export function worthShaping(e           , c           )                                         {
  if (e.turn.bonusUsed || e.turn.actionUsed || e.turn.attacksRemaining > 0 || !c.position) return null;
  const art = (c.spells ?? []).map(spellData).find(s => s.shapes === (c.shape ? 'own' : 'beast')), foes = foesOf(e, c);
  if (!art || !charmReady(c, art.name) || !foes.length) return null;
  const cast = (word         )         => ({ type: 'cast', spell: art.name, targetId: c.id, ...(word ? { word } : {}) });
  const slots = slotsRemaining(c), top = slots.findLastIndex(n => n > 0) + 1;
  const gets = (as           )          => foes.some(t => creatureDistance(as, t, e.map) <= speedOf(as, e.zones, e.map) * 1.5 + reachOf(as) && (!t.band || Boolean(flySpeed(as))));
  if (c.shape) {
    if (!top) return null;
    const down = e.combatants.find(t => t.side === c.side && t.hp <= 0 && !beyondHelp(t) && t.position && creatureDistance(c, t, e.map) <= 5);
    if (down && c.spells .some(n => { const s = spellData(n); return !s.art && s.level > 0 && isHealing(s) && spellCost(s) === 'action'; })) return { intent: cast(), why: `${down.name} is down, and a beast heals nobody` };
    return gets(c) ? null : { intent: cast(), why: 'nobody for a beast to get to' };
  }
  const hurt = c.hp * 2 < c.maxHp && !c.temporaryHp;
  // Their best spells come first, while nothing is held that goes on without them.
  if (!hurt && !c.concentration && top * 3 > (c.level ?? 1)) return null;
  const magic = Math.max(0, ...(c.cantrips ?? []).map(n => damageOf(spellData(n), 0, c).reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0) * 0.65));
  const own = Math.max(magic, blows(e, c, foes)), soak = (c.level ?? 1) / 3;
  const best = (c.forms ?? []).filter(f => !shapeProblem(e, c, f)).map(f => {
    const as = structuredClone(c);
    takeOn(as, f);
    return { f, does: gets(as) ? blows(e, as, foes) : 0 };
  }).reduce((m, x) => (x.does > m.does ? x : m), { f: '', does: 0 });
  return best.does && best.does + (hurt ? 2 : 1) * soak >= own ? { intent: cast(best.f), why: `${art.name}: a ${best.f}${hurt ? ' takes the next blows' : ''}` } : null;
}

/** A state that would lapse as this turn ends, with nothing better to do with the Bonus Action. */
export const worthKeeping = (e           , c           )                =>
  (e.turn.bonusUsed || !foesOf(e, c).length ? null : states(c).find(name => keepsUp(c, name) && !stateProblem(c, name)) ?? null);

/** What the other side's next turns would do to somebody, by the best attack of each who can get to them. */
function incoming(e           , c           , extra                     )         {
  const as = extra ? { ...c, boons: [...(c.boons ?? []), { spell: extra.name, source: c.id, appliesTo: [], gives: extra.gives }] } : c;
  return foesOf(e, c).filter(C.canAct).reduce((n, t) => {
    const near = creatureDistance(t, c, e.map), walks = speedOf(t, e.zones, e.map);
    const best = t.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))
      .filter(p => near <= (p.attackType === 'melee' ? armLength(t, p) + walks : p.range ?? 5))
      .reduce((m, p) => Math.max(m, previewAttack(t, as, p, attackOptions(e, t, as, p)).expectedDamage), 0);
    return n + best * attacksPerAction(t);
  }, 0);
}

const named = (p               , chosen                )                => ({ ...p, chosen });
const worth = (e           , c           , t           , p               , chosen                )         =>
  previewAttack(c, t, named(p, chosen), attackOptions(e, c, t, named(p, chosen))).expectedDamage;

/** What a blow does besides harm, in points of damage: a drop to push them down, or a slower foe. */
function besides(e           , c           , t           , x              )         {
  if (x.push) {
    const { swept, fell } = shove(e, c.position , { ...t }, x.push);
    return swept ? (t.boss ? 10 : Math.min(t.hp, 30)) : fell ? 3 + fell * 0.35 : -3;   // sent away from the next blow
  }
  return x.slow && !t.boons?.some(b => b.spell === x.name) ? 1.5 : 0;
}

/** The same attack, with whatever is worth choosing with it. */
export function withChoices(e           , c           , intent        )         {
  if (!c.choices?.length || !c.position) return intent;
  const t = foesOf(e, c).find(x => x.id === intent.targetId), p = profileFor(c, intent);
  if (!t || !p) return intent;
  const swings = e.turn.attacksRemaining > 0 ? e.turn.attacksRemaining : attacksPerAction(c);
  const plain = worth(e, c, t, p, []), chosen                 = [];

  for (const x of c.choices.filter(y => y.gives && !choiceProblem(e, c, p, y))) {
    const bold = worth(e, c, t, p, [x]), later = worth(e, { ...c, traits: undefined }, t, p, [x]);
    const gain = bold - plain + (swings - 1) * Math.max(0, later - worth(e, { ...c, traits: undefined }, t, p, []));
    const before = incoming(e, c, null), after = incoming(e, c, x);
    // Harm taken is shared with friends' healing and a deep well of hit points; falling over is not.
    if (gain > (after - before) * (after >= c.hp ? 3 : 0.4)) chosen.push(x);
  }
  let best = worth(e, c, t, p, chosen), blow                      = null;
  for (const x of c.choices.filter(y => y.dice && !choiceProblem(e, c, p, y, chosen))) {
    const o = attackOptions(e, c, t, named(p, [...chosen, x]));
    if (o.blow !== x) continue;
    const with_ = previewAttack(c, t, named(p, [...chosen, x]), o), value = with_.expectedDamage + with_.hitChance * besides(e, c, t, x);
    if (value > best) { best = value; blow = x; }
  }
  // The best of what each feature lets a hit do besides.
  const lands = new Map                                        ();
  for (const x of c.choices.filter(y => y.lands && !choiceProblem(e, c, p, y))) {
    const n = landingWorth(e, c, t, x, p.by, feet => besides(e, c, t, { ...x, push: feet }));
    const d = x.lands .dice, all = n + (d ? d.count * (d.die + 1) / 2 + (d.plus ?? 0) : 0);
    if (all > (lands.get(x.of)?.n ?? 0)) lands.set(x.of, { x, n: all });
  }
  const tricks = [...(intent.tricks ?? []), ...chosen.map(x => x.name), ...(blow ? [blow.name] : []), ...[...lands.values()].map(y => y.x.name)];
  return tricks.length ? { ...intent, tricks } : intent;
}

// ------------------------------------------------- marks, and temporary hit points
// Found on the creature, like the rest, by what their rule in `effects.json` does.

                                              
const hpAhead = (e           , c           )         => living(e).filter(t => t.side !== c.side && t.position).reduce((n, t) => n + t.hp, 0);

/**
 * A mark on whoever they are about to attack. One that has come loose moves for nothing; a
 * new one wants enough of a fight ahead, and more of one when it costs a slot.
 */
export function worthMarking(e           , c           , target                       )              {
  if (!target || e.turn.bonusUsed) return null;
  for (const s of castable(c, e.turn)) {
    if (s.reason || !ruleOf(s.name)?.moves || (c.concentration && !s.moving)) continue;
    const free = (c.charms?.[s.name]?.left ?? 0) > 0 || c.features?.respite;
    if (!s.moving && hpAhead(e, c) < (free ? 4 : 7) * (c.level ?? 1)) continue;
    if (creatureTargetProblem(e, c, spellData(s.name), target)) continue;
    return { type: 'cast', spell: s.name, castAt: s.castAt, targetId: target.id };
  }
  return null;
}

/** Temporary hit points, while there is nobody to go for and none are left from before. */
export function worthBracing(e           , c           )              {
  if (c.temporaryHp > 0 || hpAhead(e, c) < 4 * (c.level ?? 1)) return null;
  const s = castable(c, e.turn).find(x => !x.reason && x.cost === 'action' && ruleOf(x.name)?.temp && ruleOf(x.name) .to === 'self');
  return s ? { type: 'cast', spell: s.name, castAt: s.castAt, targetId: c.id } : null;
}
