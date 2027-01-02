// Attacks and weapon mastery (D58): committing an Attack-action swing
// (`doAttack`), multiattack's count, and everything a mastery property does
// once a hit (or, for Graze, a miss) has resolved -- Cleave's second swing,
// Sap/Vex/Slow/Topple/Push, and the shove they share.
import { applyDamage, effectiveAc, resolveAttack, rolledHarm } from '../attack.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { armed, armLength, givesAny } from '../effects.js?v=mye1qhee';
import { rollSave } from '../saves.js?v=mye1qhee';
import { CELL_FEET, HIGH_GROUND_LEVELS, creatureDistance, groundLevel } from '../grid.js?v=mye1qhee';
                                                                          
import { attackOptions, canReachInMelee, inRange, offhand, sneakKey } from './targeting.js?v=mye1qhee';
import { wasLanded } from './company.js?v=mye1qhee';
import { otherHand } from '../again.js?v=mye1qhee';
import { keepQuiet, playTricks } from './tricks.js?v=mye1qhee';
import {
  byId, checkConcentration, fallFrom, heal, legendaryRescue, living, markDown, objectAsCombatant, profileFor, say, spendMasteryRiders, spent, stride, tellAgain, vexKey,
} from './shared.js?v=mye1qhee';
import { attackObject } from './objects.js?v=mye1qhee';
import { thingOptions } from './things.js?v=mye1qhee';
import { tooBig } from './shove.js?v=mye1qhee';
import { setOff, thrown } from './triggers.js?v=mye1qhee';
import { takesHold } from './sure.js?v=mye1qhee';
import { blowSpent, landingsOf, playBlow, takeUp } from './stances.js?v=mye1qhee';
import { payStrike, playLandings } from './strikes.js?v=mye1qhee';
import { drinkDeep } from './gifts.js?v=mye1qhee';
import { rolledAttack } from './states.js?v=mye1qhee';
import { shareHarm } from './lasting.js?v=mye1qhee';
import { foesAnswer } from './answers.js?v=mye1qhee';
import { ricochet } from './aside.js?v=mye1qhee';
import { warDie } from './reacts.js?v=mye1qhee';
import { answerHurt, answerMiss, followsUp, followUpSpent, sayFollowUp, wentFor } from './strike-back.js?v=mye1qhee';
import { shieldReaction } from './spellcasting.js?v=mye1qhee';
                                                         

/**
 * A Cleave's second swing: the weapon die against a neighbour, with no ability
 * modifier on the damage and no rider of its own -- a Cleave does not cleave
 * again, and the 2024 wording caps it at once per turn.
 */
function cleaveInto(
  e           , c           , first           , profile               ,
)       {
  if (e.turn.cleaved) return;
  const reach = armLength(c, profile);
  // A sweeping blade (D102) carries on through everyone in reach, and not only the first one's neighbour.
  const next = living(e)
    .filter(x => x.side !== c.side && x.id !== first.id
      && (profile.sweeps || creatureDistance(x, first, e.map) <= CELL_FEET)
      && canReachInMelee(c, x, reach, e.map));
  if (!next.length) return;

  e.turn.cleaved = true;
  for (const second of profile.sweeps ? next : next.slice(0, 1)) carryInto(e, c, second, profile);
}

function carryInto(e           , c           , second           , profile               )       {
  const shorn                = {
    ...profile,
    damage: profile.damage.map(d => ({ ...d, bonus: 0 })),
    extra: [],
    mastery: null,
    rider: undefined,
  };
  const r = resolveAttack(e.rng, c, second, shorn, {
    ...attackOptions(e, c, second, shorn),
    onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, c, second, attackRoll, targetAc, shorn),
  });
  spendMasteryRiders(e, c, second, r.hit);
  wentFor(e, c, second, shorn, true);
  say(e, c, r.hit ? 'attack' : 'miss',
    r.hit
      ? `  Cleave carries into ${second.name} for ${r.appliedDamage}. ${second.name}: ${r.targetHpAfter}/${second.maxHp}.`
      : `  Cleave swings on into ${second.name} and misses.`,
    { roll: r.attackRoll, detail: { target: second.id, damage: r.appliedDamage } });
  if (r.appliedDamage > 0) checkConcentration(e, second, r.appliedDamage, c);
  if (second.hp <= 0) markDown(e, second, c);
  answerHurt(e, second, c, r.taken ?? 0, rolledHarm(r));
}

/**
 * Everything a mastery does once the attack has been resolved.
 *
 * Graze is the odd one: it fires on a miss and is handled by the caller before
 * it returns, because a miss returns early out of `doAttack`.
 */
function applyMasteryOnHit(
  e           , c           , target           , profile               , r              ,
)       {
  const m = profile.mastery;
  if (!r.hit) return;

  // Cleave is checked before the corpse guard: the swing carries on into the
  // neighbour whether or not the first creature survived it.
  if (m === 'Cleave' || profile.sweeps) cleaveInto(e, c, target, profile);
  if (m === 'Cleave') return;
  if (target.hp <= 0) return;
  const f = e.turnFlags.mastery;

  switch (m) {
    case 'Sap':
      f.sap.set(target.id, { by: c.id, round: e.round });
      say(e, c, 'note', `  Sap: ${target.name} has Disadvantage on its next attack roll.`,
        { detail: { target: target.id, mastery: m } });
      break;

    case 'Vex':
      // "a hit that deals damage" -- a hit absorbed entirely by immunity vexes
      // nobody.
      if (r.appliedDamage <= 0) break;
      f.vex.set(vexKey(c.id, target.id), e.round);
      say(e, c, 'note', `  Vex: ${c.name} has Advantage on its next attack on ${target.name}.`,
        { detail: { target: target.id, mastery: m } });
      break;

    case 'Slow': {
      if (r.appliedDamage <= 0) break;
      const held = f.slow.get(target.id);
      // The 2024 wording does not stack the penalty with itself.
      if (held && held.by === c.id && held.round === e.round) break;
      f.slow.set(target.id, { by: c.id, round: e.round, feet: 10 });
      say(e, c, 'note', `  Slow: ${target.name}'s Speed drops by 10 feet.`,
        { detail: { target: target.id, mastery: m } });
      break;
    }

    case 'Topple': {
      // The DC is the attack's own ability, without a magic weapon's bonus.
      const mod = profile.abilityMod ?? profile.damage[0]?.bonus ?? 0;
      const dc = 8 + c.proficiencyBonus + mod;
      const save = rollSave(e.rng, target, 'con', dc, [], true);
      tellAgain(e, target, save);
      if (save.success) {
        say(e, c, 'note', `  Topple: ${target.name} keeps its feet (${save.roll.total} vs DC ${dc}).`,
          { roll: save.roll, detail: { target: target.id, mastery: m } });
      } else {
        C.apply(target, { name: 'prone', until: 'permanent', source: c.id });
        say(e, c, 'note', `  Topple: ${target.name} falls Prone (${save.roll.total} vs DC ${dc}).`,
          { roll: save.roll, detail: { target: target.id, mastery: m } });
      }
      break;
    }

    case 'Push': {
      if (tooBig(target)) {
        say(e, c, 'note', `  Push: ${target.name} is too big to shift.`,
          { detail: { target: target.id, mastery: m } });
        break;
      }
      const { moved, fell } = thrown(e, c, c.position , target, 10, undefined, 'Push');
      if (moved > 0) {
        say(e, c, 'note', `  Push: ${target.name} is driven back ${moved} feet${fell ? ' and over the edge' : ''}.`,
          { detail: { target: target.id, mastery: m } });
      }
      break;
    }

    case 'Cleave':
      break; // handled above, ahead of the corpse guard

    case 'Nick':
      // Nick is spent when the extra attack is granted, not when one lands.
      break;
  }
}

/** Graze: a miss still delivers the ability modifier, and cannot crit. */
function applyGraze(e           , c           , target           , profile               )       {
  const mod = profile.abilityMod ?? profile.damage[0]?.bonus ?? 0;
  if (mod <= 0) return;
  const type = profile.damage[0]?.type ?? 'bludgeoning';
  const { applied, after, taken } = applyDamage(target, [{ amount: mod, type }]);
  say(e, c, 'attack',
    `  Graze: ${target.name} still takes ${applied}. ${target.name}: ${after}/${target.maxHp}.`,
    { detail: { target: target.id, damage: applied, mastery: 'Graze' } });
  if (applied > 0) checkConcentration(e, target, applied, c);
  if (target.hp <= 0) markDown(e, target, c);
  answerHurt(e, target, c, taken, { types: [type] });
}

/**
 * Nick turns the Light property's Bonus Action attack into part of the Attack
 * action, once per turn.
 *
 * The simulator has no two-weapon fighting to convert, so what Nick buys here
 * is the extra attack itself: one more swing in the Attack action for a wielder
 * carrying a second Light weapon, which is the prerequisite the property has
 * and the net effect it produces. It does not police which weapon the extra
 * swing uses.
 */
export function nickBonus(e           , c           )          {
  if (e.turn.nicked) return false;
  const profiles = c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : []));
  if (!profiles.some(p => p.mastery === 'Nick')) return false;
  e.turn.nicked = true;
  return true;
}

/**
 * Uncanny Dodge (D112): a Reaction halves one hit. The engine takes it by itself,
 * and saves it for a hit worth a tenth of their health or more.
 */
export function uncannyDodge(e           , target           , total        )          {
  if (!target.features?.uncanny || e.reactionsUsed.has(target.id) || !C.canAct(target) || givesAny(target, 'noReactions')) return false;
  if (total < target.hp && total * 10 < target.maxHp) return false;
  e.reactionsUsed.add(target.id);
  say(e, target, 'note', `${target.name} twists aside: half damage (Uncanny Dodge).`, { detail: { target: target.id } });
  return true;
}

/** Why this weapon is not for the rest of the Attack action under way: it has to be loaded again, or the attacks are another's. */
export const spentLoading = (e           , c           , p               )                =>
  (e.turn.id !== c.id || e.turn.attacksRemaining <= 0 ? null
    : p.loading && e.turn.loosed ? 'needs a whole action to load again'
      : e.turn.bound && !p.swings ? 'the rest are for the weapon you are bonded to'
        : offhand(e, c) && !otherHand(c, p, e.turn.offhand ) ? 'this one is for another melee weapon, in one hand' : null);



export function doAttack(e           , c           , intent                                     )       {
  // D80: an object is a legal attack target too (destructible like a
  // creature, through this same action) -- checked before `byId`, which
  // assumes a combatant and would throw on an object's id.
  const obj = e.objects.find(o => o.id === intent.targetId && !o.broken);
  const held = profileFor(c, intent);
  const late = held && spentLoading(e, c, held);
  if (late) { say(e, c, 'note', held.loading ? `${c.name} has no time to load the ${held.name} again.` : `${c.name} cannot use the ${held.name}: ${late}.`); return; }
  if (obj && intent.by) { say(e, c, 'note', `${intent.by} is for creatures.`); return; }
  if (obj) {
    const profile = profileFor(c, intent);
    if (!profile) {
      say(e, c, 'note', `${c.name} has no attack called ${JSON.stringify(intent.actionName)}.`);
      return;
    }
    const near = inRange(e, c, objectAsCombatant(obj), profile);
    if (!near.can) { say(e, c, 'note', `${c.name} cannot attack the ${obj.name}: ${near.why}.`); return; }
    if (e.turn.attacksRemaining <= 0) { e.turn.loosed = false; bindTo(e, profile); }
    attackObject(e, c, obj, profile, intent.actionName, attacksPerAction(c, profile), thingOptions(e, c, obj, profile));
    rolledAttack(e, c, false);
    if (profile.loading) e.turn.loosed = true;
    return;
  }

  const target = byId(e, intent.targetId);
  const profile = profileFor(c, intent);
  if (!profile) {
    // Silent before, which made a wrong action name look like a dead engine.
    say(e, c, 'note', `${c.name} has no attack called ${JSON.stringify(intent.actionName)}.`);
    return;
  }
  if (target.hp <= 0) return;

  // A Charmed creature cannot attack whoever charmed it (§8.4). The rule was
  // written in conditions.ts and called from nowhere, so a charmed creature
  // has been free to cut down its charmer since the condition was added.
  if (!C.canTarget(c, target)) {
    say(e, c, 'note', `${c.name} is Charmed by ${target.name} and cannot attack them.`);
    return;
  }

  const range = inRange(e, c, target, profile);
  if (!range.can) { say(e, c, 'note', `${c.name} cannot attack ${target.name}: ${range.why}.`); return; }

  if (profile.by) {
    if (payStrike(e, c, profile.by)) strike(e, c, target, profile, profile.name ?? intent.actionName);
    return;
  }

  if (followsUp(e, c, target, profile)) {
    sayFollowUp(e, c);
    strike(e, c, target, profile, profile.name ?? intent.actionName);
    followUpSpent(e, c);
    return;
  }

  // Starting an Attack action spends the action and loads the multiattack count.
  if (e.turn.attacksRemaining <= 0) {
    // Haste's action is one attack and no more.
    const hasted = e.turn.actionUsed && e.turn.extra;
    if (e.turn.actionUsed && !hasted) { say(e, c, 'note', `${c.name} has already acted.`); return; }
    if (hasted) delete e.turn.extra;
    e.turn.actionUsed = true;
    e.turn.loosed = false;
    bindTo(e, profile);
    // Nick folds the Light property's extra swing into the Attack action.
    e.turn.lightSwing = !hasted && !givesAny(c, 'oneAttack') && nickBonus(e, c);
    e.turn.attacksRemaining = hasted ? 1 : attacksPerAction(c, profile) + (e.turn.lightSwing ? 1 : 0);
  }
  e.turn.last = e.turn.attacksRemaining === 1;
  const second = offhand(e, c);
  if (!second && profile.kinds?.includes('light')) e.turn.light = profile.name ?? undefined;
  e.turn.attacksRemaining--;
  if (profile.loading) e.turn.loosed = true;
  strike(e, c, target, profile, profile.name ?? intent.actionName);
  delete e.turn.last;
  if (second) delete e.turn.offhand;
}

/** One attack, from the choice made with it to everything that comes of it. Also one made with a Reaction (strike-back.ts). */
export function strike(e           , c           , target           , profile               , name        )          {
  const own = e.turn.id === c.id;
  takeUp(e, c, profile);
  const opts = attackOptions(e, c, target, profile), landings = landingsOf(e, c, profile);
  const sneaking = Boolean(opts.extra?.some(x => x.key === sneakKey(c)));
  keepQuiet(e, c, profile, sneaking);
  // Asked before the blow, which may move somebody.
  const high = groundLevel(e.map, c.position , c.footprint) - groundLevel(e.map, target.position , target.footprint) >= HIGH_GROUND_LEVELS;
  const far = !canReachInMelee(c, target, CELL_FEET, e.map);
  const r = resolveAttack(e.rng, c, target, profile, {
    ...opts,
    halve: total => uncannyDodge(e, target, total),
    onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, c, target, attackRoll, targetAc, profile),
  });
  spendMasteryRiders(e, c, target, r.hit);
  wentFor(e, c, target, profile);
  // "Immediately after hitting": another attack, and the moment is gone.
  if (own) delete e.turn.struck;
  if (own && r.hit && profile.attackType !== 'ranged' && !far) e.turn.struck = { id: target.id, crit: r.critical, ...(profile.bonded ? { bonded: true          } : {}) };
  if (own) e.turn.aimed = false;
  // A ward that lost them the attack came before any roll.
  if (r.attackRoll.rolls.length) {
    rolledAttack(e, c, target.side !== c.side);
    if (opts.blow) blowSpent(e, c, opts.blow);
  }
  if (r.hit) spent(e, opts.extra);
  if (r.inspired) say(e, c, 'note', `  ${c.name} rolls again (Heroic Inspiration).`, { detail: { target: c.id } });

  if (!r.hit) {
    say(e, c, 'miss', `${c.name} attacks ${target.name} with ${name} and misses (${r.attackRoll.total} vs AC ${effectiveAc(target, opts.cover)}).`,
      { roll: r.attackRoll, detail: { target: target.id, far } });
    // An image that took the blow is not grazed.
    if (profile.mastery === 'Graze' && !r.imaged) applyGraze(e, c, target, armed(c, profile));
    setOff(e, c, 'miss', { other: target, weapon: profile.name, kinds: profile.kinds, melee: !far });
    answerMiss(e, target, c, profile);
    ricochet(e, c, target, profile);
    return false;
  }
  say(e, c, 'attack',
    `${c.name} hits ${target.name} with ${name}${r.critical ? ' (critical!)' : ''} for ${r.appliedDamage} damage. ${target.name}: ${r.targetHpAfter}/${target.maxHp}.`,
    { roll: r.attackRoll, detail: { target: target.id, damage: r.appliedDamage, critical: r.critical, far } });

  for (const x of opts.extra ?? []) say(e, c, 'note', x.twice ? `  ${x.name}: the better of two damage rolls.` : `  ${x.name}: +${x.count}d${x.die}.`, { detail: { target: target.id } });
  // Whoever falls loses their spell without a save (`markDown`).
  if (r.appliedDamage > 0 && target.hp > 0) checkConcentration(e, target, r.appliedDamage, c);
  else shareHarm(e, target, r.appliedDamage);
  if (r.critical && c.features?.athlete) stride(e, c, 'keeps moving');
  drinkDeep(e, c, opts.extra);
  const hampered = C.hampered(target);   // before this blow does anything of the kind
  if (target.hp <= 0) markDown(e, target, c);
  applyMasteryOnHit(e, c, target, armed(c, profile), r);
  applyRider(e, c, target, profile, r);
  if (sneaking) playTricks(e, c, target, profile);
  if (opts.blow) playBlow(e, c, target, opts.blow);
  const lands = landings.filter(x => !x.sneak || sneaking);
  if (lands.length) playLandings(e, c, target, lands);

  const seconds = Boolean(profile.kinds?.includes('light')) && e.turn.id === c.id && Boolean(e.turn.last) && Boolean(e.turn.lightSwing || e.turn.offhand);
  const melee = profile.attackType !== 'ranged' && canReachInMelee(c, target, armLength(c, profile), e.map);
  if (melee) wasLanded(e, c, target);
  const how = { other: target, weapon: profile.name, kinds: profile.kinds, melee, above: high, hampered, second: seconds, sneak: sneaking, weaponDice: r.damageRolls[0]?.rolls.reduce((a, b) => a + b, 0) };
  setOff(e, c, 'hit', { ...how, types: profile.damage.map(d => d.type) });
  if (r.critical) setOff(e, c, 'crit', how);
  if (target.hp <= 0) setOff(e, c, 'kill', how);
  else setOff(e, target, 'hurt', { other: c, melee });
  warDie(e, c, target, r.critical);
  answerHurt(e, target, c, r.taken ?? 0, { ...rolledHarm(r), melee });
  if (target.side !== c.side) foesAnswer(e, 'foeStrikes', c, `${c.name} hits ${target.name}`, target);
  return true;
}

/**
 * What a magic weapon does on a hit besides its damage (D102): push or drag, put
 * the target in a condition, or give some of the harm back as health.
 */
function applyRider(e           , c           , target           , profile               , r              )       {
  const it = profile.rider;
  if (!it) return;
  const name = profile.name ?? 'The weapon';
  if (it.drains) {
    const drawn = r.damage.filter(d => d.type === it.drains).reduce((n, d) => n + d.amount, 0);
    const back = drawn > 0 && c.hp > 0 ? heal(e, c, drawn) : 0;
    if (back) say(e, c, 'note', `  ${name} gives ${c.name} back ${back} hit points.`, { detail: { target: c.id, healed: back } });
  }
  if (target.hp <= 0) return;
  const holds = takesHold(e, c, target, name, { condition: it.condition, moves: Boolean(it.push) });
  if (it.push && c.position && holds) {
    if (tooBig(target)) { say(e, c, 'note', `  ${target.name} is too big to shift.`, { detail: { target: target.id } }); return; }
    const { moved, fell } = thrown(e, c, c.position, target, it.push, name);
    if (moved) say(e, c, 'note', `  ${target.name} is ${it.push > 0 ? 'thrown back' : 'dragged'} ${moved} feet${fell ? ' and over the edge' : ''}.`, { detail: { target: target.id } });
  }
}

/** From here on the Attack action is the bonded weapon's, or anybody's. */
function bindTo(e           , p               )       {
  if (p.swings) e.turn.bound = true; else delete e.turn.bound;
}

/** Attacks in an Attack action: with this weapon (Thirsting Blade is for one alone), or with the best of theirs. */
export function attacksPerAction(c           , p                                )         {
  // Slow allows one attack in the Attack action; a monster's Multiattack is an action of its own.
  if (c.identity?.class && givesAny(c, 'oneAttack')) return 1;
  const bound = p ? p.swings ?? 1 : Math.max(1, ...c.actions.flatMap(a => (a.kind === 'attack' ? a.attacks ?? [] : [])).map(x => x.swings ?? 1));
  return Math.max(bound, multiattack(c));
}

/** Multiattack is content, so read the count from the stat block text. */
function multiattack(c           )         {
  const multi = c.actions.find(a => a.kind === 'multiattack');
  if (!multi) return 1;
  const seq = (multi       ).sequence?.[0]?.count;
  if (seq) return seq;
  const words                         = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
  const m = (multi.text ?? '').match(/\b(one|two|three|four|five|six|\d+)\b/i);
  if (!m) return 1;
  return words[m[1].toLowerCase()] ?? Number(m[1]) ?? 1;
}
