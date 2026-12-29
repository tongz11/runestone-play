// A Reaction to being hurt (D129): Retaliation. Whatever deals damage tells `answerHurt`
// who did it, and somebody with a `hurt` reaction and their attacker close by may strike.
// Below: what one attack leads to in the same turn, a further one or a guard.
import { previewAttack } from '../attack.js?v=my86dnuv';
                                                            
                                                 
import { strike } from './attacks.js?v=my86dnuv';
import { setOff } from './triggers.js?v=my86dnuv';
import { spreadHarm } from './marks.js?v=my86dnuv';
import { purse, reaches, takes } from './reacts.js?v=my86dnuv';
import { living, say, shelterFrom, tellAgain } from './shared.js?v=my86dnuv';
import { poolOf } from './strikes.js?v=my86dnuv';
import { hurt } from './sure.js?v=my86dnuv';
import { attackOptions, canReachInMelee, inRange, smokeBetween } from './targeting.js?v=my86dnuv';
import { bodySees, creatureDistance, sightCell } from '../grid.js?v=my86dnuv';
                                       
import { charmOf, charmReady, spendCharm } from '../magic.js?v=my86dnuv';
import { previewSaveEffect, rollSave, saveFailChance } from '../saves.js?v=my86dnuv';
import * as C from '../conditions.js?v=my86dnuv';
import { armLength, givesAny, ruleOf } from '../effects.js?v=my86dnuv';
import { showSelf } from './effects.js?v=my86dnuv';
import { lowestSlotFor, mute, saveEffectFor, spellData, spendSlot, tooWild } from '../spells.js?v=my86dnuv';
import { creatureTargetProblem, saveAndSay } from './spellcasting.js?v=my86dnuv';
import { holds, under } from '../traits.js?v=my86dnuv';

/** Their best melee attack on this one from where they stand. */
function bestBlow(e           , c           , t           )                                              {
  let best                                                             = null;
  for (const p of c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []))) {
    if (p.attackType === 'ranged' || !canReachInMelee(c, t, armLength(c, p), e.map) || !inRange(e, c, t, p).can) continue;
    const o = previewAttack(c, t, p, attackOptions(e, c, t, p));
    if (o.expectedDamage > (best?.worth ?? 0)) best = { p, chance: o.hitChance, worth: o.expectedDamage };
  }
  return best;
}

/** Deflect Attacks: an attack taken down to nothing goes on to somebody else, for a price. */
function throwOn(e           , c           , dealer                       )       {
  const { react, ranged, type } = e.caught , back = c.reacts?.find(r => r.name === react)?.back, pool = back && poolOf(c, back.pool);
  delete e.caught;
  if (!back || c.hp <= 0 || !c.position || !pool || (pool.left ?? 0) < back.cost) return;
  const feet = ranged ? back.far : back.near;
  // Whoever dealt it, or else the one nearest to falling.
  const t = living(e).filter(x => x.side !== c.side && x.position && creatureDistance(c, x, e.map) <= feet
    && bodySees(e.map, c        , x        , e.objects) && !smokeBetween(e, c, x))
    .sort((a, b) => Number(b === dealer) - Number(a === dealer) || a.hp - b.hp)[0];
  if (!t) return;
  const dc = 8 + c.mods[back.dc] + c.proficiencyBonus, chance = saveFailChance(t, back.save, dc);
  // The last point is worth more as something else.
  if (!takes(e, c, `${react}: back`, pool.left  > back.cost && chance >= 0.35, `${c.name} caught the attack`,
    `Send it at ${t.name}: ${back.count}d${back.die}+${back.flat} ${type}, ${Math.round(chance * 100)}% (${pool.left} ${back.pool} left)`, 'Send it on', t)) return;
  spendCharm(c, pool, back.cost);
  const r = rollSave(e.rng, t, back.save, dc);
  tellAgain(e, t, r);
  say(e, c, 'note', `${c.name} sends it on to ${t.name}, who ${r.success ? 'gets out of the way' : 'is caught by it'} (${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${dc}).`,
    { roll: r.automatic ? undefined : r.roll, detail: { target: t.id, react: true } });
  if (!r.success) hurt(e, c, t, react, [{ count: back.count, die: back.die, bonus: back.flat, type }]);
}

/** A spell cast at whoever has just hurt them, for a Reaction and a slot (Hellish Rebuke). Whether it was. */
function rebuke(e           , c           , dealer           , taken        )          {
  if (dealer.side === c.side || dealer.hp <= 0 || c.hp <= 0 || e.reactionsUsed.has(c.id) || !C.canAct(c) || givesAny(c, 'noReactions')) return false;
  const name = c.spells?.find(n => ruleOf(n)?.answers), s = name && spellData(name);
  if (!s || mute(c, s) || tooWild(c, s) || creatureTargetProblem(e, c, s, dealer) || smokeBetween(e, c, dealer)) return false;
  // A lineage's free one goes before a slot (D132).
  const gift = charmReady(c, s.name) ? charmOf(c, s.name) : null;
  const left = c.spellUses?.[s.name], slot = c.spellUses ? (left === 0 ? null : s.level) : gift ? s.level : lowestSlotFor(c, s.level);
  if (slot === null) return false;
  const effect = saveEffectFor(s, c, slot) , shelter = shelterFrom(e, sightCell(c), dealer, s.name);
  const goes = previewSaveEffect(effect, dealer, shelter), chance = saveFailChance(dealer, effect.ability, effect.dc, shelter);
  const price = c.spellUses ? 'your Reaction' : gift ? 'your Reaction, once a mission' : `a level ${slot} slot`;
  if (!takes(e, c, s.name, goes >= 4, `${dealer.name} deals ${taken} damage to ${c.name}`,
    `${s.name}: about ${Math.round(goes)} back, ${Math.round(chance * 100)}% in full (${price})`, 'Cast it', dealer)) return false;
  if (c.spellUses) { if (left !== undefined) c.spellUses[s.name] = left - 1; } else if (gift) spendCharm(c, gift); else spendSlot(c, slot);
  e.reactionsUsed.add(c.id);
  say(e, c, 'note', `${c.name} casts ${s.name} at ${dealer.name}.`, { detail: { target: dealer.id, react: true } });
  saveAndSay(e, c, effect, [dealer], () => shelter);
  return true;
}

export function answerHurt(e           , c           , dealer                       , taken        )       {
  // Every harm comes past here, so what follows from dealing it is asked here too.
  spreadHarm(e, c, dealer, taken);
  if (dealer && taken > 0) showSelf(e, dealer);
  if (e.caught?.by === c.id) throwOn(e, c, dealer);
  followUp(e, c, dealer);
  // Brought down to half: whoever did it may have something that waits for that.
  if (dealer && dealer.side !== c.side && c.hp > 0 && c.hp * 2 <= c.maxHp && (c.hp + taken) * 2 > c.maxHp) setOff(e, dealer, 'bloodied', { other: c });
  if (dealer && taken > 0 && rebuke(e, c, dealer, taken)) return;
  if (taken > 0) hitBack(e, c, dealer, 'hurt', `deals ${taken} damage to`);
}

/** What a Reaction to being hit brings with it, once the blow is told (D134). */
function followUp(e           , c           , dealer                       )       {
  const it = e.answered;
  if (it?.on !== c.id) return;
  delete e.answered;
  const by = e.combatants.find(x => x.id === it.by);
  if (by && by.hp > 0) setOff(e, by, 'used', { used: it.react, other: dealer });
}

/** The best attack of any sort somebody has from where they stand, for a blow that costs their Reaction. False with nobody to hit. */
export function strikeOut(e           , c           )          {
  let best                                                           = null;
  for (const t of living(e)) for (const p of t.side !== c.side && t.position ? c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : [])) : []) {
    if (!C.canTarget(c, t) || !inRange(e, c, t, p).can) continue;
    const o = previewAttack(c, t, p, attackOptions(e, c, t, p)), worth = Math.min(1, o.expectedDamage / t.hp) + o.expectedDamage / 100;
    if (o.expectedDamage > 0 && worth > (best?.worth ?? 0)) best = { t, p, worth };
  }
  if (!best) return false;
  e.reactionsUsed.add(c.id);
  strike(e, c, best.t, best.p, best.p.name ?? 'weapon');
  return true;
}

/** An attack that missed them can be answered as well (D133). */
export function answerMiss(e           , c           , dealer           )       {
  followUp(e, c, dealer);
  hitBack(e, c, dealer, 'dodged', 'misses');
}

function hitBack(e           , c           , dealer                       , when                   , what        )       {
  if (!c.reacts || c.hp <= 0 || !dealer || dealer.side === c.side || dealer.hp <= 0) return;
  for (const r of c.reacts) {
    if (r.when !== when || !r.does.strike || !(r.while ?? []).every(name => under(c, name)) || !reaches(e, c, dealer, r)) continue;
    const cost = purse(e, c, r), blow = cost && bestBlow(e, c, dealer);
    if (!cost || !blow) continue;
    if (!takes(e, c, r.name, true, `${dealer.name} ${what} ${c.name}`,
      `${r.name}: ${blow.p.name ?? 'strike'}, ${Math.round(blow.chance * 100)}% (${cost.left})`, 'Strike back', dealer)) return;
    cost.pay();
    say(e, c, 'note', `${c.name} strikes back (${r.name}).`, { detail: { target: dealer.id, react: true } });
    strike(e, c, dealer, blow.p, blow.p.name ?? 'weapon');
    setOff(e, c, 'used', { used: r.name, other: dealer });
    return;
  }
}

// ------------------------------------------------ what one attack leads to that turn
// One more with the same weapon on somebody near the first (Horde Breaker), and a guard that
// goes up once somebody has been hit (Multiattack Defense). Both are traits.

const traitOf = (c           ) => c.traits?.find(x => x.another && holds(c, x));

/** Whether this attack would be that one more, which costs none of the Attack action's own. */
export function followsUp(e           , c           , t           , p               )          {
  const went = e.turn.went;
  // A weapon with Loading has had its one shot.
  if (!went || p.by || e.turn.id !== c.id || went.weapon !== p.name || p.loading || p.magic || went.ids.includes(t.id)) return false;
  const x = traitOf(c), first = e.combatants.find(o => o.id === went.last);
  if (!x || e.turn.fired?.includes(`${x.name}/${c.id}`) || t.hp <= 0 || !t.position || !first?.position) return false;
  return creatureDistance(first, t, e.map) <= x.another .within;
}

export const sayFollowUp = (e           , c           )       => { say(e, c, 'note', `  ${traitOf(c) .name}: one more attack.`); };

export function followUpSpent(e           , c           )       {
  e.turn.fired = [...(e.turn.fired ?? []), `${traitOf(c) .name}/${c.id}`];
}

/** Remembers whom they have gone for this turn, and with what. `on`: a swing that only carried on into somebody. */
export function wentFor(e           , c           , t           , p               , on = false)       {
  if (e.turn.id !== c.id || !c.traits?.some(x => x.another)) return;
  const ids = [...(e.turn.went?.ids ?? []), t.id];
  e.turn.went = on && e.turn.went ? { ...e.turn.went, ids } : { ids, last: t.id, weapon: p.name };
}

const pair = (c           , t           )         => `${c.id}>${t.id}`;
/** What holds this attacker off after a hit this turn, by name. */
export const guardOf = (e           , c           , t           )                =>
  (e.turn.hitters?.includes(pair(c, t)) ? t.traits?.find(x => x.guards && holds(t, x))?.name ?? null : null);

export function wasHit(e           , c           , t           )       {
  if (t.traits?.some(x => x.guards)) e.turn.hitters = [...(e.turn.hitters ?? []), pair(c, t)];
}
