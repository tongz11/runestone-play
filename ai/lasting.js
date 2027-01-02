// The computer player and spells that go on for turns (D129, 2d): where to put a Moonbeam or
// a pack down, when to move one, and what the turns to come are worth when a spell with a
// later use is cast. What a single use does is scored with every other spell in policy.ts.
import { holdsOff, ruleOf } from '../engine/effects.js?v=mydz9lb8';
import { markTargets } from '../engine/alters.js?v=mydz9lb8';
import { attacksPerAction } from '../engine/encounter.js?v=mydz9lb8';
import { orderOn } from '../engine/encounter/orders.js?v=mydz9lb8';
                                                     
import { creatureDistance, sightCell } from '../engine/grid.js?v=mydz9lb8';
import { areaCells, creaturesIn, previewSaveEffect, saveFailChance } from '../engine/saves.js?v=mydz9lb8';
import { areaOf, castName, saveEffectFor, targetCountFor } from '../engine/spells.js?v=mydz9lb8';
                                                     
import { living } from '../engine/encounter/shared.js?v=mydz9lb8';
                                                     
import { areaRangeProblem, creatureTargetProblem } from '../engine/encounter/spellcasting.js?v=mydz9lb8';
import { calledBy, callProblem, creatureOf, howMany } from '../engine/encounter/called.js?v=mydz9lb8';
import { previewAttack } from '../engine/attack.js?v=mydz9lb8';
import { newlyIn, stopsFor, thingOf } from '../engine/encounter/lasting.js?v=mydz9lb8';
                                                        
                                                                          

                                                                                                                                                                                               

/** A friend caught counts for more than an enemy. */
const FRIEND = 1.5;
/**
 * Calling a creature (called.ts): two rounds of its blows, half of which land, and what it takes that would have
 * hit somebody else. Not for a fight that is nearly over, nor in place of a spell that is going on.
 */
export function callPlan(e           , actor           , data           , castAt        , foes             )                     {
  if ((data.concentration && actor.concentration) || e.combatants.some(x => x.called?.by === actor.id && x.called.spell === data.name && x.hp > 0)) return null;
  const target = foes.filter(t => t.position).sort((a, b) => creatureDistance(actor, a, e.map) - creatureDistance(actor, b, e.map))[0], words = Object.keys(ruleOf(data.name)?.words ?? {});
  let best                     = null;
  for (const word of words.length ? words : [undefined]) {
    const x = calledBy(data.name, word), at = target?.position && [target.position, actor.position ].find(p => !callProblem(e, actor, data.name, data.range, p, word).why);
    if (!x || !at) continue;
    const level = data.art ? actor.level ?? 1 : castAt, one = creatureOf(actor, data.name, x, level), count = howMany(actor, data.name, x, level);
    const blow = Math.max(0, ...one.actions.flatMap(a => a.attacks ?? []).map(p => previewAttack(one, target, p, {}).expectedDamage)), round = blow * attacksPerAction(one) * count;
    const score = longEnough(foes, round) ? round * 2 + one.hp * count * 0.15 : 0;
    if (score > (best?.score ?? 1)) best = { target, score, expected: 0, label: data.name, spell: { name: data.name, at, ...(word ? { word } : {}) } };
  }
  return best;
}

/** How likely whoever is in an area is still there when it counts. */
const STAYS = 0.5;

/** Whether what is left of the other side will take more than a blow or two. */
const longEnough = (foes             , blow        )          => foes.reduce((n, t) => n + t.hp, 0) > blow * 2.5;

/** What the later uses add to casting a spell now: a Bonus Action each turn is nearly free, an action is not. */
export function laterWorth(data           , value        , foes             )         {
  const again = data.of ? undefined : ruleOf(data.name)?.again;
  return again && value > 0 && longEnough(foes, value) ? value * (again.cost === 'action' ? 0.4 : 1) : 0;
}

/** What a round of its fighting comes to, at its best and with some misses. */
const threat = (t           )         => {
  const mean = (p               )         => [...p.damage, ...p.extra].reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0);
  const blow = Math.max(0, ...t.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : [])).map(mean));
  const cast = (t.spells?.length ? 2.5 * (t.level ?? 3) : 0);
  return 0.6 * Math.max(blow * attacksPerAction(t), cast);
};

/**
 * What making it do something else is worth: `worth` in the entry says for how many rounds,
 * and it can be no more than killing it. A boss refuses the first few.
 */
export function orderWorth(data           , t           , effect            )         {
  const fx = ruleOf(data.name) ;
  if (!fx.worth || orderOn(t) || t.boons?.some(b => b.spell === data.name) || (fx.condition && (t.defenses.conditionImmunities.includes(fx.condition) || holdsOff(t, fx.condition)))) return 0;
  const fail = saveFailChance(t, effect.ability, effect.dc, 0, fx.condition ? [fx.condition] : [], effect.eased, effect.hindered === t.id);
  return fail * Math.min(t.hp, threat(t) * fx.worth) * (t.legendaryResistances ? 0.3 : 1);
}
export const ordersAbout = (data           )          => Boolean(ruleOf(data.name)?.gives?.order || ruleOf(data.name)?.gives?.oneOf || (ruleOf(data.name)?.words && !ruleOf(data.name) .calls));

/** Commands, suggestions and dominations: on whoever does the most harm of those it can reach, and with which word. */
export function orderPlan(e           , actor           , data           , castAt        , foes             )                     {
  if (data.concentration && actor.concentration) return null;
  const worth = (t           )         => {
    const effect = saveEffectFor(markTargets(actor, data, [t]), actor, castAt);
    return effect ? orderWorth(data, t, effect) : 0;
  };
  const chosen = foes.map(t => ({ t, n: creatureTargetProblem(e, actor, data, t) ? 0 : worth(t) })).filter(x => x.n > 0)
    .sort((a, b) => b.n - a.n).slice(0, targetCountFor(data, castAt, actor));
  if (!chosen.length) return null;
  const [{ t }] = chosen, words = ruleOf(data.name) .words;
  // On the ground is best with a friend beside it to make use of that; running, where it would have to run past one.
  const by = living(e).some(x => x.side === actor.side && x !== actor && x.position && creatureDistance(x, t, e.map) <= 10);
  const order = by && !t.defenses.conditionImmunities.includes('prone') ? 'grovel' : by ? 'flee' : 'halt';
  const word = words && (Object.keys(words).find(k => words[k].gives.order === order) ?? Object.keys(words)[0]);
  return {
    target: t, score: chosen.reduce((s, x) => s + x.n, 0) - (data.level > 0 ? 2 : 0), expected: 0,
    label: `${data.name}${word ? `: ${word}` : ''} → ${chosen.length > 1 ? `${chosen.length} creatures` : t.name}`,
    spell: { name: data.name, targetIds: chosen.map(x => x.t.id), ...(word ? { word } : {}) },
  };
}

/** What a failed save against this is worth besides harm: held, asleep, blinded. */
export const holdWorth = (data           , t           , effect            )         => {
  const fx = ruleOf(data.name);
  if (ordersAbout(data)) return effect.spared?.includes(t.id) ? 0 : orderWorth(data, t, effect);
  if (!fx?.follows || !fx.worth || t.conditions.some(x => x.spell === castName(data))) return 0;
  return fx.worth * saveFailChance(t, effect.ability, effect.dc, 0, [], false, effect.hindered === t.id);
};

/** Whether this is for `lastingPlan` to weigh: something put on the ground to stay, or moved about on it. */
export const isLasting = (data           )          => {
  const zone = ruleOf(data.name)?.zone;
  return Boolean(zone?.thing || zone?.adds || (data.moves && areaOf(data)));
};

export function lastingPlan(e           , actor           , data           , castAt        , foes             )                     {
  const zone = ruleOf(castName(data))?.zone            , area = areaOf(data);
  if (!zone || !area || (data.concentration && actor.concentration)) return null;
  const near = (t           , feet        )          => creaturesIn(e.map, areaCells(e.map, { shape: 'emanation', size: feet }, sightCell(actor)), [t]).length > 0;
  if (zone.adds) {
    // Every attack that hits is better for it: worth it with somebody close and attacks to make.
    const by = foes.filter(t => near(t, 15)), dice = (zone.adds.count + castAt - data.level) * (zone.adds.die + 1) / 2;
    return by.length && longEnough(foes, dice) ? { target: by[0], score: dice, expected: 0, label: data.name, spell: { name: data.name } } : null;
  }

  const effect = saveEffectFor(data, actor, castAt), placed = data.of ? thingOf(e, actor, data.of) : undefined;
  const now = placed?.effect ?? effect;
  if (!now) return null;
  const harm = (t           )         => (t.side === actor.side ? -FRIEND : 1) * Math.min(previewSaveEffect(now, t), Math.max(t.hp, 1));
  const counts = (t           )          => (zone.everybody ? true : t.side !== actor.side);
  /** One turn of having it here: whoever is in it when it bites. */
  const turn = (at       )         => {
    const inside = creaturesIn(e.map, areaCells(e.map, area, at, at), living(e)).filter(counts).map(harm);
    return zone.bites || zone.holdsOne ? Math.max(0, ...inside) : inside.reduce((a, b) => a + b, 0);
  };
  const appears = zone.on?.includes('appear');
  const landing = (at       )         => (placed
    ? (data.rams || zone.on?.includes('sweep') ? newlyIn(e, actor, data, at).filter(t => counts(t)).reduce((n, t) => n + harm(t), 0) : 0)
    : appears ? turn(at) : 0);
  const stay = placed ? STAYS * turn(placed.at) : 0;

  let best                     = null;
  for (const foe of foes) {
    const m = sightCell(foe), spots          = [];
    if (placed) spots.push(...stopsFor(e, actor, data, foe));
    else for (let y = m.y - 2; y <= m.y + 2; y++) for (let x = m.x - 2; x <= m.x + 2; x++) {
      if (x >= 0 && y >= 0 && x < e.map.width && y < e.map.height && !areaRangeProblem(e, actor, data, { x, y })) spots.push({ x, y });
    }
    for (const at of spots) {
      const hit = landing(at), each = STAYS * turn(at);
      // Put down for the first time, it has a turn or two before it to earn its slot.
      const score = placed ? hit + each - stay : hit + each * (longEnough(foes, 2 * each) ? 2 : 1) - 2;
      if (score > (best?.score ?? 1)) best = { target: foe, score, expected: Math.max(0, hit), label: `${data.name} → ${foe.name}`, spell: { name: data.name, at } };
    }
  }
  return best;
}
