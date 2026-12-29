// Things that go off or come down, hit on purpose (D120): what it takes, and what a spell or an item aimed at one
// does. A weapon's half is objects.ts's; what happens once it goes is blasts.ts's.
import { averageOf, damageMultiplier, partsOf, previewAttack, resolveAttack } from '../attack.js?v=my827y9r';
import { rollDamage } from '../dice.js?v=my827y9r';
import { effectOf, ruleOf } from '../effects.js?v=my827y9r';
import { areaOf, boonFor, damageOf, dealsItsOwnDamage, isHealing, isScripted, saveEffectFor, spellProfile } from '../spells.js?v=my827y9r';
                                              
                                                                        
                                                      
import { objectAsCombatant, say } from './shared.js?v=my827y9r';
import { attackOptions, inRange, smokeBetween } from './targeting.js?v=my827y9r';
import { creatureTargetProblem } from './spellcasting.js?v=my827y9r';
import { breakObject, lights, strikeThing, willBreak } from './blasts.js?v=my827y9r';
                                                 

/** The thing by this id, if hitting it would do something. */
export const thingById = (e           , id         )                              =>
  (id ? e.objects.find(o => o.id === id && !o.broken && Boolean(o.blast || o.holds || o.wall)) : undefined);

/** The roll against a thing, bent by the same rules as one against a creature. Nobody sneaks up on a barrel. */
export function thingOptions(e           , c           , obj                 , p               ) {
  const { cover, advantage, disadvantage, modifiers, bonusDice, reasons } = attackOptions(e, c, objectAsCombatant(obj), p);
  return { cover, advantage, disadvantage, modifiers, bonusDice, reasons: (reasons ?? []).filter(r => !/^Sneak/.test(r)) };
}

/** How a spell gets at a thing: it rolls to hit, or simply lands. Null for one that can do nothing to it: a save is for the living. */
function wayAt(c           , s           , castAt        )                                                {
  // A thing called up strikes creatures, and so does a weapon swung with a spell.
  if (ruleOf(s.name)?.striker || ruleOf(s.name)?.metal) return null;
  if (isScripted(s) || areaOf(s) || isHealing(s) || boonFor(s, c) || effectOf(s.name) || ruleOf(s.name)?.burst || !dealsItsOwnDamage(s)) return null;
  const effect = saveEffectFor(s, c, castAt);
  if (effect && !effect.sure) return null;
  return { rolls: !effect && Boolean(s.attackRoll), dice: damageOf(s, castAt, c) };
}


/** Why a spell cannot be aimed at a thing, or null when it can. Asked before anything is spent, and by the board. */
export function thingSpellProblem(e           , c           , s           , castAt        , obj                 )                {
  // The one spell that destroys what has no hit points.
  if (obj.wall && obj.hp == null) return ruleOf(s.name)?.unmakes ? creatureTargetProblem(e, c, s, objectAsCombatant(obj)) : 'nothing breaks it';
  const way = wayAt(c, s, castAt);
  if (!way || !willBreak(obj, way.dice)) return `${s.name} does nothing to it`;
  const it = objectAsCombatant(obj);
  return creatureTargetProblem(e, c, s, it) ?? (way.rolls ? null : smokeBetween(e, c, it) && 'no line of sight');
}

/** The chance to hit a thing, and how likely one hit is to finish it, for the card. */
export function thingOdds(e           , c           , obj                 , p               , rolls = true) {
  const opts = thingOptions(e, c, obj, p), it = objectAsCombatant(obj), dice = partsOf(c, p, opts);
  const o = previewAttack(c, it, p, opts), hits = rolls ? o.hitChance : 1, average = dice.reduce((n, d) => n + averageOf(d), 0);
  return {
    hitChance: Math.round(hits * 100), reasons: rolls ? opts.reasons : [], cover: rolls && o.targetAc > it.ac ? o.targetAc - it.ac : 0,
    onHit: lights(dice) && !obj.wall ? it.hp : Number(average.toFixed(1)), goes: hits * (lights(dice) && !obj.wall ? 1 : Math.min(1, average / it.hp)),
  };
}
export const spellOddsAt = (e           , c           , s           , castAt        , obj                 ) => {
  const way = wayAt(c, s, castAt);
  return way && thingOdds(e, c, obj, spellProfile(s, c, way.dice), way.rolls);
};

/** Why a weapon cannot be aimed at a thing, or null when it can. */
export function thingWeaponProblem(e           , c           , p               , obj                 )                {
  if (!willBreak(obj, [...p.damage, ...p.extra])) return 'only fire will light it';
  const near = inRange(e, c, objectAsCombatant(obj), p);
  return near.can ? null : near.why ?? 'out of reach';
}

/** One spell, already paid for, at one thing. */
export function castAtThing(e           , c           , s           , castAt        , obj                 )       {
  if (ruleOf(s.name)?.unmakes && obj.wall && obj.hp == null) { breakObject(e, c, obj); return; }
  const way = wayAt(c, s, castAt);
  if (!way || obj.broken) return;
  let dealt        ;
  if (way.rolls) {
    const it = objectAsCombatant(obj), p = spellProfile(s, c, way.dice), r = resolveAttack(e.rng, c, it, p, thingOptions(e, c, obj, p));
    if (!r.hit) { say(e, c, 'miss', `  ${s.name} misses the ${obj.name} (${r.attackRoll.total} vs AC ${it.ac}).`, { roll: r.attackRoll, detail: { target: obj.id, object: obj.id } }); return; }
    dealt = r.appliedDamage;
  } else dealt = way.dice.reduce((n, d) => n + Math.floor(rollDamage(e.rng, d).total * (obj.wall ? damageMultiplier(d.type, objectAsCombatant(obj).defenses) : 1)), 0);
  say(e, c, 'attack', `  ${s.name} hits the ${obj.name}.`, { detail: { target: obj.id, object: obj.id, damage: dealt } });
  if (strikeThing(e, obj, dealt, lights(way.dice))) breakObject(e, c, obj);
}
