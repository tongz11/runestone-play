// Spellcasting: the hand-scripted utility spells (D54), paying for a cast in
// whichever currency the caster uses, the Shield and Counterspell reactions,
// `doCast` itself, and resolving a cast's effect on its targets (damage, a
// save, a buff, healing, or a spell attack). Placing the lingering zone an
// area spell leaves behind is zone-effects.ts's job; this module calls it.
import { rollDamage } from '../dice.js?v=mye1qhee';
import { applyDamage, effectiveAc, resolveAttack, rolledHarm, shave } from '../attack.js?v=mye1qhee';
import { atTable } from '../reacts.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { effectOf, givesAny, keepsUp, movesOn, ruleOf, stateProblem, unseenBy } from '../effects.js?v=mye1qhee';
                                                 
import { TERRAIN } from '../grid.js?v=mye1qhee';
import { dropWard } from '../attack.js?v=mye1qhee';
import { careFor, castEffect, effectProblem, follow, pastWards, showSelf } from './effects.js?v=mye1qhee';
import {
  areaOf, boonFor, breakConcentration, costFor, dealsItsOwnDamage, damageFor, damageOf, givenTo, hasResolvableEffect,
  healingFor, isHealing, isScripted, isSelfCentred, knows, lowestSlotFor, mute, needsTargetFor, tooWild,
  pushOf, rangeFor, removeBoons, saveEffectFor, slotsRemaining, spellData, spellDamageVerdict, spendSlot,
  castName, leveled, spellProfile, targetCountFor, tooFast, touches, typedFor, rechargeProblem,
} from '../spells.js?v=mye1qhee';
                                              
import { areaCells, creaturesIn, resolveSaveEffect, rollSave } from '../saves.js?v=mye1qhee';
import {
  bodySees, canStand, creatureDistance, distance, groundDistance, occupiedCells, sightCell,
} from '../grid.js?v=mye1qhee';
                                       
                                                                            
                                              
import { attackOptions, occupancy, smokeBetween } from './targeting.js?v=mye1qhee';
import {
  byId, checkConcentration, dropConcentrationEffects, legendaryRescue, living, markDown, say,
  beyondHelp, heal, shelterFrom, spendMasteryRiders, stride,
} from './shared.js?v=mye1qhee';
import { healingDone, saveFailed, setOff, thrown } from './triggers.js?v=mye1qhee';
import { calledBy, callProblem, callUp, tell } from './called.js?v=mye1qhee';
import { hurt, takesHold } from './sure.js?v=mye1qhee';
import { moveMark } from './marks.js?v=mye1qhee';
import { playActs } from './focus.js?v=mye1qhee';
import { payStrike } from './strikes.js?v=mye1qhee';
import { placeZone, turnStamp } from './zone-effects.js?v=mye1qhee';
import { batterObjects } from './blasts.js?v=mye1qhee';
import { castAtThing, thingById, thingSpellProblem } from './things.js?v=mye1qhee';
import { charmOf, charmReady, insteadOf, numbersFor, spendCharm } from '../magic.js?v=mye1qhee';
import { alterSpell, markTargets, marksOf, payAlters, plainDice, tradeSlot } from '../alters.js?v=mye1qhee';
import { tooBig } from './shove.js?v=mye1qhee';
import { giveUpAttack, weaves } from './unarmed.js?v=mye1qhee';
import { giveAway } from './hiding.js?v=mye1qhee';
import { teleport, teleportProblem } from './movement.js?v=mye1qhee';
import { raiseWall, wallPlan } from './walls.js?v=mye1qhee';
import { leaveShape, shapeProblem, takeShape, usualShape } from './shapes.js?v=mye1qhee';
import { feed, keepUp, rolledAttack } from './states.js?v=mye1qhee';
import { answerHurt } from './strike-back.js?v=mye1qhee';
import { beamsOf, honedFor, hushed } from '../spells.js?v=mye1qhee';
import { holds } from '../traits.js?v=mye1qhee';
import { notYet } from '../again.js?v=mye1qhee';
import { strike } from './attacks.js?v=mye1qhee';
import { checkRoll } from './checks.js?v=mye1qhee';
import { answers } from './answers.js?v=mye1qhee';
import { aimProblem, attackerOf, lend, moveThing, pickProblem, sendStriker, spare, swingAt } from './lasting.js?v=mye1qhee';
                                                         
import { consultReactionPolicy, expectedDamageOf } from './reaction-policy.js?v=mye1qhee';
                                                 

/**
 * The spells this build resolves with code (D54).
 *
 * Everything here has no attack roll, no save and no damage, so the bundle's
 * `auto` flag calls it unimplemented and the normal path has nothing to read.
 * These are the ones worth writing by hand, because between them they are most
 * of what a wizard and a cleric actually do.
 *
 * `Shield` and `Counterspell` are absent on purpose: they are reactions and
 * never reach here, because you do not spend your action on them.
 */
export function castScripted(
  e           ,
  c           ,
  s           ,
  intent                                   ,
)       {
  const castAt = intent.castAt ?? castLevelFor(c, s);
  if (castAt === null) { say(e, c, 'note', `${c.name} has no slot for ${s.name}.`); return; }

  const target = intent.targetId ? byId(e, intent.targetId) : c;
  const named = target?.name ?? c.name;

  // Checked before the slot is spent, so a Revivify aimed at the living or a
  // Lesser Restoration on somebody who is fine costs nothing.
  switch (s.name) {
    case 'Revivify': {
      if (!target || !beyondHelp(target)) {
        say(e, c, 'note', `${named} is not dead; ${s.name} would do nothing.`);
        return;
      }
      break;
    }
    case 'Lesser Restoration': {
      const curable = RESTORABLE.filter(n => C.has(target , n));
      if (!curable.length) {
        say(e, c, 'note', `${named} has nothing ${s.name} can lift.`);
        return;
      }
      break;
    }
    case 'Misty Step': {
      const { why } = teleportProblem(e, c, s, intent.at);
      if (why) { say(e, c, 'note', why); return; }
      break;
    }
    default: break;
  }

  const cost = costFor(c, s, e.turn);
  if (!payForSpell(e, c, s, castAt)) return;
  alteredNow(e, c, s);

  // Read from the bundle's own casting time (D12) rather than a per-name
  // special case: Misty Step is a Bonus Action, and so, in the 2024 rules,
  // are Shield of Faith and Lesser Restoration, which used to be mischarged
  // against the action alongside everything else here.
  if (cost === 'bonus') e.turn.bonusUsed = true;
  else actFor(e, c, s, cost);

  say(e, c, 'attack', `${c.name} casts ${s.name}.`);

  if (s.concentration) {
    const previous = breakConcentration(c);
    if (previous) {
      dropConcentrationEffects(e, c, previous);
      say(e, c, 'note', `  ${c.name} stops concentrating on ${previous}.`);
    }
    c.concentration = { spell: s.name, school: s.school, targets: [], ...(s.altered?.steady ? { steady: true          } : {}), ...(s.firm ? { firm: true          } : {}) };
  }

  switch (s.name) {
    // -- utility with no combat effect. Real spells, honestly resolved: they
    //    do something in the fiction and nothing to the board, and saying so is
    //    better than refusing to cast them (D9).
    case 'Light':
      say(e, c, 'note', `  ${named} sheds bright light for 20 feet. Nothing here cares.`);
      break;
    case 'Mage Hand':
      say(e, c, 'note', '  A spectral hand appears. It cannot attack or carry anything heavy.');
      break;
    case 'Prestidigitation':
      say(e, c, 'note', '  A small harmless trick. No effect on the fight.');
      break;

    case 'Shield of Faith': {
      if (!target) break;
      target.boons = [...(target.boons ?? []).filter(b => b.spell !== s.name),
        { spell: s.name, source: c.id, flat: 2, appliesTo: ['ac'] }];
      if (c.concentration) c.concentration.targets.push(target.id);
      say(e, c, 'note', `  ${named} gains +2 AC ${c.concentration?.spell === s.name ? `while ${c.name} concentrates` : 'for 1 minute'}.`);
      break;
    }

    case 'Aid': {
      // +5 to current and maximum hit points, which is why it is worth a slot
      // even on someone unhurt.
      const bonus = 5 + (castAt - s.level) * 5;
      const party = living(e, c.side).slice(0, 3);
      for (const t of party) {
        t.maxHp += bonus;
        t.hp += bonus;
      }
      say(e, c, 'note',
        `  ${party.map(t => t.name).join(', ')} gain ${bonus} hit points, maximum included.`);
      break;
    }

    case 'Lesser Restoration': {
      const lifted = RESTORABLE.find(n => C.has(target , n)) ;
      C.remove(target , lifted);
      say(e, c, 'note', `  ${named} is no longer ${lifted}.`);
      break;
    }

    case 'Revivify': {
      target .deathSaves = { successes: 0, failures: 0, stable: false, dead: false };
      target .hp = 1;
      say(e, c, 'note', `  ${named} returns to life on 1 hit point.`);
      break;
    }

    // `teleportProblem` has already said yes to this very square.
    case 'Misty Step': teleport(e, c, s, intent.at ); break;

    default:
      say(e, c, 'note', `  ${s.name} takes effect.`);
  }
}

/**
 * What level a spell goes off at, for whoever is casting it (D56).
 *
 * A player character casts at the lowest slot that will carry it, and `null`
 * means there is none. A monster has no slots at all, so it casts at the
 * spell's own level and never fails this test -- whether it may cast at all is
 * a question about daily uses, asked later by `payForSpell`.
 *
 * Getting this wrong was invisible and total: `lowestSlotFor` returned null for
 * every monster, so every stat block's spellcasting was refused with "has no
 * slot" before it reached the code that knew monsters do not use slots.
 */
export function castLevelFor(c           , s           )                {
  if (givenTo(c, s) || c.spellUses || charmReady(c, s.name) || movesOn(c, s.name)) return s.level;
  if (charmOf(c, s.name)?.only) return null;
  return lowestSlotFor(c, s.level);
}

/**
 * Pay for a cast, whichever currency the caster uses (D56).
 *
 * A player character spends a slot. A monster spends a daily use, or nothing at
 * all when the spell is at will -- which is most of what a stat block carries.
 * One function so the two cast paths cannot drift, and so a spell is never
 * resolved without being paid for.
 */
function payForSpell(e           , c           , s           , castAt        )          {
  if (givenTo(c, s) && castAt === s.level) { c.interceding = false; return true; }
  if (c.spellUses) {
    const left = c.spellUses[s.name] ?? c.spellUses[s.name.toLowerCase()];
    if (left === undefined) return true;                 // at will
    if (left <= 0) {
      say(e, c, 'note', `${c.name} has no casts of ${s.name} left today.`);
      return false;
    }
    c.spellUses[s.name] = left - 1;
    return true;
  }
  const charm = charmOf(c, s.name);
  if (charm && charmReady(c, s.name) && castAt === s.level) {
    const other = insteadOf(c, charm);
    if (charm.left !== null) {
      spendCharm(c, charm, s.care?.points);
      say(e, c, 'note', other ? `  ${other.pool}: ${other.left} left.` : `  ${charm.pool ?? (charm.feature ? s.name : charm.item)}: ${charm.left ? `${charm.left} left` : 'spent'}.`);
    }
    return true;
  }
  if (charm?.only) {
    say(e, c, 'note', `${charm.feature ? s.name : charm.item} ${charmReady(c, s.name) ? `only casts ${s.name} at level ${s.level}` : charm.feature ? 'needs a rest' : 'is spent until the party is home again'}.`);
    return false;
  }
  if (!spendSlot(c, castAt)) {
    say(e, c, 'note', `${c.name} has no level ${castAt} slot.`);
    return false;
  }
  return true;
}

/** What altering it costs, once it is cast at all, and what that means for the rest of the turn. */
function alteredNow(e           , c           , s           )            {
  for (const line of payAlters(c, s, 'now', e.turn)) say(e, c, 'note', line);
  if (leveled(c, s)) e.turn.leveled = true;
  if (s.altered?.by.some(x => x.quick)) e.turn.hastened = true;
  const a = s.altered, n = a?.hitDice ?? 0;
  if (!n) return s;
  // The average of them was in the sums; now they are rolled.
  const rolled = rollDamage(e.rng, { count: n, die: c.hitDice .die, bonus: 0 }).total;
  c.hitDice .spent += n;
  say(e, c, 'note', `  ${n === 1 ? 'One Hit Die' : `${n} Hit Dice`}: ${rolled} more damage (${c.hitDice .total - c.hitDice .spent} left).`);
  return { ...s, altered: { ...a , hitDice: 0, adds: a .adds  - Math.floor(n * (c.hitDice .die + 1) / 2) + rolled } };
}

/**
 * Shield, as a reaction (D54, and D75 for the Ask/Auto/Off policy hook).
 *
 * Offered only when the attack would otherwise land, and taken only when the +5
 * actually turns it into a miss -- so a slot is never spent on an attack that
 * was going to miss anyway, or on one that connects regardless. Under Auto
 * (today's behaviour, and what happens with no policy installed at all) that
 * rule is also why this needs no prompt: there is no interesting choice in it,
 * only bookkeeping, and the engine can do bookkeeping. Under Ask, a party
 * reactor's own policy gets a say -- always strictly after this same gate, so
 * a player is never asked about a Shield that would not have mattered anyway.
 *
 * Returns the AC granted, or 0.
 */
export function shieldReaction(
  e           , attacker           , target           , attackRoll            , targetAc        ,
  profile                ,
)         {
  if (!knows(target, 'Shield') || mute(target, spellData('Shield')) || tooWild(target, spellData('Shield'))) return 0;
  if (e.reactionsUsed.has(target.id) || givesAny(target, 'noReactions')) return 0;
  if (!C.canAct(target)) return 0;               // no reactions while incapacitated
  // Would the +5 change anything? If not, keep the slot.
  if (attackRoll.total >= targetAc + 5) return 0;

  const slot = lowestSlotFor(target, 1);
  if (slot === null) return 0;
  const slotsBefore = slotsRemaining(target)[slot - 1] ?? 0;

  // Enemy reactions stay AI-decided, always (the owner's decision) -- only a
  // PARTY reactor's Shield ever goes through the policy hook.
  if (target.side === 'party') {
    const decision = consultReactionPolicy(e.reactionPolicy, {
      kind: 'shield',
      reactorId: target.id, reactorName: target.name,
      sourceId: attacker.id, sourceName: attacker.name,
      attackRoll: attackRoll.total, ac: targetAc,
      slotLevel: slot, slotsLeft: slotsBefore,
      expectedDamage: profile ? expectedDamageOf(profile) : undefined,
    });
    if (decision === 'decline') return 0;
  }

  if (!spendSlot(target, slot)) return 0;
  const slotsAfter = slotsBefore - 1;

  e.reactionsUsed.add(target.id);
  // The +5 lasts until the start of the caster's next turn, not just against
  // the attack that triggered it (turns.ts removes it). The triggering attack
  // gets its +5 from the return value below, because its AC was already
  // computed before this boon existed, so nothing is counted twice.
  target.boons = [...(target.boons ?? []), { spell: 'Shield', source: target.id, flat: 5, appliesTo: ['ac'] }];
  // The roll is in the line on purpose: it is what makes the "only when it
  // matters" rule checkable from the log rather than only assertable in prose.
  say(e, target, 'note',
    `  ${target.name} casts Shield: the attack rolled ${attackRoll.total} against AC ${targetAc}, `
    + `which becomes ${targetAc + 5} until their next turn. It misses. Level ${slot} slots ${slotsBefore} → ${slotsAfter}.`,
    // Structured, so the view's reaction notice (stage 4) never has to parse
    // the sentence above -- it reads the roll, the AC and the slot count off
    // `detail` directly (D12).
    { detail: { shield: true, roll: attackRoll.total, ac: targetAc, slotLevel: slot, slotsBefore, slotsAfter } });
  setOff(e, target, 'cast', { other: attacker, slot, school: 'Abjuration' });
  return 5;
}

/**
 * Counterspell, as a reaction (D54).
 *
 * The 2024 rule: the caster of the original spell makes a Constitution save
 * against the counterspeller's spell save DC, and on a failure the spell simply
 * does not happen. Called before a slot is spent on the spell being countered,
 * so a countered cast still costs its caster the slot -- which is correct, and
 * is the whole reason Counterspell is worth a slot of its own.
 *
 * Cantrips are left alone: spending a level 3 slot to stop a Fire Bolt is a
 * trade nobody wants, and the AI would do it every round.
 */
function counterspellReaction(e           , caster           , s           )          {
  if (s.level < 1) return false;

  for (const foe of living(e).filter(x => x.side !== caster.side)) {
    if (e.reactionsUsed.has(foe.id) || givesAny(foe, 'noReactions')) continue;
    if (!knows(foe, 'Counterspell') || !C.canAct(foe) || mute(foe, spellData('Counterspell')) || tooWild(foe, spellData('Counterspell'))) continue;
    if (!caster.position || !foe.position) continue;
    if (distance(caster.position, foe.position) > 60) continue;
    if (!bodySees(e.map, foe        , caster        , e.objects) || unseenBy(foe, caster)) continue;

    const slot = lowestSlotFor(foe, 3);
    if (slot === null) continue;

    // Enemy reactions stay AI-decided, always -- only a PARTY reactor's
    // Counterspell goes through the policy hook (D75). A decline tries the
    // next eligible reactor, exactly as running out of slots already did.
    if (foe.side === 'party') {
      const decision = consultReactionPolicy(e.reactionPolicy, {
        kind: 'counterspell',
        reactorId: foe.id, reactorName: foe.name,
        sourceId: caster.id, sourceName: caster.name,
        spell: s.name, spellLevel: s.level,
        slotLevel: slot, slotsLeft: slotsRemaining(foe)[slot - 1] ?? 0,
      });
      if (decision === 'decline') continue;
    }

    const thrifty = Boolean(foe.traits?.some(t => t.unweaves));
    if (!spendSlot(foe, slot)) continue;

    e.reactionsUsed.add(foe.id);
    const dc = charmOf(foe, 'Counterspell')?.only ? foe.spellSaveDc ?? 10 : numbersFor(foe, 'Counterspell').dc;
    const save = rollSave(e.rng, caster, 'con', dc);
    say(e, foe, 'note',
      `  ${foe.name} counters ${s.name}: ${caster.name} rolls ${save.roll.total} against DC ${dc}`
      + (save.success ? ' and holds the spell together.' : ' and the spell fails.'),
      // Structured for the same reason Shield's line is (stage 4): the view's
      // reaction notice reads `detail` rather than re-parsing this sentence.
      { roll: save.roll, detail: {
        counterspell: true, spell: s.name, dc, countered: !save.success,
        casterId: caster.id, casterName: caster.name,
      } });
    if (!save.success) { setOff(e, foe, 'foeFails', { other: caster, used: 'Counterspell' }); return true; }
    if (thrifty && foe.slotsUsed?.[slot - 1]) { foe.slotsUsed[slot - 1]--; say(e, foe, 'note', `  The level ${slot} slot is not spent.`); }
    return false;                    // the reaction is spent either way
  }
  return false;
}

/** What Lesser Restoration can lift, in the order it prefers to lift them. */
const RESTORABLE = ['paralyzed', 'poisoned', 'blinded', 'deafened']         ;


export function doCast(e           , c           , intent                                   )       {
  const from = c.position, was = e.log.length, had = c.triggers?.some(t => t.on === 'spends') ? pools(c) : null;
  castNow(e, c, intent);
  if (had) for (const [pool, left] of pools(c)) if (left < had.get(pool) ) setOff(e, c, 'spends', { used: pool });
  // Said to be used or cast, so it was: what hangs on it follows (D133).
  if (c.triggers?.some(t => t.on === 'used') && e.log.slice(was).some(l => l.text.startsWith(`${c.name} uses ${intent.spell}`) || l.text.startsWith(`${c.name} casts ${intent.spell}`) || (intent.spell === 'Wild Shape' && l.text.trim().startsWith(`${c.name} takes the shape`)))) {
    setOff(e, c, 'used', { used: intent.spell, from, other: enemyOf(e, c, intent.targetId ?? intent.targetIds?.[0] ?? '') });
  }
}

/** The action a spell takes, or one attack of it. */
function actFor(e           , c           , s           , cost        )       {
  if (!weaves(e, c, s, cost)) { e.turn.actionUsed = true; return; }
  giveUpAttack(e, c);
  e.turn.wove = true;
}

/** Points somebody has in each pool they spend from. */
const pools = (c           )                      => new Map(Object.values(c.charms ?? {}).flatMap(x => (x.pool ? [[x.pool, x.left ?? 0]                    ] : [])));

function castNow(e           , c           , intent                                   )       {
  let s;
  try { s = spellData(intent.spell); } catch {
    say(e, c, 'note', `${c.name} does not know ${intent.spell}.`);
    return;
  }
  if (intent.alter?.length) {
    const as = alterSpell(c, s, intent.alter, e.turn, living(e).filter(t => t.side !== c.side));
    if ('problem' in as) { say(e, c, 'note', `${as.problem}.`); return; }
    s = as.s;
  }
  const quiet = s.art ? undefined : hushed(c, s);
  if (quiet && s.components) s = { ...s, components: { ...s.components, verbal: false, ...(quiet.still ? { somatic: false } : {}) } };

  // Read once, so the gate below and the charge further down cannot disagree
  // (D12): a bonus-cost spell is refused only once the *bonus* action is
  // gone, not merely because the action is -- the bug that used to block
  // Misty Step, Shield of Faith and Lesser Restoration alike whenever the
  // action had already gone on an attack.
  const cost = costFor(c, s, e.turn);
  // An item that only works on its wearer works on them, whoever was picked (D102).
  const charm = charmOf(c, s.name);
  if (charm?.only && charm.self) intent = { ...intent, targetId: c.id, ...(intent.targetIds ? { targetIds: [c.id] } : {}) };
  if (cost === 'reaction') {
    say(e, c, 'note',
      `${s.name} is a reaction: the engine casts it on its own, when it matters, never from a player's turn.`);
    return;
  }
  if (s.intercedes && e.turn.actionUsed) { say(e, c, 'note', `${c.name} has already acted.`); return; }
  if (s.only && !living(e).some(t => t.side !== c.side && t.position && touches(s, t) && creatureDistance(c, t, e.map) <= (areaOf(s)?.size ?? s.range ?? 30))) {
    say(e, c, 'note', `There is no ${s.only} near enough for ${s.name}.`);
    return;
  }
  const full = rechargeProblem(c, s);
  if (full) { say(e, c, 'note', `${c.name} cannot use ${s.name}: ${full}.`); return; }
  if (s.surges && (!e.turn.actionUsed || e.turn.attacksRemaining > 0)) {
    say(e, c, 'note', `${c.name} still has ${e.turn.attacksRemaining > 0 ? 'an attack' : 'an action'} to use first.`);
    return;
  }
  if (cost !== 'free' && (cost === 'bonus' ? e.turn.bonusUsed : e.turn.actionUsed && !weaves(e, c, s, cost))) {
    say(e, c, 'note',
      cost === 'bonus' ? `${c.name} has already used a bonus action this turn.` : `${c.name} has already acted.`);
    return;
  }

  // `auto` marks spells with a save, attack or damage roll, which is not the
  // same as the engine having something to do with them: a Slow has a saving
  // throw and no consequence this build can attach to it. Refuse before the
  // slot is spent, and say so (D9) rather than rolling a save that decides
  // nothing.
  if (mute(c, s) && !movesOn(c, s.name)) { say(e, c, 'note', `${c.name} cannot cast ${s.name}: no sound can be made in the Silence.`); return; }
  // Putting a mark on somebody else is no casting: a beast may do it too.
  const barred = (movesOn(c, s.name) ? null : tooWild(c, s)) ?? stateProblem(c, s.name) ?? (s.of && !charmOf(c, s.name) ? `${s.of} has ended` : notYet(s, e.turn, c) ?? tooFast(c, s, e.turn));
  if (barred) { say(e, c, 'note', `${c.name} cannot ${s.art ? 'use' : 'cast'} ${s.name}: ${barred}.`); return; }
  if (keepsUp(c, s.name)) { e.turn.bonusUsed = true; keepUp(e, c, s.name); return; }

  if (s.bySlot || s.makes) {
    const said = tradeSlot(c, s, intent.castAt);
    if (said && cost === 'bonus') e.turn.bonusUsed = true;
    say(e, c, 'note', said ? `${c.name} uses ${s.name}.` : `${c.name} cannot do that with ${s.name}.`);
    if (said) say(e, c, 'note', said);
    return;
  }

  if (s.shapes) {
    const form = s.shapes === 'own' ? null : intent.word ?? usualShape(e, c), no = s.shapes === 'own' ? (c.shape ? null : 'that is what they are') : form ? shapeProblem(e, c, form) : 'no room for any of their shapes here';
    if (no) { say(e, c, 'note', `${c.name} cannot use ${s.name}: ${no}.`); return; }
    if (!payForSpell(e, c, s, s.level)) return;
    if (cost === 'bonus') e.turn.bonusUsed = true; else if (cost !== 'free') e.turn.actionUsed = true;
    if (form) takeShape(e, c, form); else leaveShape(e, c);
    return;
  }

  // Spells with no roll, no save and no damage that the engine implements
  // anyway (D54). Handled before the resolvable check, which is about reading
  // numbers off a stat block and has nothing to say about these.
  const veils = s.art || s.of || movesOn(c, s.name) ? [] : (c.boons ?? []).filter(b => b.breaks), slotsLeft = slotsRemaining(c).join();
  if (isScripted(s)) {
    const before = slotsRemaining(c);
    castScripted(e, c, charm?.loose && charmReady(c, s.name) && (intent.castAt ?? s.level) === s.level ? { ...s, concentration: false } : s, intent);
    const spent = slotsRemaining(c).findIndex((n, i) => n < before[i]);
    if (spent >= 0 && !s.art) setOff(e, c, 'cast', { slot: spent + 1, school: s.school });
    // Only if it was cast, and not told no.
    if (e.turn.actionUsed || e.turn.bonusUsed || slotsRemaining(c).join() !== slotsLeft) showSelf(e, c, veils);
    return;
  }
  if (ruleOf(s.name)?.teleports) {
    const { why } = teleportProblem(e, c, s, intent.at, intent.with);
    if (why) { say(e, c, 'note', why); return; }
  }
  if (ruleOf(s.name)?.calls) {
    const { why } = callProblem(e, c, s.name, s.range, intent.at, intent.word);
    if (why) { say(e, c, 'note', why); return; }
  }
  if (ruleOf(s.name)?.wall) {
    const { why } = wallPlan(e, c, s, intent);
    if (why) { say(e, c, 'note', why); return; }
  }

  if (!hasResolvableEffect(s, c)) {
    say(e, c, 'unimplemented',
      `${c.name} would cast ${s.name}, but this build cannot resolve it. `
      + 'Nothing happens, and the slot is not spent.');
    return;
  }

  const paidAt = intent.castAt ?? castLevelFor(c, s);
  if (paidAt === null) { say(e, c, 'note', `${c.name} has no slot for ${s.name}.`); return; }
  const castAt = Math.min(9, paidAt + (s.altered?.lifts ?? 0));
  // Paid for by what they have of their own, it may go by other rules than with a slot.
  if (charm && charmReady(c, s.name) && paidAt === s.level && !c.spellUses && !givenTo(c, s)) {
    if (charm.loose) s = { ...s, concentration: false, duration: '1 minute' };
    if (charm.firm || charm.halves) s = { ...s, ...(charm.firm ? { firm: true          } : {}), ...(charm.halves ? { halves: true          } : {}) };
  }

  const words = ruleOf(s.name)?.words;
  if (words) {
    const word = intent.word ?? Object.keys(words)[0];
    if (!words[word]) { say(e, c, 'note', `${s.name} has no word "${word}".`); return; }
    s = { ...s, word };
  }

  // Aimed at a powder keg or a rope (D120): told no before anything is spent.
  for (const id of intent.targetIds ?? [intent.targetId]) {
    const obj = thingById(e, id), problem = obj && thingSpellProblem(e, c, s, castAt, obj);
    if (problem) { say(e, c, 'note', `${c.name} cannot cast ${s.name} at the ${obj .name}: ${problem}.`); return; }
    if (id && !obj && e.objects.some(o => o.id === id)) { say(e, c, 'note', `${s.name} would do nothing there.`); return; }
  }

  // Multi-target casts (Bless and 17 others, D-multi-target) are validated
  // before anything is spent: an over-count is refused outright rather than
  // silently clamped, so a client bug that asks for too many says so instead
  // of quietly dropping a choice the player made.
  if (intent.targetIds) {
    const problem = validateSpellTargets(e, c, s, castAt, intent.targetIds);
    if (problem) { say(e, c, 'note', problem); return; }
  }

  // An area spell's aim point has to obey the spell's own range and line of
  // sight, the same as a single-target cast already does above (D30's "spell
  // range is still not enforced" gap, closed here). Checked before anything
  // is spent. Self-centred auras and directional cones/lines have nothing to
  // check -- the caster's own position is the origin either way, never the
  // clicked point.
  const area = areaOf(s);
  if (area && !isSelfCentred(s) && area.shape !== 'cone' && area.shape !== 'line' && c.position) {
    const at = intent.at ?? (intent.targetId ? sightCell(byId(e, intent.targetId)) : sightCell(c));
    const problem = areaRangeProblem(e, c, s, at);
    if (problem) { say(e, c, 'note', problem); return; }
  }

  // "A creature you can see" is not somebody on the far side of a cloud. A spell that rolls to hit may still try.
  if (!area && !s.attackRoll) {
    const unseen = (intent.targetIds ?? [intent.targetId]).filter(id => id && !thingById(e, id)).map(id => byId(e, id )).find(t => t.side !== c.side && smokeBetween(e, c, t));
    if (unseen) { say(e, c, 'note', `${c.name} cannot see ${unseen.name}: ${smokeBetween(e, c, unseen)} in the way.`); return; }
  }

  const refused = effectProblem(e, c, s, intent);
  if (refused) { say(e, c, 'note', refused); return; }
  if (intent.still) s = { ...s, still: true };
  const care = careFor(e, c, s, intent);
  if (typeof care === 'string') { say(e, c, 'note', care); return; }
  if (care) s = { ...s, care };

  // No enemy out of reach, or behind something solid: it would cost the slot for nothing.
  if (!area) {
    const touching = Boolean(ruleOf(s.name)?.follows) && /^\s*touch/i.test(s.rangeText ?? '');
    const far = (intent.targetIds ?? [intent.targetId]).flatMap(id => e.combatants.filter(x => x.id === id))
      .find(t => (touching || t.side !== c.side) && creatureTargetProblem(e, c, s, t));
    if (far) { say(e, c, 'note', `${s.name} cannot reach ${far.name}: ${creatureTargetProblem(e, c, s, far)}.`); return; }
  }

  // Not cast again: the mark goes from whoever fell to the next one.
  if (movesOn(c, s.name)) { e.turn.bonusUsed = true; moveMark(e, c, s, byId(e, intent.targetId ?? intent.targetIds [0])); return; }

  if (s.strikeOf && !payStrike(e, c, s.strikeOf)) return;
  const slots = c.slotsUsed?.[paidAt - 1] ?? 0;
  if (!payForSpell(e, c, s, paidAt)) return;
  s = alteredNow(e, c, s);
  const slot = s.level > 0 && (c.slotsUsed?.[paidAt - 1] ?? 0) > slots ? paidAt : undefined;
  const boost = slot && c.traits?.find(t => t.boosts && s.classes.includes(t.boosts.list) && holds(c, t) && !e.turn.fired?.includes(`boost/${t.name}`));
  if (boost && (isHealing(s) || dealsItsOwnDamage(s))) {
    s = { ...s, boost: e.rng.roll(boost.boosts .die) };
    e.turn.fired = [...(e.turn.fired ?? []), `boost/${boost.name}`];
    say(e, c, 'note', `  ${boost.name}: ${s.boost} more.`);
  }

  if (s.components?.verbal && !s.art && !charmOf(c, s.name)?.only) giveAway(e, c, 'a spell is said out loud');
  if (cost === 'bonus') e.turn.bonusUsed = true;
  else if (cost !== 'free') actFor(e, c, s, cost);
  else if (s.of || s.once) e.turn.fired = [...(e.turn.fired ?? []), `again/${s.name}`];

  dropWard(c);
  // The slot is already gone: a countered spell still costs its caster (D54).
  // Nobody counters what they neither hear nor see (Subtle Spell).
  const plain = (s.altered?.silent || quiet) && !(s.components?.verbal || s.components?.somatic || s.components?.material);
  if (!s.art && !plain && counterspellReaction(e, c, s)) return;
  // Slowed hands fumble the gestures now and then.
  const clumsy = s.components?.somatic && !s.art ? c.boons?.find(b => b.gives?.fumbles) : undefined;
  if (clumsy && e.rng.roll(20) <= clumsy.gives .fumbles  * 20) {
    say(e, c, 'note', `${c.name} is too slow with the gestures (${clumsy.spell}): ${s.name} fails.`);
    return;
  }
  const upcast = castAt > s.level ? ` at level ${castAt}` : '';
  say(e, c, 'attack', `${c.name} ${s.art ? 'uses' : 'casts'} ${s.name}${upcast}.`);
  if (s.intercedes) {
    c.interceding = true;
    say(e, c, 'note', `  Any Cleric spell of level 5 or lower is ${c.name}'s to cast this turn, without a slot.`);
    return;
  }
  if (s.check) {
    const { ability, skill, dc, die } = s.check, r = checkRoll(e, c, ability, skill), more = die ? e.rng.roll(die) : 0;
    const total = r.total + more, made = total >= dc;
    say(e, c, 'note', `  ${c.name} rolls ${total} for ${skill[0].toUpperCase()}${skill.slice(1)} against DC ${dc}${made ? '' : ', and it is not enough'}.`, { roll: r, detail: { target: c.id } });
    if (!made) return;
  }
  if (s.recharges) {
    // The lowest slot they have goes: nothing is gained by giving a higher one.
    const level = lowestSlotFor(c, s.leastSlot ?? 1) , pool = Object.values(c.charms ?? {}).find(x => x.pool === s.recharges) ;
    const back = Math.min((s.perLevel ?? 0) * level || 1, pool.uses  - pool.left );
    spendSlot(c, level);
    spendCharm(c, pool, -back);
    say(e, c, 'note', `  A level ${level} slot gives back ${s.perLevel ? back : 'one use'} of ${s.recharges}: ${pool.left} left.`);
    return;
  }
  if (s.surges) {
    e.turn.actionUsed = false;
    delete e.turn.wove;
    e.turn.attacksRemaining = 0;
    say(e, c, 'note', `  ${c.name} can take another action this turn.`);
    return;
  }
  if (s.swings) {
    e.turn.attacksRemaining += s.swings;
    if (s.offhand) e.turn.offhand = e.turn.light;
    say(e, c, 'note', `  ${c.name} can attack ${s.swings === 1 ? 'once' : `${s.swings} times`} more.`);
    if (s.acts) playActs(e, c, s);
    if (s.brought) alsoLeaves(e, c, s, castAt);
    return;
  }
  if (s.acts) {
    playActs(e, c, s);
    if (s.brought) alsoLeaves(e, c, s, castAt);
    return;
  }
  if (s.preserves) {
    for (const { target, amount } of preserveLife(e, c)) {
      const was = target.hp, gained = heal(e, target, amount);
      say(e, c, 'damage', `  ${target.name} regains ${gained} hit points. ${target.name}: ${target.hp}/${target.maxHp}.`, { detail: { target: target.id, healed: gained } });
      healingDone(e, c, target, gained, was);
    }
    return;
  }

  const at = intent.targetId ?? intent.targetIds?.[0], on = e.combatants.find(x => x.id === at);
  // Where it is cast is where its target stands now, whatever becomes of them.
  const spot = intent.at ?? (on?.position ? sightCell(on) : undefined);
  carryOutCast(e, c, s, castAt, intent, slot);
  showSelf(e, c, veils);
  for (const line of payAlters(c, s, 'after')) say(e, c, 'note', line);
  const later = ruleOf(s.name)?.again;
  if (later && !effectOf(s.name)) lend(e, c, s, castAt, { ...(later.from && spot ? { at: spot } : {}), ...(later.same && at ? { on: at } : {}) });
  if (c.features?.shifts && charmOf(c, s.name)?.feature && isHealing(s)) {
    stride(e, c, 'finds their feet');
  }
  if (!s.art) setOff(e, c, s.level > 0 ? 'cast' : 'cantrip', { other: at ? enemyOf(e, c, at) : undefined, slot, school: s.school });
}

/** Somebody on the other side, by id: what a spell sets off is never set off on a friend. */
const enemyOf = (e           , c           , id        )                        => e.combatants.find(x => x.id === id && x.side !== c.side);

/** Who Preserve Life would heal just now, and by how much: the worst off first, nobody past half (D112). */
export function preserveLife(e           , c           )                                          {
  let pool = 5 * (c.level ?? 1);
  const out                                          = [];
  const hurt = e.combatants
    .filter(t => t.side === c.side && t.position && !beyondHelp(t) && t.hp < Math.floor(t.maxHp / 2) && creatureDistance(c, t, e.map) <= 30)
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  for (const target of hurt) {
    const amount = Math.min(pool, Math.floor(target.maxHp / 2) - target.hp);
    if (amount > 0) { out.push({ target, amount }); pool -= amount; }
  }
  return out;
}

/** Without the friends an Evoker shapes their spell around: one, and one more for each level of it (D112). */
export function unsculpted(c           , s           , castAt        , caught             )              {
  if (s.only) return caught.filter(t => touches(s, t));
  if (!c.features?.sculpts || s.art || s.school !== 'Evocation') return caught;
  let spare = 1 + castAt;
  return caught.filter(t => t.side !== c.side || spare-- <= 0);
}

/** What a pack's power leaves on whoever used it, on top of a step, an act or a swing. */
function alsoLeaves(e           , c           , s           , castAt        )       {
  const fx = ruleOf(s.name);
  if (fx?.to === 'self' && (fx.gives || fx.temp || fx.hides || fx.held || fx.lifts)) castEffect(e, c, s, castAt, { type: 'cast', spell: s.name, targetId: c.id }                                     );
}

/** A power something else sets off (triggers.ts): nothing is paid, and nobody is asked. */
export function playPower(e           , c           , on           , name        )       {
  let s           ;
  try { s = spellData(name); } catch { return; }
  if ((on.hp <= 0 && !(isHealing(s) && on.side === c.side)) || !on.position) return;
  say(e, c, 'note', `  ${c.name}: ${name}.`, { detail: { target: on.id } });
  carryOutCast(e, c, s, s.level, { type: 'cast', spell: name, targetId: on.id }                                     );
}

/** Dice that heal: a 1 is thrown again by somebody who can (`Trait.mendsOnes`). */
function mending(e           , c           , d                                               )             {
  const r = rollDamage(e.rng, d);
  if (!r.rolls.includes(1) || !c.traits?.some(t => t.mendsOnes && holds(c, t))) return r;
  const rolls = r.rolls.map(n => (n === 1 ? e.rng.roll(d.die) : n));
  return { ...r, rolls, kept: rolls, total: rolls.reduce((a, b) => a + b, 0) + d.bonus };
}

/** The cast itself, once it is paid for and nobody has countered it. What comes of it knows what it came of. */
function carryOutCast(e           , c           , s           , castAt        , intent                                   , slot         )       {
  const outer = e.casting;
  e.casting = { by: c.id, name: s.name, art: Boolean(s.art), level: s.level, school: s.school, lists: s.classes ?? [], ...(slot ? { slot } : {}) };
  try { playOut(e, c, s, castAt, intent); } finally { if (outer) e.casting = outer; else delete e.casting; }
}

function playOut(e           , c           , s           , castAt        , intent                                   )       {
  const area = areaOf(s);

  // One of several, by the dice. What is for somebody else goes to whoever it was aimed at, or the nearest enemy.
  if (s.draws) {
    const name = s.draws[e.rng.roll(s.draws.length) - 1], it = spellData(name);
    const named = e.combatants.find(x => x.id === (intent.targetId ?? intent.targetIds?.[0]));
    const nearest = living(e).filter(x => x.side !== c.side && x.position).sort((a, b) => creatureDistance(c, a, e.map) - creatureDistance(c, b, e.map))[0];
    const friendly = isHealing(it) || ['ally', 'self'].includes(ruleOf(name)?.to ?? '');
    const on = !it.range ? c : friendly ? (named?.side === c.side ? named : c) : named && named.side !== c.side ? named : nearest;
    if (on && creatureDistance(c, on, e.map) <= Math.max(it.range ?? 0, 5)) playPower(e, c, on, name);
    else say(e, c, 'note', `  ${name}, and nobody is near enough for it.`);
    return;
  }

  // Concentration replaces whatever was already running (§8.5).
  if (s.concentration) {
    const previous = breakConcentration(c);
    if (previous) { dropConcentrationEffects(e, c, previous); say(e, c, 'note', `  ${c.name} stops concentrating on ${previous}.`); }
    c.concentration = { spell: s.name, school: s.school, targets: [], ...(s.altered?.steady ? { steady: true          } : {}), ...(s.firm ? { firm: true          } : {}) };
  }

  if (ruleOf(s.name)?.teleports) {
    teleport(e, c, s, intent.at , intent.with);
    if (s.brought) alsoLeaves(e, c, s, castAt);
    return;
  }
  if (s.bids) { tell(e, c); return; }
  const calls = calledBy(s.name, s.word);
  if (calls) { callUp(e, c, s.name, calls, s.art ? c.level ?? 1 : castAt, intent.at , s.halves); return; }
  if (ruleOf(s.name)?.wall) { raiseWall(e, c, s, castAt, intent); return; }
  if (effectOf(s.name)) {
    castEffect(e, c, s, castAt, intent);
    const other = s.swaps && s.brought ? e.combatants.find(x => x.id === intent.targetId && x.hp > 0 && x.position && x.id !== c.id) : undefined;
    if (other) moveAbout(e, c, s, [other]);
    return;
  }
  if (s.moves && area) { moveThing(e, c, s, intent.at ?? sightCell(byId(e, intent.targetId ))); return; }

  // A spell that only marks the ground does nothing to anybody as it is cast.
  if (area && ruleOf(s.name)?.zone) {
    const origin = isSelfCentred(s) ? sightCell(c) : intent.at ?? (intent.targetId ? sightCell(byId(e, intent.targetId)) : sightCell(c));
    const cells = zoneCells(e, s, areaCells(e.map, area, origin, origin));
    e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells, at: origin, casterId: c.id };
    say(e, c, 'note', `  It covers ${cells.length} squares.`, { detail: { areaCells: cells, at: origin } });
    s = markTargets(c, s, creaturesIn(e.map, cells, living(e)));
    placeZone(e, c, s, cells, origin, castAt);
    return;
  }

  if (area) {
    // An Emanation surrounds the caster; anything the player clicked is ignored.
    const origin = isSelfCentred(s)
      ? sightCell(c)
      : (intent.at ?? (intent.targetId ? sightCell(byId(e, intent.targetId)) : sightCell(c)));
    const facing = area.shape === 'cone' || area.shape === 'line' ? origin : origin;
    const cells = areaCells(e.map, area, area.shape === 'cone' || area.shape === 'line'
      ? sightCell(c) : origin, facing);
    // An aura spares its caster's own side. Spirit Guardians says "you can
    // designate creatures to be unaffected by it", and nobody designates their
    // own party into the blades. A thrown area like a Fireball is different:
    // friendly fire there is real, and the AI already weighs it.
    const caught = isHealing(s) ? healedInArea(e, c, cells, targetCountFor(s, castAt), intent.targetIds)
      : unsculpted(c, s, castAt, creaturesIn(e.map, cells, living(e))
        .filter(t => t.id !== c.id)
        .filter(t => (!isSelfCentred(s) && !s.mends) || t.side !== c.side));
    s = markTargets(c, s, caught);
    e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells, at: origin, casterId: c.id };
    say(e, c, 'note', `  It covers ${cells.length} squares.`, { detail: { areaCells: cells, at: origin } });
    resolveSpellOnTargets(e, c, s, castAt, caught, origin);
    if (s.mends) for (const t of healedInArea(e, c, cells, 1, intent.targetIds)) {
      const was = t.hp, roll = rollDamage(e.rng, plainDice(damageOf(s, castAt, c))[0]), gained = heal(e, t, roll.total);
      say(e, c, 'damage', `  ${t.name} regains ${gained} hit points. ${t.name}: ${t.hp}/${t.maxHp}.`, { roll, detail: { target: t.id, healed: gained } });
      healingDone(e, c, t, gained, was, damageOf(s, castAt, c)[0].die);
    }
    if (dealsItsOwnDamage(s) && !s.mends) batterObjects(e, c, cells, plainDice(damageOf(s, castAt, c)));
    // A bolt or a beam is over at once, though the spell goes on; so is what only gets into their heads.
    const zone = ruleOf(s.name)?.again || ruleOf(s.name)?.gives?.order ? null : placeZone(e, c, s, cells, origin, castAt);
    // Everyone caught by the casting has had their save for this turn already.
    if (zone) for (const t of caught) zone.lastSaved[t.id] = turnStamp(e);
    return;
  }

  if (isHealing(s) || boonFor(s, c)) {
    // Default to whoever most needs it, so a one-click cast is still sensible.
    const count = targetCountFor(s, castAt, c);
    const chosen = intent.targetIds?.length
      ? intent.targetIds.map(id => byId(e, id))
      : intent.targetId
        ? [byId(e, intent.targetId)]
        : e.combatants
            .filter(t => t.side === c.side && !beyondHelp(t) && t.hp < t.maxHp)
            .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
            .slice(0, count);
    resolveSpellOnTargets(e, c, s, castAt, chosen.length ? chosen : [c]);
    return;
  }

  // A single-target save or attack spell that can still pick more than one
  // creature at a higher slot (Hold Monster, Charm Person and the rest of the
  // "one additional creature" family) -- the same multi-target path as the
  // boon branch above, just without a default: each one has to be named.
  const ids = intent.targetIds?.length ? intent.targetIds : [intent.targetId ?? c.id];
  const things = ids.map(id => thingById(e, id)).filter(o => o !== undefined);
  const targets = ids.filter(id => !thingById(e, id)).map(id => byId(e, id));
  // Beams that nobody else was named for all go into the thing.
  for (const obj of things) for (let n = Math.max(1, targets.length ? 1 : beamsOf(s, castAt, c.level)); n > 0; n--) castAtThing(e, c, s, castAt, obj);
  if (!targets.length) return;
  // A friend steps across without a fight.
  if (s.swaps && targets[0]?.side === c.side) { moveAbout(e, c, s, targets); return; }
  resolveSpellOnTargets(e, c, s, castAt, targets);
}

/**
 * Who an area of healing heals: "choose up to six creatures" in it (D97). That
 * is the caster's own side, the caster and the fallen included -- the ones
 * named, or else the worst off.
 */
export function healedInArea(
  e           , c           , cells          , count        , ids           ,
)              {
  const inside = new Set(cells);
  return e.combatants
    .filter(t => t.side === c.side && !beyondHelp(t) && t.hp < t.maxHp && t.position
      && (!ids?.length || ids.includes(t.id))
      && occupiedCells(e.map, t.position, t.footprint).some(i => inside.has(i)))
    .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))
    .slice(0, count);
}

/**
 * Whether a multi-target cast is legal: no more targets than this cast level
 * allows, each alive, on the side the spell requires, and (when the spell has
 * a finite range) within it. Returns why it is refused, or null when it is
 * fine. Checked before `payForSpell`, so an illegal request costs nothing.
 */
function validateSpellTargets(
  e           , c           , s           , castAt        , ids          ,
)                {
  const max = targetCountFor(s, castAt, c);
  if (ids.length > max) {
    return `${s.name} can affect at most ${max} creature${max === 1 ? '' : 's'} at this level.`;
  }
  const need = needsTargetFor(s, c);
  for (const id of ids) {
    if (thingById(e, id)) continue;
    const t = e.combatants.find(x => x.id === id);
    // Unconscious (hp 0, not yet dead) is a legal target -- that is exactly
    // who a healing spell exists to pick.
    if (!t || beyondHelp(t)) return `${s.name} needs a living target.`;
    if (need === 'ally' && t.side !== c.side) return `${s.name} can only target an ally.`;
    if (need === 'creature' && t.side === c.side) return `${s.name} cannot target an ally.`;
    if (s.range != null && s.range > 0 && t.id !== c.id) {
      const d = creatureDistance(c, t, e.map);
      if (d > rangeFor(s, c) ) return `${t.name} is out of range: ${d} ft, range ${rangeFor(s, c)} ft.`;
    }
  }
  return null;
}

/**
 * Why one creature cannot be picked for a spell cast at creatures: too far
 * away, or out of sight. Null when it can. What the board says over somebody
 * before anything is spent (D105), measured as the checks around it measure.
 */
export function creatureTargetProblem(e           , c           , s           , t           )                {
  if (!c.position || !t.position || t.id === c.id) return null;
  if (s.only && !touches(s, t)) return `not ${/^[aeiou]/.test(s.only) ? 'an' : 'a'} ${s.only}`;
  const own = pickProblem(e, c, s, t);
  if (own !== undefined) return own;
  // The book's Touch is stored as a range of 0, which everywhere else means "nothing to measure".
  const reach = /^\s*touch/i.test(s.rangeText ?? '') ? 5 : rangeFor(s, c);
  const d = creatureDistance(c, t, e.map);
  if (reach != null && reach > 0 && d > reach) return `out of range (${d} ft)`;
  if (!bodySees(e.map, c        , t        , e.objects)) return 'no line of sight';
  // "A creature you can see". A spell that rolls to hit may still try.
  return t.side !== c.side && !s.attackRoll && unseenBy(c, t) ? 'cannot be seen' : null;
}

/**
 * Whether an area spell's aim point is within range and visible (D30's
 * "spell range is still not enforced" gap, closed here as D78).
 *
 * Measured the same way a single-target cast measures a creature above --
 * `groundDistance` from the caster's own footprint, treating the point as a
 * plain 1x1 cell -- rather than a straight point-to-point distance, so this
 * agrees with the view. `scoreSpells` in `sim/ai/policy.ts` asks this very
 * function: the AI must never be able to build a candidate the engine then
 * refuses (D66), and its own copy of the measure did exactly that (D97).
 *
 * Returns a reason to refuse the cast, or null when the aim is fine.
 */
export function areaRangeProblem(e           , c           , s           , at       )                {
  if (!c.position) return null;
  const later = aimProblem(e, c, s, at);
  if (later !== undefined) return later;
  const zone = ruleOf(s.name)?.zone;
  if (zone?.space && !canStand(e.map, at, { ...c, id: s.name, footprint: zone.space                          , speed: { walk: 30 }, band: 0 }, occupancy(e))) {
    return `${s.name} needs an empty space ${zone.space * 5} ft across.`;
  }
  if (zone?.plants && !zoneCells(e, s, areaCells(e.map, areaOf(s) , at, at)).length) return `${s.name} finds no plants there.`;
  if (s.range == null || s.range <= 0) return null;
  const d = groundDistance(e.map, c.position, c.footprint, at, 1);
  if (d > s.range) return `${s.name}'s target point is out of range: ${d} ft, range ${s.rangeText}.`;
  if (!bodySees(e.map, c        , { position: at, footprint: 1 }, e.objects)) return `${s.name} has no line of sight to that point.`;
  return null;
}

/** The squares of an area that the spell marks: only where something grows, for one that works on plants. */
export function zoneCells(e           , s           , cells          )           {
  return ruleOf(s.name)?.zone?.plants ? cells.filter(i => TERRAIN[e.map.cells[i]]?.plant) : cells;
}

/** One spell attack, said in the log. A miss may still do half. */
function spellAttack(
  e           , c           , s           , target           , dice              , fx                         ,
) {
  const profile = spellProfile(s, c, dice), name = castName(s);
  sendStriker(e, c, s, target);
  // A thing strikes from where it stands, and what burns whoever hits from close by does not reach the caster.
  const from = attackerOf(e, c, s, target), opts = attackOptions(e, from, target, profile);
  if (from !== c) delete opts.adjacent;
  const r = resolveAttack(e.rng, c, target, profile, {
    ...opts,
    onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, c, target, attackRoll, targetAc, profile),
  });
  spendMasteryRiders(e, c, target, r.hit);
  if (r.attackRoll.rolls.length) rolledAttack(e, c, target.side !== c.side);
  say(e, c, r.hit ? 'attack' : 'miss',
    r.hit
      ? `  ${name} hits ${target.name}${r.critical ? ' (critical!)' : ''} for ${r.appliedDamage}. ${target.name}: ${r.targetHpAfter}/${target.maxHp}.`
      : `  ${name} misses ${target.name} (${r.attackRoll.total} vs AC ${effectiveAc(target, opts.cover)}).`,
    { roll: r.attackRoll, detail: { target: target.id, damage: r.appliedDamage } });
  if (!r.hit && !r.imaged && dice.length && (fx?.miss === 'half' || (s.level === 0 && c.features?.potent))) {
    const { applied } = applyDamage(target, dice.map(d => ({ amount: Math.floor(rollDamage(e.rng, d).total / 2), type: d.type })), c);
    say(e, c, 'damage', `  It still catches ${target.name} for ${applied}. ${target.name}: ${target.hp}/${target.maxHp}.`, { detail: { target: target.id, damage: applied } });
    if (applied > 0) checkConcentration(e, target, applied, c);
  }
  if (r.appliedDamage > 0) checkConcentration(e, target, r.appliedDamage, c);
  if (fx?.drains && r.appliedDamage > 1) {
    const back = heal(e, c, Math.floor(r.appliedDamage / 2));
    if (back) say(e, c, 'note', `  ${c.name} regains ${back} hit points. ${c.name}: ${c.hp}/${c.maxHp}.`, { detail: { target: c.id, healed: back } });
  }
  if (target.hp <= 0) markDown(e, target, c);
  answerHurt(e, target, c, r.taken ?? 0, rolledHarm(r));
  if (r.hit && target.side !== c.side) {
    const how = { other: target, types: dice.map(d => d.type) };
    setOff(e, c, 'spellHit', how);
    if (r.critical && !s.art) { setOff(e, c, 'spellCrit', how); answers(e, c, 'spellCrit', { told: `${name} lands a critical hit on ${target.name}`, foe: target }); }
  }
  return r;
}

/** Chromatic Orb: two damage dice alike carry it on, as many times as the slot's level, to nobody twice. */
function leap(e           , c           , s           , castAt        , first           , dice              , fx             )       {
  const struck = new Set([first.id]);
  let from = first, r                                        = null;
  // What their own type adds (Elemental Affinity) is for one roll.
  const go = (target           ) => spellAttack(e, c, s, target, typedFor(s, c, dice, target, target === first), fx);
  r = go(first);
  for (let jumps = 0; jumps < castAt; jumps++) {
    const rolled = r.hit ? r.damageRolls[0]?.rolls ?? [] : [];
    if (new Set(rolled).size === rolled.length) return;
    // The one closest to falling, among the other side within 30 feet.
    const next = living(e).filter(t => t.side !== c.side && !struck.has(t.id) && t.position
      && creatureDistance(from, t, e.map) <= 30 && bodySees(e.map, from        , t        , e.objects))
      .sort((a, b) => a.hp - b.hp)[0];
    if (!next) return;
    say(e, c, 'note', `  The orb leaps to ${next.name}.`, { detail: { target: next.id } });
    struck.add(next.id);
    from = next;
    r = go(next);
  }
}

/** Ice Knife: hit or miss, everybody by the target saves or takes it. */
function burst(e           , c           , s           , castAt        , caught             , fx             )       {
  const b = fx.burst , more = (b.perSlot ?? 0) * Math.max(0, castAt - s.level);
  say(e, c, 'note', `  ${s.name} bursts.`);
  saveAndSay(e, c, {
    ability: 'dex', dc: numbersFor(c, s.name).dc, damage: [{ count: b.count + more, die: b.die, bonus: 0, type: b.type }],
    onSuccess: 'none', source: c.id, spell: s.name, ...marksOf(markTargets(c, s, caught)),
  }, caught.filter(t => t.hp > 0), () => 0);
}

/** Whether this one saves at Disadvantage against a spell of theirs, whichever it is (D137). */
export function hardPressed(c           , t           , spell         )          {
  if (!spell || t.side === c.side || !(c.features?.ambushes || t.boons?.some(b => b.gives?.savesCaster))) return false;
  try { if (spellData(spell).art) return false; } catch { return false; }
  return Boolean(c.features?.ambushes && C.has(c, 'invisible')) || Boolean(t.boons?.some(b => b.gives?.savesCaster && b.source === c.id));
}

/** Everybody saves, and each result is said. Returns those who failed and still stand. */
export function saveAndSay(
  e           , c           , effect            , targets             , shelter                          ,
)              {
  const swayed = effect.spell ? c.traits?.find(x => x.sways?.spell === effect.spell && holds(c, x))?.sways?.to : undefined;
  const beaten = swayed ? targets.filter(t => C.find(t, swayed)?.source === c.id).map(t => t.id) : [];
  const failed              = [], tried = targets.filter(t => hardPressed(c, t, effect.spell)).map(t => t.id);
  for (const r of resolveSaveEffect(e.rng, { ...effect, ...(tried.length ? { harderFor: tried } : {}), ...(beaten.length ? { lostOn: beaten } : {}) }, targets, shelter)) {
    const target = byId(e, r.target), rule = effect.spell ? ruleOf(effect.spell) : undefined;
    // An order with no condition of its own is worth refusing all the same.
    const order = !r.save.success && !rule?.condition && (rule?.gives?.order || rule?.words) ? [effect.spell ] : [];
    const saved = legendaryRescue(e, target, order.length ? { ...r, conditionsApplied: [...r.conditionsApplied, ...order] } : r) || r.save.success;
    const bits = [`${target.name} ${saved ? 'succeeds' : 'fails'}`];
    if (r.applied) bits.push(`takes ${r.applied}`);
    if (r.conditionsApplied.length && !saved) bits.push(`is ${r.conditionsApplied.join(' and ')}`);
    say(e, c, saved ? 'miss' : 'damage',
      `  ${bits.join(', ')} (${r.save.spared ? 'spared' : r.save.automatic ? 'auto-fail' : r.save.roll.total} vs DC ${effect.dc}). `
      + `${target.name}: ${target.hp}/${target.maxHp}.`,
      { roll: r.save.automatic ? undefined : r.save.roll, detail: { target: target.id, damage: r.applied } });
    if (r.applied > 0) checkConcentration(e, target, r.applied, c);
    if (target.hp <= 0) markDown(e, target, c);
    else if (!saved) failed.push(target);
    if (target.side !== c.side) feed(e, c, 'forcedSave');
    answerHurt(e, target, c, r.applied, { types: effect.damage?.map(d => d.type) });
    if (!saved) saveFailed(e, target, c, effect.spell);
  }
  return failed;
}

/**
 * Healing restores hit points and, at 0, brings a creature back to consciousness
 * with its death saves cleared (§7.3).
 */

/** What happens to where everyone who failed the save is standing: thrown, hauled in, or swapped with the user. */
function moveAbout(e           , c           , s           , failed             , middle        )       {
  const push = pushOf(s);
  if (push && c.position) {
    // Whoever has furthest to go goes first, so nobody is stopped by a friend who was about to move as well.
    const from = push.from === 'middle' && middle ? middle : c.position;
    const far = (t           )         => Math.max(Math.abs(t.position .x - from.x), Math.abs(t.position .y - from.y));
    for (const t of failed.filter(x => x.position).sort((a, b) => Math.sign(push.feet) * (far(b) - far(a)))) {
      if (tooBig(t)) { say(e, c, 'note', `  ${t.name} is too big to shift.`, { detail: { target: t.id } }); continue; }
      // Standing right on it: thrown away from whoever threw it.
      const { moved, fell } = thrown(e, c, far(t) ? from : c.position, t, push.feet);
      if (moved) {
        say(e, c, 'note', `  ${t.name} is ${push.feet > 0 ? 'thrown' : 'dragged'} ${moved} feet${fell ? ' and over the edge' : ''}.`, { detail: { target: t.id, shoved: moved } });
      }
    }
  }
  if (s.swaps) for (const t of failed.slice(0, 1)) {
    [c.position, t.position] = [t.position, c.position];
    say(e, c, 'note', `  ${c.name} and ${t.name} change places.`, { detail: { target: t.id, swapped: true } });
  }
}

/** Whom a beam is for once the one it was meant for is down: another of those named, or the enemy nearest to falling. */
function nextFor(e           , c           , s           , named             )                        {
  const open = (t           )          => t.hp > 0 && Boolean(t.position) && C.canTarget(c, t) && !creatureTargetProblem(e, c, s, t);
  return named.find(open) ?? living(e).filter(t => t.side !== c.side && open(t) && !C.has(t, 'unconscious')).sort((a, b) => a.hp - b.hp)[0];
}

/** A hit that pushes: Large or smaller, straight away from the caster, and over an edge if there is one. */
function driveBack(e           , c           , t           , feet        , name        )       {
  if (t.hp <= 0 || !t.position || !c.position || tooBig(t)) return;
  const { moved, fell } = thrown(e, c, c.position, t, feet);
  if (moved) say(e, c, 'note', `  ${name}: ${t.name} is driven back ${moved} feet${fell ? ' and over the edge' : ''}.`, { detail: { target: t.id, shoved: moved } });
}

function resolveSpellOnTargets(
  e           , c           , s           , castAt        , targets             , middle        ,
)       {
  if (!targets.length) { say(e, c, 'note', '  It catches nobody.'); return; }
  if (!ruleOf(s.name)?.burst) s = markTargets(c, s, targets);

  // Some spells print damage that only lands under conditions this build does
  // not model -- Web's webs catching fire, Hex's rider on a later attack. The
  // damage is not dealt, and that is said rather than left to be noticed (D9).
  const verdict = spellDamageVerdict(s);
  if (!verdict.own && verdict.kind === 'conditional' && !isHealing(s)) {
    say(e, c, 'unimplemented',
      `  ${s.name} also lists ${s.damage} damage, which this build does not apply: `
      + `"${verdict.sentence}"`);
  }

  // Healing, which the bundle stores in the same field as damage.
  if (isHealing(s)) {
    for (const d of healingFor(s, castAt, c)) {
      for (const [i, target] of targets.entries()) {
        // Tended to, they heal with a Hit Point Die of their own.
        const own = s.medic ? target.hitDice : undefined;
        if (s.medic && !(own && own.spent < own.total)) { say(e, c, 'note', `  ${target.name} has no Hit Dice left.`); continue; }
        if (own) { own.spent++; d.count = 1; d.die = own.die; d.bonus = c.proficiencyBonus; }
        const bonus = d.bonus + (i ? 0 : s.boost ?? 0), roll = mending(e, c, { count: d.count, die: d.die, bonus });
        const fullest = target.hp <= 0 && c.traits?.some(t => t.fullest && holds(c, t));
        const most = fullest || givesAny(target, 'maxHealing') ? d.count * d.die + bonus : roll.total;
        const more = c.features?.lifegiver && !s.art && castAt > 0 ? 2 + castAt : 0;
        const was = target.hp, gained = heal(e, target, most + more);
        say(e, c, 'damage',
          `  ${target.name} regains ${gained} hit points. ${target.name}: ${target.hp}/${target.maxHp}.`,
          { roll, detail: { target: target.id, healed: gained } });
        healingDone(e, c, target, gained, was, d.die);
      }
    }
    if (c.features?.blessed && !s.art && castAt > 0 && c.hp > 0 && targets.some(t => t.id !== c.id)) {
      const back = heal(e, c, 2 + castAt);
      if (back) say(e, c, 'note', `  The healer is healed as well: ${c.name} regains ${back} hit points.`, { detail: { target: c.id, healed: back } });
    }
    return;
  }

  // Sanctuary, against what takes no attack roll. An area is not stopped by it.
  if (!areaOf(s) && !s.attackRoll) targets = pastWards(e, c, targets);
  // A save spell.
  const effect = saveEffectFor(s, c, castAt);
  if (effect?.sure) {
    const caught              = [], [condition] = effect.conditions ?? [];
    for (const target of targets) {
      hurt(e, c, target, s.name, effect.damage ?? []);
      if (takesHold(e, c, target, s.name, { condition, moves: Boolean(pushOf(s) || s.swaps) })) caught.push(target);
    }
    moveAbout(e, c, s, caught, middle);
    return;
  }
  if (effect) {
    const shape = areaOf(s)?.shape, source = middle && shape !== 'cone' && shape !== 'line' ? middle : sightCell(c);
    if (s.level === 0 && c.features?.potent) effect.onSuccess = 'half';
    const failed = saveAndSay(e, c, effect, targets, t => shelterFrom(e, source, t, s.name));
    if (c.concentration) c.concentration.targets.push(...targets.map(t => t.id));
    if (ruleOf(s.name)?.follows === 'fail') for (const t of failed) follow(e, c, t, s, castAt);
    spare(c, s, targets.filter(t => t.hp > 0 && !failed.includes(t)));
    moveAbout(e, c, s, failed, middle);
    return;
  }

  // A buff: Bless, Shield of Faith, Guidance.
  const boon = boonFor(s, c);
  if (boon) {
    for (const target of targets) {
      removeBoons(target, s.name);
      target.boons = [...(target.boons ?? []), { ...boon }];   // its own copy: a leap is spent by whoever uses it
      say(e, c, 'note',
        `  ${target.name} gains ${s.name}`
        + (boon.leap ? `: once a turn, a jump of up to ${boon.leap.feet} ft for ${boon.leap.cost} ft of movement` : boon.die ? ` (+1d${boon.die} on ${boon.appliesTo.join(' and ')})` : ` (+${boon.flat} ${boon.appliesTo[0].toUpperCase()})`)
        + '.');
      if (c.concentration) c.concentration.targets.push(target.id);
    }
    return;
  }

  // A weapon swung with a spell is a weapon attack, with all that comes with one.
  if (ruleOf(s.name)?.swings) {
    for (const target of targets) {
      const p = swingAt(e, c, s, target);
      if (p) strike(e, c, target, p, p.name ?? s.name);
    }
    return;
  }

  // A spell attack.
  if (s.attackRoll) {
    const all = dealsItsOwnDamage(s) ? damageOf(s, castAt, c) : [], plain = damageFor(s, castAt, c.level ?? 1);
    const fx = ruleOf(s.name), beams = beamsOf(s, castAt, c.level), push = s.still ? 0 : honedFor(s, c).push;
    // Beams go round those named, one each and then again.
    const aims = beams ? Array.from({ length: beams }, (_, i) => targets[i % targets.length]) : targets;
    for (const [i, aim] of aims.entries()) {
      // One that was for somebody who has fallen by now goes on to the next.
      const target = beams && aim.hp <= 0 ? nextFor(e, c, s, targets) : aim;
      if (!target) break;
      // Empowered Evocation is on one damage roll, and not on each.
      const dice = i > 0 && s.level > 0 && all.length ? plain : all;
      if (fx?.leaps) { leap(e, c, s, castAt, target, dice, fx); continue; }
      // Who is by the target is settled where it stands, before anybody falls.
      const by = fx?.burst ? living(e).filter(t => t.position && (t === target || creatureDistance(target, t, e.map) <= fx.burst .feet)) : [];
      const r = spellAttack(e, c, s, target, fx?.chooses ? typedFor(s, c, dice, target) : dice, fx);
      if (fx?.follows === 'hit' && r.hit) follow(e, c, target, s, castAt);
      if (fx?.burst) burst(e, c, s, castAt, by, fx);
      if (push && r.hit) driveBack(e, c, target, push, s.name);
    }
    return;
  }

  // Damage with no save and no attack roll: Magic Missile and friends.
  const dice = dealsItsOwnDamage(s) ? damageOf(s, castAt, c) : [];
  if (dice.length) {
    for (const target of targets) {
      const packets = dice.map(d => ({
        amount: rollDamage(e.rng, d).total,
        type: d.type,
      }));
      shave(packets, atTable()?.damage(c, target, packets.reduce((n, p) => n + p.amount, 0)) ?? 0);
      const { applied, taken } = applyDamage(target, packets, c);
      say(e, c, 'damage',
        `  ${castName(s)} strikes ${target.name} for ${applied}. ${target.name}: ${target.hp}/${target.maxHp}.`,
        { detail: { target: target.id, damage: applied } });
      if (applied > 0) checkConcentration(e, target, applied, c);
      if (target.hp <= 0) markDown(e, target, c);
      else if (ruleOf(s.name)?.follows === 'hit') follow(e, c, target, s, castAt);
      answerHurt(e, target, c, taken, { types: packets.map(p => p.type) });
    }
    return;
  }

  say(e, c, 'note', `  ${s.name} takes effect.`);
}
