// Spellcasting: the hand-scripted utility spells (D54), paying for a cast in
// whichever currency the caster uses, the Shield and Counterspell reactions,
// `doCast` itself, and resolving a cast's effect on its targets (damage, a
// save, a buff, healing, or a spell attack). Placing the lingering zone an
// area spell leaves behind is zone-effects.ts's job; this module calls it.
import { rollDamage } from '../dice.js?v=my4ofzn0';
import { applyDamage, resolveAttack } from '../attack.js?v=my4ofzn0';
import * as C from '../conditions.js?v=my4ofzn0';
import {
  areaOf, boonFor, breakConcentration, dealsItsOwnDamage, damageFor, hasResolvableEffect,
  healingFor, isHealing, isScripted, isSelfCentred, knows, lowestSlotFor, needsTargetFor,
  pushOf, removeBoons, saveEffectFor, slotsRemaining, spellCost, spellData, spellDamageVerdict, spendSlot,
  targetCountFor,
} from '../spells.js?v=my4ofzn0';
                                              
import { areaCells, creaturesIn, resolveSaveEffect, rollSave } from '../saves.js?v=my4ofzn0';
import {
  speedOf, bodySees, canStand, creatureDistance, distance, groundDistance, occupiedCells, sightCell,
} from '../grid.js?v=my4ofzn0';
                                       
                                                                
import { attackOptions, occupancy, smokeBetween } from './targeting.js?v=my4ofzn0';
import {
  byId, checkConcentration, dropConcentrationEffects, legendaryRescue, living, markDown, say,
  beyondHelp, heal, shelterFrom, spendMasteryRiders, spiral,
} from './shared.js?v=my4ofzn0';
import { setOff, thrown } from './triggers.js?v=my4ofzn0';
import { hurt, takesHold } from './sure.js?v=my4ofzn0';
import { placeZone, turnStamp, zonesEntered } from './zone-effects.js?v=my4ofzn0';
import { batterObjects } from './blasts.js?v=my4ofzn0';
import { castAtThing, thingById, thingSpellProblem } from './things.js?v=my4ofzn0';
import { charmOf, charmReady, numbersFor } from '../magic.js?v=my4ofzn0';
import { tooBig } from './shove.js?v=my4ofzn0';
                                                         
import { consultReactionPolicy, expectedDamageOf } from './reaction-policy.js?v=my4ofzn0';
                                                 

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
      const problem = mistyStepProblem(e, c, intent.at);
      if (problem) { say(e, c, 'note', problem); return; }
      break;
    }
    default: break;
  }

  if (!payForSpell(e, c, s, castAt)) return;

  // Read from the bundle's own casting time (D12) rather than a per-name
  // special case: Misty Step is a Bonus Action, and so, in the 2024 rules,
  // are Shield of Faith and Lesser Restoration, which used to be mischarged
  // against the action alongside everything else here.
  if (spellCost(s) === 'bonus') e.turn.bonusUsed = true;
  else e.turn.actionUsed = true;

  say(e, c, 'attack', `${c.name} casts ${s.name}.`);

  if (s.concentration) {
    const previous = breakConcentration(c);
    if (previous) {
      dropConcentrationEffects(e, c, previous);
      say(e, c, 'note', `  ${c.name} stops concentrating on ${previous}.`);
    }
    c.concentration = { spell: s.name, school: s.school, targets: [] };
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
      say(e, c, 'note', `  ${named} gains +2 AC while ${c.name} concentrates.`);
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

    case 'Fly': {
      if (!target) break;
      target.speed = { ...target.speed, fly: 60 };
      if (c.concentration) c.concentration.targets.push(target.id);
      say(e, c, 'note', `  ${named} gains a flying speed of 60 feet.`);
      break;
    }

    case 'Misty Step': {
      // `mistyStepProblem` has already said yes to this very square.
      const landed = { ...intent.at  };
      const from = c.position;
      c.position = landed;
      say(e, c, 'move',
        `  ${c.name} steps from (${from?.x}, ${from?.y}) to (${landed.x}, ${landed.y}).`,
        { detail: { from, to: landed, teleport: true } });
      zonesEntered(e, c, from );
      break;
    }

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
  if (c.spellUses || charmReady(c, s.name)) return s.level;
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
    if (charm.left !== null) {
      charm.left--;
      say(e, c, 'note', `  ${charm.feature ? s.name : charm.item}: ${charm.left ? `${charm.left} left` : 'spent'}.`);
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
  if (!knows(target, 'Shield')) return 0;
  if (e.reactionsUsed.has(target.id)) return 0;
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
    if (e.reactionsUsed.has(foe.id)) continue;
    if (!knows(foe, 'Counterspell') || !C.canAct(foe)) continue;
    if (!caster.position || !foe.position) continue;
    if (distance(caster.position, foe.position) > 60) continue;
    if (!bodySees(e.map, foe        , caster        , e.objects)) continue;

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

    if (!spendSlot(foe, slot)) continue;

    e.reactionsUsed.add(foe.id);
    const dc = foe.spellSaveDc ?? 10;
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
    if (!save.success) return true;
    return false;                    // the reaction is spent either way
  }
  return false;
}

/** What Lesser Restoration can lift, in the order it prefers to lift them. */
const RESTORABLE = ['paralyzed', 'poisoned', 'blinded', 'deafened']         ;

const STEP_FEET = 30;

/**
 * Why Misty Step cannot land on `at`, or null when it can: a free square it can
 * see, within 30 feet. Teleports do not path, so the movement field is the wrong
 * tool. Asked before anything is spent, and by the aiming screen (D105).
 */
export function mistyStepProblem(e           , c           , at        )                {
  if (!at || !c.position) return 'Misty Step needs a square to step to.';
  const d = distance(c.position, at);
  if (d > STEP_FEET) return `Too far: ${d} ft, Misty Step goes ${STEP_FEET} ft.`;
  if (at.x === c.position.x && at.y === c.position.y) return 'You are standing there.';
  if (!canStand(e.map, at, c, occupancy(e))) return 'There is no room to stand there.';
  if (!bodySees(e.map, c        , { position: at, footprint: c.footprint }, e.objects)) return 'You cannot see that square.';
  return null;
}

export function doCast(e           , c           , intent                                   )       {
  let s;
  try { s = spellData(intent.spell); } catch {
    say(e, c, 'note', `${c.name} does not know ${intent.spell}.`);
    return;
  }

  // Read once, so the gate below and the charge further down cannot disagree
  // (D12): a bonus-cost spell is refused only once the *bonus* action is
  // gone, not merely because the action is -- the bug that used to block
  // Misty Step, Shield of Faith and Lesser Restoration alike whenever the
  // action had already gone on an attack.
  const cost = spellCost(s);
  // An item that only works on its wearer works on them, whoever was picked (D102).
  const charm = charmOf(c, s.name);
  if (charm?.only && charm.self) intent = { ...intent, targetId: c.id, ...(intent.targetIds ? { targetIds: [c.id] } : {}) };
  if (cost === 'reaction') {
    say(e, c, 'note',
      `${s.name} is a reaction: the engine casts it on its own, when it matters, never from a player's turn.`);
    return;
  }
  if (s.surges && (!e.turn.actionUsed || e.turn.attacksRemaining > 0)) {
    say(e, c, 'note', `${c.name} still has ${e.turn.attacksRemaining > 0 ? 'an attack' : 'an action'} to use first.`);
    return;
  }
  if (cost !== 'free' && (cost === 'bonus' ? e.turn.bonusUsed : e.turn.actionUsed)) {
    say(e, c, 'note',
      cost === 'bonus' ? `${c.name} has already used a bonus action this turn.` : `${c.name} has already acted.`);
    return;
  }

  // `auto` marks spells with a save, attack or damage roll, which is not the
  // same as the engine having something to do with them: a Slow has a saving
  // throw and no consequence this build can attach to it. Refuse before the
  // slot is spent, and say so (D9) rather than rolling a save that decides
  // nothing.
  // Spells with no roll, no save and no damage that the engine implements
  // anyway (D54). Handled before the resolvable check, which is about reading
  // numbers off a stat block and has nothing to say about these.
  if (isScripted(s)) { castScripted(e, c, s, intent); return; }

  if (!hasResolvableEffect(s, c)) {
    say(e, c, 'unimplemented',
      `${c.name} would cast ${s.name}, but this build cannot resolve it. `
      + 'Nothing happens, and the slot is not spent.');
    return;
  }

  const castAt = intent.castAt ?? castLevelFor(c, s);
  if (castAt === null) { say(e, c, 'note', `${c.name} has no slot for ${s.name}.`); return; }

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

  const slots = c.slotsUsed?.[castAt - 1] ?? 0;
  if (!payForSpell(e, c, s, castAt)) return;
  const slot = s.level > 0 && (c.slotsUsed?.[castAt - 1] ?? 0) > slots ? castAt : undefined;

  if (cost === 'bonus') e.turn.bonusUsed = true;
  else if (cost !== 'free') e.turn.actionUsed = true;

  // The slot is already gone: a countered spell still costs its caster (D54).
  if (!s.art && counterspellReaction(e, c, s)) return;
  const upcast = castAt > s.level ? ` at level ${castAt}` : '';
  say(e, c, 'attack', `${c.name} ${s.art ? 'uses' : 'casts'} ${s.name}${upcast}.`);
  if (s.surges) {
    e.turn.actionUsed = false;
    e.turn.attacksRemaining = 0;
    say(e, c, 'note', `  ${c.name} can take another action this turn.`);
    return;
  }
  if (s.preserves) {
    for (const { target, amount } of preserveLife(e, c)) {
      const gained = heal(e, target, amount);
      say(e, c, 'damage', `  ${target.name} regains ${gained} hit points. ${target.name}: ${target.hp}/${target.maxHp}.`, { detail: { target: target.id, healed: gained } });
    }
    return;
  }

  const at = intent.targetId ?? intent.targetIds?.[0];
  carryOutCast(e, c, s, castAt, intent);
  if (c.features?.shifts && charmOf(c, s.name)?.feature && isHealing(s)) {
    e.turn.movementRemaining += Math.floor(speedOf(c, e.zones, e.map) / 2);
    e.turn.disengaged = true;
    say(e, c, 'note', `  ${c.name} can move half their Speed more, and nobody gets a swing at them.`);
  }
  if (!s.art) setOff(e, c, s.level > 0 ? 'cast' : 'cantrip', { other: at ? enemyOf(e, c, at) : undefined, slot });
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
  if (!c.features?.sculpts || s.art || s.school !== 'Evocation') return caught;
  let spare = 1 + castAt;
  return caught.filter(t => t.side !== c.side || spare-- <= 0);
}

/** The cast itself, once it is paid for and nobody has countered it. */
function carryOutCast(e           , c           , s           , castAt        , intent                                   )       {
  const area = areaOf(s);

  // Concentration replaces whatever was already running (§8.5).
  if (s.concentration) {
    const previous = breakConcentration(c);
    if (previous) { dropConcentrationEffects(e, c, previous); say(e, c, 'note', `  ${c.name} stops concentrating on ${previous}.`); }
    c.concentration = { spell: s.name, school: s.school, targets: [] };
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
        .filter(t => !isSelfCentred(s) || t.side !== c.side));
    e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells, at: origin, casterId: c.id };
    say(e, c, 'note', `  It covers ${cells.length} squares.`, { detail: { areaCells: cells, at: origin } });
    resolveSpellOnTargets(e, c, s, castAt, caught, origin);
    if (dealsItsOwnDamage(s)) batterObjects(e, c, cells, damageFor(s, castAt, c.level ?? 1));
    const zone = placeZone(e, c, s, cells, origin, castAt);
    // Everyone caught by the casting has had their save for this turn already.
    if (zone) for (const t of caught) zone.lastSaved[t.id] = turnStamp(e);
    return;
  }

  if (isHealing(s) || boonFor(s, c)) {
    // Default to whoever most needs it, so a one-click cast is still sensible.
    const count = targetCountFor(s, castAt);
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
  for (const obj of things) castAtThing(e, c, s, castAt, obj);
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
  const max = targetCountFor(s, castAt);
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
      if (d > s.range) return `${t.name} is out of range: ${d} ft, range ${s.rangeText}.`;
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
  // The book's Touch is stored as a range of 0, which everywhere else means "nothing to measure".
  const reach = /^\s*touch/i.test(s.rangeText ?? '') ? 5 : s.range;
  const d = creatureDistance(c, t, e.map);
  if (reach != null && reach > 0 && d > reach) return `out of range (${d} ft)`;
  return bodySees(e.map, c        , t        , e.objects) ? null : 'no line of sight';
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
  if (!c.position || s.range == null || s.range <= 0) return null;
  const d = groundDistance(e.map, c.position, c.footprint, at, 1);
  if (d > s.range) return `${s.name}'s target point is out of range: ${d} ft, range ${s.rangeText}.`;
  if (!bodySees(e.map, c        , { position: at, footprint: 1 }, e.objects)) return `${s.name} has no line of sight to that point.`;
  return null;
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

function resolveSpellOnTargets(
  e           , c           , s           , castAt        , targets             , middle        ,
)       {
  if (!targets.length) { say(e, c, 'note', '  It catches nobody.'); return; }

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
      for (const target of targets) {
        const roll = rollDamage(e.rng, { count: d.count, die: d.die, bonus: d.bonus });
        const more = c.features?.lifegiver && !s.art && castAt > 0 ? 2 + castAt : 0;
        const gained = heal(e, target, roll.total + more);
        say(e, c, 'damage',
          `  ${target.name} regains ${gained} hit points. ${target.name}: ${target.hp}/${target.maxHp}.`,
          { roll, detail: { target: target.id, healed: gained } });
      }
    }
    if (c.features?.blessed && !s.art && castAt > 0 && c.hp > 0 && targets.some(t => t.id !== c.id)) {
      const back = heal(e, c, 2 + castAt);
      if (back) say(e, c, 'note', `  The healer is healed as well: ${c.name} regains ${back} hit points.`, { detail: { target: c.id, healed: back } });
    }
    return;
  }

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
    const failed              = [];
    for (const r of resolveSaveEffect(e.rng, effect, targets, t => shelterFrom(e, source, t, s.name))) {
      const target = byId(e, r.target);
      const saved = legendaryRescue(e, target, r) || r.save.success;
      const bits = [`${target.name} ${saved ? 'succeeds' : 'fails'}`];
      if (r.applied) bits.push(`takes ${r.applied}`);
      if (r.conditionsApplied.length && !saved) bits.push(`is ${r.conditionsApplied.join(' and ')}`);
      say(e, c, saved ? 'miss' : 'damage',
        `  ${bits.join(', ')} (${r.save.automatic ? 'auto-fail' : r.save.roll.total} vs DC ${effect.dc}). `
        + `${target.name}: ${target.hp}/${target.maxHp}.`,
        { roll: r.save.automatic ? undefined : r.save.roll, detail: { target: target.id, damage: r.applied } });
      if (r.applied > 0) checkConcentration(e, target, r.applied);
      if (target.hp <= 0) markDown(e, target);
      else if (!saved) failed.push(target);
      if (c.concentration) c.concentration.targets.push(target.id);
    }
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

  // A spell attack.
  if (s.attackRoll) {
    const dice = dealsItsOwnDamage(s) ? damageFor(s, castAt, c.level ?? 1) : [];
    for (const target of targets) {
      const profile = {
        name: s.name,
        attackType: (s.range && s.range > 5 ? 'ranged' : 'melee')                      ,
        toHit: numbersFor(c, s.name).toHit,
        reach: 5, range: s.range, longRange: s.range,
        damage: dice, extra: [],
      };
      const r = resolveAttack(e.rng, c, target, profile, {
        ...attackOptions(e, c, target, profile),
        onWouldHit: ({ attackRoll, targetAc }) => shieldReaction(e, c, target, attackRoll, targetAc, profile),
      });
      spendMasteryRiders(e, c, target);
      say(e, c, r.hit ? 'attack' : 'miss',
        r.hit
          ? `  ${s.name} hits ${target.name}${r.critical ? ' (critical!)' : ''} for ${r.appliedDamage}. ${target.name}: ${r.targetHpAfter}/${target.maxHp}.`
          : `  ${s.name} misses ${target.name} (${r.attackRoll.total} vs AC ${target.ac}).`,
        { roll: r.attackRoll, detail: { target: target.id, damage: r.appliedDamage } });
      if (!r.hit && s.level === 0 && c.features?.potent && dice.length) {
        const { applied } = applyDamage(target, dice.map(d => ({ amount: Math.floor(rollDamage(e.rng, d).total / 2), type: d.type })));
        say(e, c, 'damage', `  It still catches ${target.name} for ${applied}. ${target.name}: ${target.hp}/${target.maxHp}.`, { detail: { target: target.id, damage: applied } });
        if (applied > 0) checkConcentration(e, target, applied);
      }
      if (r.appliedDamage > 0) checkConcentration(e, target, r.appliedDamage);
      if (target.hp <= 0) markDown(e, target);
    }
    return;
  }

  // Damage with no save and no attack roll: Magic Missile and friends.
  const dice = dealsItsOwnDamage(s) ? damageFor(s, castAt, c.level ?? 1) : [];
  if (dice.length) {
    for (const target of targets) {
      const packets = dice.map(d => ({
        amount: rollDamage(e.rng, { count: d.count, die: d.die, bonus: d.bonus }).total,
        type: d.type,
      }));
      const { applied } = applyDamage(target, packets);
      say(e, c, 'damage',
        `  ${s.name} strikes ${target.name} for ${applied}. ${target.name}: ${target.hp}/${target.maxHp}.`,
        { detail: { target: target.id, damage: applied } });
      if (applied > 0) checkConcentration(e, target, applied);
      if (target.hp <= 0) markDown(e, target);
    }
    return;
  }

  say(e, c, 'note', `  ${s.name} takes effect.`);
}
