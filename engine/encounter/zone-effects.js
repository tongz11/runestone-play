// Lingering-area runtime (D33): creating a zone from a cast (`placeZone`), and
// everything that happens to one afterwards -- who is standing in it, whose
// turn it catches, and redrawing an aura around its anchor every intent. The
// zone data structure itself (Zone, triggersFromText, tickZones, ...) lives in
// zones.ts; this module is the Encounter-coupled half that acts on it.
import { areaCells, resolveSaveEffect } from '../saves.js?v=mye0g5ha';
                                              
import { ABILITY_KEY, areaOf, damageOf, isSelfCentred, saveEffectFor } from '../spells.js?v=mye0g5ha';
import { kinOf, marksOf, plainDice } from '../alters.js?v=mye0g5ha';
import { ruleOf } from '../effects.js?v=mye0g5ha';
import { numbersFor } from '../magic.js?v=mye0g5ha';
                                              
                                          
import { bestType } from '../effects.js?v=mye0g5ha';
import { spellData } from '../spells.js?v=mye0g5ha';
import { spellHere } from '../content.js?v=mye0g5ha';
import { answerHurt } from './strike-back.js?v=mye0g5ha';
import { harmDone, saveFailed } from './triggers.js?v=mye0g5ha';
import { follow, showSelf } from './effects.js?v=mye0g5ha';
import { pickType, thingOf } from './lasting.js?v=mye0g5ha';
import {
  movementEffectsFromText, newZoneId, NO_TRIGGER, obscuresFromText, roundsForDuration, triggersAnything, triggersFromText,
} from '../zones.js?v=mye0g5ha';
                                        
import { occupiedCells, sightCell } from '../grid.js?v=mye0g5ha';
                                                    
import { byId, checkConcentration, legendaryRescue, markDown, say } from './shared.js?v=mye0g5ha';
                                                 

/**
 * An area that outlives the casting leaves a zone behind (zones.ts). Nothing
 * mechanical hangs off it yet -- walking into a Web triggers no save -- so the
 * zone records that plainly rather than implying an effect it does not apply.
 */
export function placeZone(
  e           , c           , s     , cells          , at       , castAt        ,
  /** What a wall is besides (walls.ts). */
  more                = {},
)              {
  // What effects.json says about the ground it marks, where the spell's words are not enough.
  const rule = ruleOf(s.name)?.zone;
  // Instantaneous growth stays grown for the fight.
  const rounds = roundsForDuration(s.duration) || (rule ? null : 0);
  if (rounds === 0) return null;                // instantaneous: nothing lingers
  if (!s.concentration && rounds === null && !rule) return null;

  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  const area = areaOf(s);
  const aura = isSelfCentred(s);
  const trigger = rule?.on
    ? { onEnter: rule.on.includes('enter'), onTurnStart: rule.on.includes('start'), onTurnEnd: rule.on.includes('end'), onSweep: rule.on.includes('sweep') }
    : triggersFromText(text);
  const effect                    = rule?.damage
    ? {
      ability: ABILITY_KEY[String(s.save).toLowerCase()], dc: numbersFor(c, s.name).dc, onSuccess: 'half', conditions: [],
      damage: [{ count: 0, die: 1, bonus: rule.damage.flat, type: rule.damage.type }], source: c.id, spell: s.name,
    }
    : saveEffectFor(s, c, castAt);
  // What was for the casting's own damage roll is over: dice thrown again, and what one type adds.
  if (effect?.damage) {
    const more = s.damageTypes?.length && kinOf(c) && !rule ? damageOf(s, castAt, c)[0]?.bonus - damageOf(s, castAt, { ...c, traits: undefined })[0]?.bonus : 0;
    effect.damage = plainDice(effect.damage).map((d, i) => (more && !i ? { ...d, bonus: d.bonus - more } : d));
  }
  Object.assign(effect ?? {}, marksOf(s));
  // An element chosen as it comes: the one that gets most out of them.
  if (rule?.thing && effect?.damage && s.damageTypes?.length > 1) {
    const type = pickType(e, c, s.damageTypes                );
    effect.damage = effect.damage.map(d => ({ ...d, type }));
  }
  const movement = movementEffectsFromText(text);

  // D32/D33: an aura's caster designates their whole side unaffected, taken at
  // the moment of casting so that reinforcements are not quietly covered.
  const designates = aura
    || /designate creatures to be unaffected|creatures of your choice|you can force/i.test(text);
  // Overgrowth slows whoever walks in it, the caster too.
  const exempt = designates
    ? e.combatants.filter(x => x.side === c.side).map(x => x.id)
    : rule?.cost || rule?.everybody ? [] : [c.id];
  // One at a time: the last one of the same kind goes.
  const last = rule?.thing && thingOf(e, c, s.name);
  if (last) e.zones.splice(e.zones.indexOf(last), 1);
  const zone       = {
    id: newZoneId(),
    spell: s.name,
    casterId: c.id,
    casterName: c.name,
    side: c.side,
    cells,
    at,
    // An aura hangs on its caster and moves with them (§8.5).
    anchorId: aura ? c.id : undefined,
    radiusFeet: aura ? area?.size : undefined,
    roundsLeft: s.concentration ? null : rounds,
    concentration: Boolean(s.concentration),
    trigger,
    effect,
    exempt,
    lastSaved: {},
    ongoingEffect: Boolean(effect) && triggersAnything(trigger),
    difficultTerrain: Boolean(rule?.cost) || movement.difficultTerrain,
    slowsOthers: movement.slowsOthers,
    ...(rule?.obscures || obscuresFromText(text) ? { obscures: true } : {}),
    ...(rule?.dark ? { dark: true          } : {}),
    ...(rule?.cost ? { moveCost: rule.cost } : {}),
    ...(rule?.gives ? { gives: rule.gives } : {}),
    ...(rule?.pool ? { left: rule.pool } : {}),
    ...(rule?.foesOnly ? { foesOnly: true          } : {}),
    ...(rule?.thing ? { thing: { kind: rule.thing, across: area?.shape === 'around' ? area.across ?? 2 : 1 }, castAt } : {}),
    ...(rule?.bites ? { bites: true          } : {}),
    ...(rule?.holdsOne ? { holdsOne: true          } : {}),
    ...(rule?.adds ? { adds: { count: rule.adds.count + (rule.adds.perSlot ?? 0) * Math.max(0, castAt - s.level), die: rule.adds.die, types: rule.adds.types } } : {}),
    ...more,
  };
  e.zones.push(zone);

  say(e, c, 'note',
    `  The ${s.name} lingers${s.concentration ? ' while ' + c.name + ' concentrates' : ''}.`);
  if (zone.obscures && !zone.wall) say(e, c, 'note', '  Nobody sees into it, out of it or through it from more than 5 feet away.');
  if (rule) say(e, c, 'note', `  ${s.name}: ${ruleOf(s.name) .card}.`);
  if (!zone.ongoingEffect && !zone.obscures && !rule) {
    // D9: an area that will sit there doing nothing says so up front.
    say(e, c, 'unimplemented',
      `  This build does not apply ${s.name} to anyone entering it later.`);
  }
  if (rule?.on?.includes('appear')) for (const t of victimsIn(e, zone)) triggerZone(e, zone, t, 'appears');
  return zone;
}

/** Puts an area somewhere else. Whoever it moves onto meets it, if that is what it does. */
export function moveZone(e           , z      , at       , cells          )       {
  const before = new Set(victimsIn(e, z).map(c => c.id));
  Object.assign(z, { at, cells });
  if (z.trigger.onSweep) for (const t of victimsIn(e, z)) if (!before.has(t.id)) triggerZone(e, z, t, 'moves over them');
}

/** Dice an area adds to its caster's attack rolls against whoever is in it (Conjure Minor Elementals). */
export const zoneDice = (e           , c           , t           )          => e.zones.flatMap(z =>
  (z.adds && z.casterId === c.id && inZone(e, z, t)
    ? [{ name: z.spell, key: `zone/${z.id}`, count: z.adds.count, die: z.adds.die, bonus: 0, type: bestType(z.adds.types, t) }] : []));

/** What stands guard bites one enemy by it as its caster's turn begins: the one nearest to falling. */
export function guardsBite(e           , c           )       {
  for (const z of e.zones.filter(x => x.bites && x.casterId === c.id)) {
    const t = victimsIn(e, z).filter(x => x.side !== z.side).sort((a, b) => a.hp - b.hp)[0];
    if (t) triggerZone(e, z, t, 'bites');
  }
}

/** Whoever is under this area's hold just now. */
const holding = (e           , z      )          => e.combatants.some(t => t.hp > 0 && t.boons?.some(b => b.holds && b.spell === z.spell && b.source === z.casterId));

/**
 * Redraw every aura around whoever is carrying it. Cheap -- one small disc per
 * zone -- and doing it after every intent means the board is never showing an
 * aura a step behind the creature it belongs to.
 */
export function refreshEmanations(e           )       {
  for (const z of e.zones) {
    if (!z.anchorId || !z.radiusFeet) continue;
    const anchor = e.combatants.find(x => x.id === z.anchorId);
    if (!anchor?.position || anchor.hp <= 0) continue;

    const before = new Set(victimsIn(e, z).map(c => c.id));
    z.cells = areaCells(e.map, { shape: 'emanation', size: z.radiusFeet }, sightCell(anchor));
    z.at = { ...anchor.position };

    // "whenever the Emanation enters a creature's space" -- the aura moved onto
    // somebody who was not in it a moment ago.
    if (!z.trigger.onSweep) continue;
    for (const victim of victimsIn(e, z)) {
      if (before.has(victim.id)) continue;
      triggerZone(e, z, victim, 'sweeps over them');
    }
  }
}

/** Which cells a creature stands on, for testing overlap with an area (D22). */
const cellsUnder = (e           , c           , at        )           =>
  occupiedCells(e.map, at ?? c.position , c.footprint);

/** Whether any part of a creature is inside a zone. */
function inZone(e           , z      , c           , at        )          {
  if (!c.position && !at) return false;
  const covered = new Set(z.cells);
  return cellsUnder(e, c, at).some(i => covered.has(i));
}

/**
 * A stamp that changes on every turn, so "only once per turn" can be enforced.
 * An aura sweeping onto a creature during the caster's turn and that creature
 * later ending its own turn inside it are two different turns, and RAW is two
 * saving throws.
 */
export const turnStamp = (e           )         => e.round * 1000 + e.turnIndex;

/**
 * Make one creature face a lingering area (D33).
 *
 * Silently does nothing for a creature designated unaffected, already down, or
 * one this zone has already caught this turn.
 */
function triggerZone(e           , z      , victim           , why        )       {
  if (!z.effect || victim.hp <= 0 || !victim.position) return;
  if (z.exempt.includes(victim.id) || (z.foesOnly && victim.side === z.side) || !e.zones.includes(z)) return;
  if (z.lastSaved[victim.id] === turnStamp(e)) return;
  if (z.holdsOne && holding(e, z)) return;
  z.lastSaved[victim.id] = turnStamp(e);

  const caster = e.combatants.find(x => x.id === z.casterId) ?? victim;
  const by = caster === victim ? undefined : caster, harmed = (z.effect.damage ?? []).map(d => d.type);
  const s = spellHere(z.spell) ? spellData(z.spell) : null, made = { by: z.casterId, name: z.spell, art: !s || Boolean(s.art), level: s?.level ?? 0, school: s?.school, lists: s?.classes ?? [] };
  for (const r of resolveSaveEffect(e.rng, z.effect, [victim])) {
    if (z.effect.sure) {
      say(e, caster, 'damage', `  ${z.spell} ${why}: ${victim.name} takes ${r.applied}. ${victim.name}: ${victim.hp}/${victim.maxHp}.`, { detail: { target: victim.id, damage: r.applied, zone: z.id } });
      if (r.applied > 0) checkConcentration(e, victim, r.applied);
      if (victim.hp <= 0) markDown(e, victim, by);
      if (z.wall) answerHurt(e, victim, by, r.applied, { types: harmed });
      else if (by) harmDone(e, by, victim, r.applied, { types: harmed, by: made });
      continue;
    }
    const saved = legendaryRescue(e, victim, r) || r.save.success;
    const bits = [`${victim.name} ${saved ? 'succeeds' : 'fails'}`];
    if (r.applied) bits.push(`takes ${r.applied}`);
    if (r.conditionsApplied.length && !saved) bits.push(`is ${r.conditionsApplied.join(' and ')}`);
    say(e, caster, saved ? 'miss' : 'damage',
      `  ${z.spell} ${why}: ${bits.join(', ')} `
      + `(${r.save.spared ? 'spared' : r.save.automatic ? 'auto-fail' : r.save.roll.total} vs DC ${z.effect.dc}). `
      + `${victim.name}: ${victim.hp}/${victim.maxHp}.`,
      { roll: r.save.automatic ? undefined : r.save.roll,
        detail: { target: victim.id, damage: r.applied, zone: z.id } });
    if (r.applied > 0) checkConcentration(e, victim, r.applied);
    if (victim.hp <= 0) markDown(e, victim, by);
    if (by && r.applied > 0) showSelf(e, by);
    if (z.wall) answerHurt(e, victim, by, r.applied, { types: harmed });
    else if (by && !z.thing) harmDone(e, by, victim, r.applied, { types: harmed, by: made });
    if (!saved) saveFailed(e, victim, by, z.spell);
    if (z.thing) {
      if (!saved && ruleOf(z.spell)?.follows === 'fail') follow(e, caster, victim, spellData(z.spell), z.castAt );
      answerHurt(e, victim, caster, r.applied, { types: harmed });
    }
    if (z.left !== undefined && (z.left -= r.applied) <= 0) {
      e.zones.splice(e.zones.indexOf(z), 1);
      say(e, caster, 'note', `The ${z.spell} has dealt all it can, and vanishes.`, { detail: { zone: z.id } });
    }
  }
}

/** One creature an area runs into, whether it is in its squares or not. */
export const catchOne = (e           , z      , t           , why        )       => triggerZone(e, z, t, why);

/** Puts on whoever stands wholly inside an area what it changes, and takes it off whoever has left (Silence). */
export function refreshZoneBoons(e           )       {
  const marked = e.zones.filter(z => z.gives);
  for (const c of e.combatants) {
    if (!marked.length && !c.boons?.some(b => b.zone)) continue;
    const inside = c.position ? marked.filter(z => cellsUnder(e, c).every(i => z.cells.includes(i))) : [];
    const kept = (c.boons ?? []).filter(b => !b.zone || inside.some(z => z.id === b.zone));
    for (const z of inside) {
      if (!kept.some(b => b.zone === z.id)) kept.push({ spell: z.spell, source: z.casterId, appliesTo: [], gives: structuredClone(z.gives ), zone: z.id });
    }
    c.boons = kept;
  }
}

/** Everyone a zone would act on right now, in initiative order for stable logs. */
export const victimsIn = (e           , z      )              =>
  e.order.map(id => byId(e, id)).filter(c => c.hp > 0 && inZone(e, z, c));

/** A creature has just finished moving: anything it walked into acts on it. */
export function zonesEntered(e           , mover           , from       )       {
  for (const z of [...e.zones]) {
    if (!z.trigger.onEnter) continue;
    if (inZone(e, z, mover, from)) continue;     // it was already inside
    if (!inZone(e, z, mover)) continue;
    triggerZone(e, z, mover, 'catches them as they enter');
  }
}

/** The turn of `c` is beginning or ending inside some area. */
export function zonesOnTurn(e           , c           , phase                 )       {
  for (const z of [...e.zones]) {
    const wants = phase === 'start' ? z.trigger.onTurnStart : z.trigger.onTurnEnd;
    if (!wants || !(inZone(e, z, c) || (phase === 'end' && z.hot && cellsUnder(e, c).some(i => z.hot .includes(i))))) continue;
    triggerZone(e, z, c, phase === 'start' ? 'catches them as their turn begins'
      : 'catches them as their turn ends');
  }
}
