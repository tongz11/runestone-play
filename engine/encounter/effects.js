// Timed effects in a fight (D129): casting what effects.json describes, what each does as
// turns go by, and every way one ends. What it changes while it lasts is ../effects.ts.
import { applyDamage } from '../attack.js?v=mye1qhee';
import * as C from '../conditions.js?v=mye1qhee';
import { rollDamage } from '../dice.js?v=mye1qhee';
import { charmOf } from '../magic.js?v=mye1qhee';
import { effectOf, givesAny, ruleOf, typeOf } from '../effects.js?v=mye1qhee';
                                                                    
import { bodySees, sightCell, speedOf } from '../grid.js?v=mye1qhee';
                                       
import { numbersFor } from '../magic.js?v=mye1qhee';
import { areaCells, creaturesIn, rollSave } from '../saves.js?v=mye1qhee';
import { markTargets, marksOf, plainDice } from '../alters.js?v=mye1qhee';
import { areaOf, castName, damageOf, isSelfCentred, removeBoons, spellData, targetCountFor } from '../spells.js?v=mye1qhee';
                                              
                                                                                    
import { hardPressed } from './spellcasting.js?v=mye1qhee';
                                                         
import { creatureTargetProblem } from './spellcasting.js?v=mye1qhee';
import { beyondHelp, byId, checkConcentration, dropConcentrationEffects, giveTemp, heal, legendaryRescue, living, markDown, say, setDown, shelterFrom } from './shared.js?v=mye1qhee';
import { rollD20 } from '../dice.js?v=mye1qhee';
import { begun } from './states.js?v=mye1qhee';
import { answerHurt, strikeOut } from './strike-back.js?v=mye1qhee';
import { readPrey } from './marks.js?v=mye1qhee';
import { playActs } from './focus.js?v=mye1qhee';
import { healingDone } from './triggers.js?v=mye1qhee';
import { armsFor, lending, unbind } from './lasting.js?v=mye1qhee';
import { bolt, letFall } from './orders.js?v=mye1qhee';
import { turnStamp } from './zone-effects.js?v=mye1qhee';

                                              
const ABILITY                          = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha' };

/** Why an effect cannot be cast as asked, before anything is spent. */
export function effectProblem(e           , c           , s           , intent      )                {
  const fx = effectOf(s.name);
  if (fx?.weapon) {
    const t = fx.to === 'self' ? c : e.combatants.find(x => x.id === (intent.targetIds?.[0] ?? intent.targetId ?? c.id));
    if (t && !armsFor(c, t, s, s.level, fx)) return `${t.name} holds no ${fx.weapon.only?.join(' or ') ?? 'weapon that is not magic already'}.`;
  }
  if (!fx || areaOf(s) || fx.to === 'self') return null;
  const ids = intent.targetIds ?? [intent.targetId ?? c.id];
  for (const id of ids) {
    const t = e.combatants.find(x => x.id === id);
    if (!t) return `${s.name} needs a creature.`;
    // Touch is within 5 feet, and a spell needs to see whom it is cast on.
    const far = !fx.strike && creatureTargetProblem(e, c, s, t);
    if (far) return `${s.name} cannot reach ${t.name}: ${far}.`;
    if (fx.moves && t.hp <= 0) return `${t.name} is down.`;
    if (fx.other && t === c) return `${s.name} is for somebody else.`;
    if (fx.held && t === c) return `${s.name} is for somebody else.`;
    if (fx.held && t.boons?.some(b => b.held)) return `${t.name} already holds a die.`;
    if (fx.unarmoured && t.armored) return `${t.name} is wearing armour.`;
    if (fx.strike && !(e.turn.id === c.id && e.turn.struck?.id === id)) return `${s.name} follows a melee weapon hit: ${c.name} has not just hit ${t.name}.`;
    if (fx.bonded && !e.turn.struck?.bonded) return `${s.name} follows a hit with the weapon ${c.name} is bonded to.`;
    if (fx.tends) {
      if (beyondHelp(t)) return `${t.name} is beyond help.`;
      const ill = (fx.lifts ?? []).some(n => t.conditions.some(x => x.name === n)) && (charmOf(c, s.name)?.left ?? 0) >= fx.tends.lifts;
      if (!ill && (t.hp >= t.maxHp || givesAny(t, 'noHealing'))) return `${s.name} would do nothing for ${t.name}.`;
    }
    if (fx.stabilises && !(t.hp <= 0 && t.deathSaves && !t.deathSaves.dead && !t.deathSaves.stable)) return `${t.name} is not dying.`;
    if (fx.restores) {
      if (beyondHelp(t)) return `${t.name} is beyond help.`;
      const hurt = t.hp < t.maxHp && !givesAny(t, 'noHealing');
      if (!hurt && !(fx.lifts ?? []).some(n => C.has(t, n))) return `${s.name} would do nothing for ${t.name}.`;
    }
    if (fx.ends && !endable(t, fx).length) return `There is nothing on ${t.name} for ${s.name} to end.`;
  }
  return null;
}

/**
 * What a healing touch comes to (`tends`): the points asked for, or as many as are of use, never more than
 * that or than the pool has left. In words, why it would do nothing. Null for any other spell.
 */
export function careFor(e           , c           , s           , intent                                                           )                                    {
  const fx = effectOf(s.name);
  if (!fx?.tends) return null;
  const t = e.combatants.find(x => x.id === (intent.targetIds?.[0] ?? intent.targetId ?? c.id)) , left = charmOf(c, s.name)?.left ?? 0;
  if (beyondHelp(t)) return `${t.name} is beyond help.`;
  const ill = (fx.lifts ?? []).some(n => t.conditions.some(x => x.name === n)), lifts = Boolean(intent.lifts) && ill && left >= fx.tends.lifts;
  if (intent.lifts && !lifts) return ill ? `${s.name} has only ${left} points left.` : `There is nothing on ${t.name} for ${s.name} to end.`;
  const room = givesAny(t, 'noHealing') ? 0 : t.maxHp - t.hp, spare = left - (lifts ? fx.tends.lifts : 0);
  const amount = Math.max(0, Math.min(Math.floor(intent.amount ?? room), room, spare));
  if (!amount && !lifts) return `${s.name} would do nothing for ${t.name}.`;
  return { amount, lifts, points: amount + (lifts ? fx.tends.lifts : 0) };
}

/** The damage type the other side deals most, for a resistance somebody has to choose. */
function likeliest(e           , c           , types              )             {
  const dealt = living(e).filter(x => x.side !== c.side).flatMap(x => x.actions.flatMap(a => [
    ...(a.attacks ?? []).flatMap(p => [...p.damage, ...p.extra]), ...(a.onFail?.damage ?? []),
  ]));
  const weight = (t            )         => dealt.filter(d => d.type === t).reduce((n, d) => n + d.count * (d.die + 1) / 2 + d.bonus, 0);
  return types.reduce((best, t) => (weight(t) > weight(best) ? t : best), types[0]);
}

/** A copy of the changes for one holder, with whatever is chosen at casting chosen. */
function settle(e           , c           , t           , gives       , spell        )        {
  const out        = structuredClone(gives);
  if (out.checksBest) {
    const best = (['str', 'dex', 'con', 'int', 'wis', 'cha']             ).reduce((a, b) => (t.mods[b] > t.mods[a] ? b : a));
    out.checks = { ...out.checks, [best]: out.checksBest };
  }
  if (out.resistOne) out.resist = [...(out.resist ?? []), likeliest(e, c, out.resistOne)];
  // Set by whatever put it on, as a held die is.
  if (out.strikeFlat?.flat === true) out.strikeFlat.flat = charmOf(c, spell)?.flat ?? 0;
  if (out.lessOne) { out.less = { die: out.lessOne.die, type: likeliest(e, c, out.lessOne.types) }; delete out.lessOne; }
  return out;
}

const rollAll = (e           , specs              , critical = false)                                         =>
  specs.map(d => ({ amount: rollDamage(e.rng, d, [], critical).total, type: d.type }));

/** Harm from an effect, with what harm always brings. */
function harm(e           , c           , t           , spell        , packets                                        )         {
  const { applied, taken } = applyDamage(t, packets, c);
  say(e, c, 'damage', `  ${spell}: ${t.name} takes ${applied}. ${t.name}: ${t.hp}/${t.maxHp}.`, { detail: { target: t.id, damage: applied } });
  if (applied > 0) checkConcentration(e, t, applied, c);
  if (t.hp <= 0) markDown(e, t, c);
  answerHurt(e, t, c, taken, { types: packets.map(p => p.type) });
  return applied;
}

/** Puts changes on somebody, and lets a turn under way feel them at once. */
export function give(e           , t           , boon      )       {
  const before = speedOf(t, e.zones, e.map);
  // What their own casting of the same spell lends them is not touched by somebody else's.
  const lent = (t.boons ?? []).filter(b => b.lends && b.spell === boon.spell && b.source !== boon.source);
  removeBoons(t, boon.spell);
  t.boons = [...(t.boons ?? []), ...lent, boon];
  if (e.turn.id !== t.id) return;
  const after = speedOf(t, e.zones, e.map);
  e.turn.movementRemaining = Math.max(0, e.turn.movementRemaining + after - before);
  if (boon.gives?.extraAction) e.turn.extra = true;
}

/** How long something lasts that ends with somebody's turn or the next attack. "The end of your next turn" counts the one under way as well as the next. */
const until = (e           , c           , t           , fx             )                => ({
  ...(fx.lasts === 'yourEnd' ? { sourceTurns: e.turn.id === c.id ? 2 : 1 } : {}),
  ...(fx.lasts === 'yourStart' ? { untilSource: true          } : {}),
  ...(fx.lasts === 'theirStart' ? { brief: true          } : {}),
  ...(fx.lasts === 'theirEnd' ? { turns: e.turn.id === t.id ? 2 : 1 } : {}),
  ...(fx.spentBy === 'attackOnIt' ? { onceOn: true          } : {}),
  ...(fx.spentBy === 'itsAttack' ? { once: true          } : {}),
});

/** What follows a hit or a failed save: a change until somebody's next turn, a condition, or damage still to come. */
export function follow(e           , c           , t           , s           , castAt        )       {
  let fx = ruleOf(s.name) ;
  if (fx.words) fx = { ...fx, ...fx.words[s.word ?? Object.keys(fx.words)[0]] };
  if (t.hp > 0 && fx.bolts) { bolt(e, t, c); return; }
  if (t.hp <= 0 || !(fx.gives || fx.condition || fx.later)) return;
  if (fx.drops) letFall(e, t);
  // A later use of a spell is still that spell, and ends with it.
  const spell = castName(s);
  // A fresh casting takes the place of the last one.
  t.conditions = t.conditions.filter(x => x.spell !== spell);
  const boon       = { spell, source: c.id, appliesTo: [] };
  if (fx.gives) boon.gives = structuredClone(fx.gives);
  Object.assign(boon, until(e, c, t, fx));
  if (s.brought && !fx.lasts && /^1 minute$/i.test(s.duration ?? '')) boon.turns = 10;
  if (fx.gives?.order && !fx.lasts && /^1 minute$/i.test(s.duration ?? '')) boon.turns = 10;
  if (fx.gives?.order && fx.wakes) boon.wakes = true;
  if (fx.later) {
    const more = (fx.later.perSlot ?? 0) * Math.max(0, castAt - s.level);
    boon.later = [{ count: fx.later.count + more, die: fx.later.die, bonus: 0, type: fx.later.type }];
  }
  if (fx.saveEnds && s.save) {
    boon.save = { at: fx.saveEnds, ability: ABILITY[s.save.toLowerCase()], dc: numbersFor(c, s.name).dc, ...(marksOf(s).hindered === t.id ? { harder: true          } : {}) };
    if (fx.unseen) boon.save.unseen = true;
    if (fx.repeats) boon.again = [{ ...fx.repeats, bonus: 0, type: e.zones.find(z => z.spell === spell && z.casterId === c.id)?.effect?.damage?.[0]?.type ?? 'force' }];
  }
  if (fx.condition) {
    // The first of these that takes hold.
    const name = [fx.condition, ...(fx.orElse ?? [])].find(n => C.apply(t, { name: n, source: c.id, until: 'permanent', spell, ...(fx.wakes && n === fx.condition ? { wakes: true          } : {}) }));
    if (name && fx.orElse) {
      say(e, c, 'note', `  ${t.name} is ${name} (${spell}).`, { detail: { target: t.id } });
      return;
    }
    if (name) boon.holds = name;
    // An order works through its condition, and somebody else's hold on them does not stop it.
    else if (fx.gives?.order && t.conditions.some(x => x.name === fx.condition && x.source !== c.id) && C.has(t, fx.condition)) {
      t.conditions.push({ name: fx.condition, source: c.id, until: 'permanent', spell });
      boon.holds = fx.condition;
    } else if (fx.gives?.order) {
      say(e, c, 'note', `  ${t.name} cannot be ${fx.condition}.`, { detail: { target: t.id } });
      return;
    }
    else if (!boon.gives && !boon.later) {
      say(e, c, 'note', `  ${t.name} cannot be ${fx.condition} by it, or already is.`, { detail: { target: t.id } });
      return;
    }
  }
  give(e, t, boon);
  say(e, c, 'note', `  ${spell}: ${t.name}: ${fx.card.charAt(0).toLowerCase()}${fx.card.slice(1)}.`, { detail: { target: t.id } });
}

/** The end of a caster's turn counts off what lasts to the end of their next one. */
export function sourceTick(e           , source           )       {
  for (const t of e.combatants) {
    for (const b of (t.boons ?? []).filter(x => x.source === source.id && x.sourceTurns !== undefined)) {
      if (--b.sourceTurns  <= 0) endBoon(e, t, b);
    }
  }
}

/** One thing on somebody that a spell can end: a spell they are under, a condition, a level of Exhaustion. */
                                                                                          

/** A spell that is still going on: what an instantaneous one left behind cannot be dispelled. */
function ongoing(name        )                   {
  try { const s = spellData(name); return s.art || /^instantaneous$/i.test(s.duration ?? '') ? null : s; } catch { return null; }
}

/** What `fx.ends` could end on them, the one to take first where only one goes. */
function endable(t           , fx             )            {
  const ends = fx.ends , out            = [];
  const add = (x         )       => { if (!out.some(y => y.spell === x.spell && y.source === x.source && y.name === x.name)) out.push(x); };
  for (const name of ends.conditions ?? []) if (C.find(t, name)) add({ label: name, name });
  const cast = [
    ...(t.boons ?? []).filter(b => !b.zone).map(b => ({ spell: b.spell, source: b.source })),
    ...t.conditions.filter(x => x.spell && x.source).map(x => ({ spell: x.spell , source: x.source  })),
    ...(ends.spells && t.concentration ? [{ spell: t.concentration.spell, source: t.id, own: true }] : []),
  ];
  for (const x of cast) {
    const s = ongoing(x.spell);
    // A spell they only concentrate on is on somebody else, unless it goes where they go.
    if ('own' in x && !(s && areaOf(s)?.shape === 'emanation')) continue;
    if (s && (ends.spells || (ends.curses && ruleOf(x.spell)?.curse))) add({ label: x.spell, spell: x.spell, source: x.source });
  }
  if (ends.exhaustion && C.exhaustionLevel(t)) add({ label: 'a level of Exhaustion', name: 'exhaustion' });
  return out;
}

/** Takes one spell off one creature, and lets its caster's Concentration go if that was all it held. */
function endSpell(e           , t           , spell        , source        )       {
  const caster = e.combatants.find(x => x.id === source);
  if (caster === t && t.concentration?.spell === spell) {
    t.concentration = null;
    dropConcentrationEffects(e, t, spell);
    return;
  }
  for (const b of (t.boons ?? []).filter(x => x.spell === spell && x.source === source)) endBoon(e, t, b);
  t.conditions = t.conditions.filter(x => !(x.spell === spell && x.source === source));
  if (!e.zones.some(z => z.spell === spell && z.casterId === source)) letGo(e, spell, source);
}

function endMagic(e           , c           , t           , s           , fx             , castAt        )       {
  const weaver = s.name === 'Dispel Magic' && c.traits?.some(x => x.unweaves), slot = e.casting?.slot;
  let list = endable(t, fx), tried = 0, broke = 0;
  // Only the two that choose end more than one thing: Dispel Magic the spells, Remove Curse the curses.
  if (fx.ends .conditions || fx.ends .exhaustion) list = list.slice(0, 1);
  for (const x of list) {
    if (x.name === 'exhaustion') {
      const worn = C.find(t, 'exhaustion') ;
      if ((worn.level ?? 1) > 1) worn.level = worn.level  - 1; else C.remove(t, 'exhaustion');
    } else if (x.name) C.remove(t, x.name);
    else {
      const level = spellData(x.spell ).level;
      if (fx.ends .spells && level > castAt) {
        const r = rollD20(e.rng, [{ source: 'Spellcasting', value: numbersFor(c, s.name).toHit - (weaver ? 0 : c.proficiencyBonus) }], 'normal');
        tried++;
        const made = r.total >= 10 + level;
        say(e, c, made ? 'note' : 'miss', `  ${x.label} is level ${level}: ${c.name} ${made ? 'breaks it' : 'cannot break it'} (${r.total} vs DC ${10 + level}).`, { roll: r });
        if (!made) continue;
      }
      endSpell(e, t, x.spell , x.source );
      broke++;
    }
    say(e, c, 'note', `  ${s.name} ends ${x.label} on ${t.name}.`, { detail: { target: t.id } });
  }
  if (weaver && slot && tried && !broke && c.slotsUsed?.[slot - 1]) { c.slotsUsed[slot - 1]--; say(e, c, 'note', `  The level ${slot} slot is not spent.`); }
}

/** An effect ends on somebody: it goes, and whatever follows it begins. */
export function endBoon(e           , t           , boon      )       {
  if (!t.boons?.includes(boon)) return;
  const speed = boon.gives?.fly ? speedOf(t, e.zones, e.map) : 0;
  t.boons = t.boons.filter(b => b !== boon);
  if (boon.holds) t.conditions = t.conditions.filter(x => !(x.spell === boon.spell && x.source === boon.source));
  say(e, t, 'note', `  ${boon.spell} ends on ${t.name}.`, { detail: { target: t.id } });
  if (e.turn.id === t.id && boon.gives?.extraAction) delete e.turn.extra;
  if (boon.gives?.fly) {
    // What was left to fly goes down with the Speed.
    if (e.turn.id === t.id) e.turn.movementRemaining = Math.max(0, e.turn.movementRemaining + speedOf(t, e.zones, e.map) - speed);
    setDown(e, t);
  }
  const next = boon.then;
  if (!next || t.hp <= 0) return;
  // "Until the end of its next turn": the one under way, if it is theirs, does not count.
  const turns = next.turns + (e.turn.id === t.id ? 1 : 0);
  if (next.gives) give(e, t, { spell: next.name, source: boon.source, appliesTo: [], gives: structuredClone(next.gives), turns });
  if (next.condition && C.apply(t, { name: next.condition, source: boon.source, until: 'rounds', rounds: turns })) {
    say(e, t, 'note', `  ${t.name} is ${next.condition} (${next.name}).`, { detail: { target: t.id } });
  }
}

/** Everything one caster's spell put on anybody, when their Concentration on it goes. */
export function dropEffects(e           , c           , spell        )       {
  if (!effectOf(spell)) return;
  for (const t of e.combatants) {
    for (const b of (t.boons ?? []).filter(x => x.spell === spell && x.source === c.id)) endBoon(e, t, b);
    t.conditions = t.conditions.filter(x => !(x.spell === spell && x.source === c.id));
  }
}

/** A spell that ended on the last creature it held is no longer concentrated on. */
function letGo(e           , spell        , source        )       {
  const c = e.combatants.find(x => x.id === source);
  if (c?.concentration?.spell !== spell || e.zones.some(z => z.spell === spell && z.casterId === source)) return;
  if (e.combatants.some(t => t.boons?.some(b => b.spell === spell && b.source === source) || t.conditions.some(x => x.spell === spell && x.source === source))) return;
  c.concentration = null;
  say(e, c, 'note', `  ${c.name} stops concentrating on ${spell}.`);
}

/** Who an effect spell is cast on: those in its area, or those picked. */
function caughtBy(e           , c           , s           , fx             , castAt        , intent      )                                                              {
  const area = areaOf(s);
  if (!area) {
    if (fx.to === 'self') return { targets: [c] };
    return { targets: (intent.targetIds?.length ? intent.targetIds : [intent.targetId ?? c.id]).map(id => byId(e, id)) };
  }
  const origin = isSelfCentred(s) ? sightCell(c) : intent.at ?? (intent.targetId ? sightCell(byId(e, intent.targetId)) : sightCell(c));
  const cells = areaCells(e.map, area, origin, origin);
  e.lastArea = { seq: (e.lastArea?.seq ?? 0) + 1, cells, at: origin, casterId: c.id };
  say(e, c, 'note', `  It covers ${cells.length} squares.`, { detail: { areaCells: cells, at: origin } });
  let caught = creaturesIn(e.map, cells, living(e));
  if (fx.to === 'ally') caught = caught.filter(t => t.side === c.side);
  // "Of your choice": where the spell counts them, only the other side is picked.
  else if (fx.targets || /of your choice/i.test(String(s.description))) caught = caught.filter(t => t.side !== c.side);
  if (fx.only) caught = caught.filter(t => typeOf(t) === fx.only);
  if (fx.targets) caught = caught.slice(0, targetCountFor(s, castAt));
  return { targets: caught, middle: origin };
}

/** A friend's own Reaction, spent on somebody else's word: a blow now, or a safe start to their next turn. */
function rouse(e           , c           , t           , how                   )       {
  const what = { detail: { target: t.id } };
  if (t.id !== c.id && (e.reactionsUsed.has(t.id) || !C.canAct(t) || givesAny(t, 'noReactions'))) { say(e, c, 'note', `  ${t.name} has no Reaction left.`, what); return; }
  if (how === 'strike') {
    say(e, c, 'note', `  ${t.name} strikes at ${c.name}'s word.`, what);
    if (!strikeOut(e, t)) say(e, c, 'note', `  ${t.name} has nobody to strike.`, what);
    return;
  }
  if (t.id !== c.id) e.reactionsUsed.add(t.id);
  t.roused = true;
  say(e, c, 'note', `  ${t.name} can move half their Speed more on their next turn, safely.`, what);
}

/** Casts a spell effects.json describes. It is paid for, and Concentration is already on it. */
export function castEffect(e           , c           , s           , castAt        , intent      )       {
  // One that also teleports or acts is no effect to the rest of the engine, and still leaves what it says (D133).
  const fx = effectOf(s.name) ?? ruleOf(s.name) ;
  const { targets, middle } = caughtBy(e, c, s, fx, castAt, intent);
  if (!targets.length) say(e, c, 'note', '  It catches nobody.');
  s = markTargets(c, s, targets);
  const marks = marksOf(s);
  const numbers = numbersFor(c, s.name);
  const ability = ABILITY[String(s.save ?? '').toLowerCase()];
  // Two minutes is one that was extended.
  const turns = /^1 minute$/i.test(s.duration ?? '') ? { turns: 10 } : /^2 minutes$/i.test(s.duration ?? '') ? { turns: 20 } : {};
  const above = Math.max(0, castAt - s.level);

  for (const t of targets) {
    const foe = fx.to === 'foe' || (fx.to === 'either' && t.side !== c.side);
    const gives = foe && fx.foe ? fx.foe : fx.gives;
    if (fx.ends) { endMagic(e, c, t, s, fx, castAt); continue; }
    if (fx.stabilises) {
      t.deathSaves = { successes: 0, failures: 0, stable: true, dead: false };
      say(e, c, 'note', `  ${t.name} is Stable.`, { detail: { target: t.id } });
      continue;
    }
    if (fx.tends && s.care) {
      const { amount, lifts } = s.care;
      const was = t.hp, gained = amount ? heal(e, t, amount) : 0;
      if (gained) say(e, c, 'damage', `  ${t.name} regains ${gained} hit points. ${t.name}: ${t.hp}/${t.maxHp}.`, { detail: { target: t.id, healed: gained } });
      if (gained) healingDone(e, c, t, gained, was);
      if (!lifts) continue;
    }
    if (fx.restores) {
      const gained = heal(e, t, fx.restores.amount + fx.restores.perSlot * above);
      say(e, c, 'damage', `  ${t.name} regains ${gained} hit points. ${t.name}: ${t.hp}/${t.maxHp}.`, { detail: { target: t.id, healed: gained } });
    }
    if (fx.inspires && !t.inspired) {
      t.inspired = true;
      say(e, c, 'note', `  ${t.name} has Heroic Inspiration.`, { detail: { target: t.id } });
    }
    if (fx.rouses && t.side === c.side) rouse(e, c, t, fx.rouses);
    if (fx.temp) {
      const bonus = (fx.temp.flat ?? 0) + (fx.temp.perSlot ?? 0) * above + (charmOf(c, s.name)?.plus ?? 0);
      const total = charmOf(c, s.name)?.most ? fx.temp.count * fx.temp.die + bonus : rollDamage(e.rng, { count: fx.temp.count * (s.brought ? charmOf(c, s.name)?.times ?? 1 : 1), die: (s.brought && charmOf(c, s.name)?.die) || fx.temp.die, bonus }).total;
      if (!giveTemp(e, t, total, s.name)) say(e, c, 'note', `  ${t.name} has as many temporary hit points already.`, { detail: { target: t.id } });
      if (!gives) continue;
    }
    const boon       = { spell: s.name, source: c.id, appliesTo: [], ...turns, ...until(e, c, t, fx), ...(fx.withTemp ? { withTemp: true          } : {}) };
    if (gives) boon.gives = settle(e, c, t, gives, s.name);
    if (fx.again) boon.lends = lending(e, c, s, castAt);
    if (fx.weapon) {
      const arms = armsFor(c, t, s, castAt, fx);
      if (arms) boon.gives = { ...boon.gives, arms };
      // One weapon at a time.
      for (const x of e.combatants) for (const b of (x.boons ?? []).filter(y => y.spell === s.name && y.source === c.id)) endBoon(e, x, b);
    }
    if (gives?.shared) unbind(e, c, t);
    if (gives?.eachTurn?.temp !== undefined) boon.temp = Math.max(0, gives.eachTurn.temp === 'mod' ? numbers.toHit - c.proficiencyBonus : gives.eachTurn.temp);
    if (gives?.warded) boon.dc = numbers.dc;
    if (fx.saveEnds && ability) boon.save = { at: fx.saveEnds, ability, dc: numbers.dc, ...(marks.hindered === t.id ? { harder: true          } : {}) };
    if (fx.then) boon.then = fx.then;
    let saved = false;

    if (fx.strike) {
      if (fx.strike !== true) {
        const more = fx.strikeMore?.against.includes(typeOf(t)) ? fx.strikeMore.count : 0;
        const bigger = (d            ) => ({ count: d.count * (s.brought ? charmOf(c, s.name)?.times ?? 1 : 1) + above + more, die: (s.brought && charmOf(c, s.name)?.die) || d.die, bonus: 0, type: d.type  });
        harm(e, c, t, s.name, rollAll(e, [bigger(fx.strike)], e.turn.struck?.crit));
      }
      if (boon.gives?.eachTurn?.dice) boon.gives.eachTurn.dice.count += above;
      delete e.turn.struck;
      if (t.hp <= 0) continue;
      if (fx.topples && t.size !== 'gargantuan' && C.apply(t, { name: 'prone', until: 'permanent', source: c.id })) say(e, c, 'note', `  ${t.name} falls Prone.`, { detail: { target: t.id } });
    } else if (foe && fx.passes && t.defenses.conditionImmunities.includes(fx.passes)) {
      say(e, c, 'miss', `  ${t.name} cannot be affected.`, { detail: { target: t.id } });
      continue;
    }
    if (foe && marks.spared?.includes(t.id)) {
      saved = true;
      say(e, c, 'miss', `  ${t.name} is spared.`, { detail: { target: t.id } });
    } else if (foe && ability && (!fx.strike || fx.saveNow)) {
      const shelter = ability === 'dex' && middle ? shelterFrom(e, middle, t, s.name) : 0;
      const eased = Boolean(fx.bigAdvantage) && ['large', 'huge', 'gargantuan'].includes(t.size);
      const r = rollSave(e.rng, t, ability, numbers.dc, shelter ? [{ source: 'Cover', value: shelter }] : [], false, fx.condition ? [fx.condition] : [], eased, marks.hindered === t.id || hardPressed(c, t, s.name));
      let applied = 0;
      if (fx.harm) {
        const dice = damageOf(s, castAt, c);
        const packets = rollAll(e, dice).map(p => (r.success ? { ...p, amount: Math.floor(p.amount / 2) } : p));
        applied = harm(e, c, t, s.name, packets);
        if (fx.harm === 'again' && boon.save) boon.again = plainDice(dice);
      }
      saved = legendaryRescue(e, t, { target: t.id, targetName: t.name, save: r, damage: [], applied, conditionsApplied: [s.name], hpAfter: t.hp }) || r.success;
      say(e, c, saved ? 'miss' : 'note', `  ${t.name} ${saved ? 'succeeds' : 'fails'} (${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${numbers.dc}).`,
        { roll: r.automatic ? undefined : r.roll, detail: { target: t.id } });
      if (t.hp <= 0) continue;
    }

    if (saved) {
      const less = fx.onSave;
      if (less) give(e, t, { spell: s.name, source: c.id, appliesTo: [], gives: structuredClone(less.gives), ...(less.once ? { once: true          } : {}), ...(less.untilCaster ? { untilSource: true          } : {}) });
      continue;
    }

    if (fx.purges) {
      const was = t.deferred ?? 0;
      t.deferred = Math.max(0, was - Math.max(1, t.mods.wis));
      say(e, c, 'note', `  ${t.name} is rid of ${was - t.deferred} of what they put off: ${t.deferred} left.`, { detail: { target: t.id } });
    }
    for (const name of fx.lifts ?? []) if (C.has(t, name)) C.remove(t, name);
    if (fx.held) boon.held = { die: fx.held === true ? charmOf(c, s.name)?.die ?? 6 : fx.held, ...(fx.war ? { war: true          } : {}) };
    // Vines that do not take hold hurt nobody.
    if (fx.escapes) {
      if (!C.apply(t, { name: fx.condition , source: c.id, until: 'permanent', saveAbility: ability, saveDc: numbers.dc, spell: s.name, from: typeOf(c) })) continue;
      boon.holds = fx.condition;
      say(e, c, 'note', `  ${t.name} is ${fx.condition}.`, { detail: { target: t.id } });
    }
    if (fx.hides) { boon.holds = 'invisible'; if (fx.hides === 'once') boon.breaks = true; }
    if (boon.gives || boon.held || boon.lends || fx.hides || (s.brought && fx.to && (fx.lasts || s.duration !== 'instantaneous') && !fx.condition && !fx.temp && !fx.lifts && !fx.strike)) {
      give(e, t, boon);
      if (fx.hides) {
        // Better than hiding, which it takes the place of.
        t.conditions = t.conditions.filter(x => x.name !== 'invisible');
        C.apply(t, { name: 'invisible', source: c.id, until: 'permanent', spell: s.name });
      }
      if (fx.state) begun(e, t, boon);
      else say(e, c, 'note', `  ${t.name} is under ${s.name}: ${/^[A-Z][A-Z]/.test(fx.card) ? fx.card[0] : fx.card.charAt(0).toLowerCase()}${fx.card.slice(1)}.`, { detail: { target: t.id } });
      if (fx.moves) readPrey(e, c, t, s.name);
      if (fx.acts) playActs(e, c, { ...s, acts: fx.acts });
    }
    if (fx.condition && !fx.escapes && C.apply(t, {
      name: fx.condition, source: c.id, until: 'save-ends', saveAbility: ability, saveDc: numbers.dc, spell: s.name, from: typeOf(c), ...(marks.hindered === t.id ? { harder: true          } : {}),
      ...(fx.worsens ? { worsens: fx.worsens } : {}), ...(fx.wakes ? { wakes: true          } : {}),
    })) say(e, c, 'note', `  ${t.name} is ${fx.condition}.`, { detail: { target: t.id } });
    if (s.concentration) c.concentration?.targets.push(t.id);
  }
  // Vines that miss their hold wither, and the spell with them.
  if (fx.saveNow && s.concentration) letGo(e, s.name, c.id);
}

/** What effects do at the start or end of their holder's turn: harm, temporary hit points, the save to be rid of one. */
export function effectsOnTurn(e           , c           , at                 )       {
  for (const b of [...(c.boons ?? [])]) {
    if (c.hp <= 0) return;
    if (!c.boons .includes(b)) continue;
    if (b.wrap && at === 'start') { c.boons = c.boons .filter(x => x !== b); giveTemp(e, c, b.wrap, b.spell); continue; }
    const each = b.gives?.eachTurn;
    if (each?.at === at) {
      if (b.temp !== undefined) giveTemp(e, c, b.temp, b.spell);
      if (each.dice) harm(e, c, c, b.spell, rollAll(e, [{ ...each.dice, bonus: 0, type: each.dice.type  }]));
    }
    if (b.later && at === 'end' && c.hp > 0) {
      c.boons = c.boons .filter(x => x !== b);
      harm(e, c, c, b.spell, rollAll(e, b.later));
      continue;
    }
    if (b.save?.at !== at || c.hp <= 0) continue;
    const from = b.save.unseen && e.combatants.find(x => x.id === b.source);
    if (from && from.hp > 0 && from.position && c.position && bodySees(e.map, c        , from        , e.objects)) continue;
    const r = rollSave(e.rng, c, b.save.ability, b.save.dc, [], false, [], false, b.save.harder);
    say(e, c, 'note', `${c.name} ${r.success ? 'shakes off' : 'is still under'} ${b.spell} (${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${b.save.dc}).`,
      { roll: r.automatic ? undefined : r.roll, detail: { target: c.id } });
    if (r.success) {
      endBoon(e, c, b);
      letGo(e, b.spell, b.source);
      // What held them does not take them again in the same breath.
      for (const z of e.zones) if (z.holdsOne && z.spell === b.spell && z.casterId === b.source) z.lastSaved[c.id] = turnStamp(e);
    }
    else if (b.again) harm(e, c, c, b.spell, rollAll(e, b.again));
  }
  if (at === 'start') return;
  // Counted at the end of the holder's turns, and only what was there when this one ended.
  for (const b of [...(c.boons ?? [])]) {
    if (b.turns === undefined) continue;
    if (b.turns > 1) b.turns--;
    else { endBoon(e, c, b); letGo(e, b.spell, b.source); }
  }
}

/** Hurt, some of what is on them is saved against again: a hold on somebody's mind. */
export function saveWhenHurt(e           , t           )       {
  for (const b of (t.boons ?? []).filter(x => x.save?.at === 'hurt')) {
    if (t.hp <= 0) return;
    const r = rollSave(e.rng, t, b.save .ability, b.save .dc, [], false, b.holds ? [b.holds] : [], false, b.save .harder);
    say(e, t, 'note', `  ${t.name} ${r.success ? 'comes to their senses' : 'is still under'} ${r.success ? `(${b.spell}; ` : `${b.spell} (`}${r.automatic ? 'auto-fail' : r.roll.total} vs DC ${b.save .dc}).`,
      { roll: r.automatic ? undefined : r.roll, detail: { target: t.id } });
    if (r.success) { endBoon(e, t, b); letGo(e, b.spell, b.source); }
  }
}

/** A spell that has somebody do its caster's will is let go of once it holds nobody. */
export function letGoOfNobody(e           )       {
  for (const c of e.combatants) if (c.concentration && ruleOf(c.concentration.spell)?.gives?.order) letGo(e, c.concentration.spell, c.id);
}

/** Effects that last only until their caster's next turn. */
export function lapseFor(e           , source           )       {
  for (const t of e.combatants) {
    // One that holds them in a condition lets go of that too.
    for (const b of (t.boons ?? []).filter(x => x.untilSource && x.holds && x.source === source.id)) endBoon(e, t, b);
    if (t.boons?.some(b => b.untilSource && b.source === source.id)) t.boons = t.boons.filter(b => !(b.untilSource && b.source === source.id));
  }
}

/** They have attacked, dealt damage or cast a spell, and are plain to see again. */
export function showSelf(e           , c           , of = c.boons?.filter(b => b.breaks) ?? [])       {
  for (const b of of) endBoon(e, c, b);
}

/** Once an attack roll is made: what was good for one is spent, and what it ran into is told. */
export function afterAttack(e           , attacker           )       {
  showSelf(e, attacker);
  if (attacker.boons?.some(b => b.once)) attacker.boons = attacker.boons.filter(b => !b.once);
  const back = attacker.struckBack;
  if (!back) return;
  delete attacker.struckBack;
  if (back.images !== undefined) {
    say(e, attacker, 'note', `  ${back.spell}: an image takes the hit and is gone${back.images ? `, ${back.images} left` : ', the last one'}.`, { detail: { target: back.by } });
    return;
  }
  say(e, attacker, 'note', back.amount
    ? `  ${back.spell}: ${attacker.name} takes ${back.amount} back. ${attacker.name}: ${attacker.hp}/${attacker.maxHp}.`
    : `  ${back.spell}: ${attacker.name} fails to go for them, and the attack is lost.`,
  { detail: { target: attacker.id, damage: back.amount } });
  if (back.amount > 0) checkConcentration(e, attacker, back.amount);
  if (attacker.hp <= 0) markDown(e, attacker);
}

/**
 * Sanctuary against a spell with no attack roll: those of `targets` whose ward
 * the caster gets past. Areas do not come here.
 */
export function pastWards(e           , c           , targets             )              {
  return targets.filter(t => {
    const ward = t.side !== c.side && t.boons?.find(b => b.gives?.warded);
    if (!ward || rollSave(e.rng, c, ward.gives .warded , ward.dc ).success) return true;
    say(e, c, 'miss', `  ${ward.spell}: ${c.name} cannot bring themself to harm ${t.name}.`, { detail: { target: t.id } });
    return false;
  });
}

