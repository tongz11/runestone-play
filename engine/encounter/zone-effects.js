// Lingering-area runtime (D33): creating a zone from a cast (`placeZone`), and
// everything that happens to one afterwards -- who is standing in it, whose
// turn it catches, and redrawing an aura around its anchor every intent. The
// zone data structure itself (Zone, triggersFromText, tickZones, ...) lives in
// zones.ts; this module is the Encounter-coupled half that acts on it.
import { areaCells, resolveSaveEffect } from '../saves.js?v=my4ofzn0';
import { areaOf, isSelfCentred, saveEffectFor } from '../spells.js?v=my4ofzn0';
import {
  movementEffectsFromText, newZoneId, obscuresFromText, roundsForDuration, triggersAnything, triggersFromText,
} from '../zones.js?v=my4ofzn0';
                                        
import { occupiedCells, sightCell } from '../grid.js?v=my4ofzn0';
                                                    
import { byId, checkConcentration, legendaryRescue, markDown, say } from './shared.js?v=my4ofzn0';
                                                 

/**
 * An area that outlives the casting leaves a zone behind (zones.ts). Nothing
 * mechanical hangs off it yet -- walking into a Web triggers no save -- so the
 * zone records that plainly rather than implying an effect it does not apply.
 */
export function placeZone(
  e           , c           , s     , cells          , at       , castAt        ,
)              {
  const rounds = roundsForDuration(s.duration);
  if (rounds === 0) return null;                // instantaneous: nothing lingers
  if (!s.concentration && rounds === null) return null;

  const text = Array.isArray(s.description) ? s.description.join(' ') : String(s.description ?? '');
  const area = areaOf(s);
  const aura = isSelfCentred(s);
  const trigger = triggersFromText(text);
  const effect = saveEffectFor(s, c, castAt);
  const movement = movementEffectsFromText(text);

  // D32/D33: an aura's caster designates their whole side unaffected, taken at
  // the moment of casting so that reinforcements are not quietly covered.
  const designates = aura
    || /designate creatures to be unaffected|creatures of your choice|you can force/i.test(text);
  const exempt = designates
    ? e.combatants.filter(x => x.side === c.side).map(x => x.id)
    : [c.id];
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
    difficultTerrain: movement.difficultTerrain,
    slowsOthers: movement.slowsOthers,
    ...(obscuresFromText(text) ? { obscures: true } : {}),
  };
  e.zones.push(zone);

  say(e, c, 'note',
    `  The ${s.name} lingers${s.concentration ? ' while ' + c.name + ' concentrates' : ''}.`);
  if (zone.obscures) say(e, c, 'note', '  Nobody sees into it, out of it or through it from more than 5 feet away.');
  if (!zone.ongoingEffect && !zone.obscures) {
    // D9: an area that will sit there doing nothing says so up front.
    say(e, c, 'unimplemented',
      `  This build does not apply ${s.name} to anyone entering it later.`);
  }
  return zone;
}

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
  if (z.exempt.includes(victim.id)) return;
  if (z.lastSaved[victim.id] === turnStamp(e)) return;
  z.lastSaved[victim.id] = turnStamp(e);

  const caster = e.combatants.find(x => x.id === z.casterId) ?? victim;
  for (const r of resolveSaveEffect(e.rng, z.effect, [victim])) {
    if (z.effect.sure) {
      say(e, caster, 'damage', `  ${z.spell} ${why}: ${victim.name} takes ${r.applied}. ${victim.name}: ${victim.hp}/${victim.maxHp}.`, { detail: { target: victim.id, damage: r.applied, zone: z.id } });
      if (r.applied > 0) checkConcentration(e, victim, r.applied);
      if (victim.hp <= 0) markDown(e, victim);
      continue;
    }
    const saved = legendaryRescue(e, victim, r) || r.save.success;
    const bits = [`${victim.name} ${saved ? 'succeeds' : 'fails'}`];
    if (r.applied) bits.push(`takes ${r.applied}`);
    if (r.conditionsApplied.length && !saved) bits.push(`is ${r.conditionsApplied.join(' and ')}`);
    say(e, caster, saved ? 'miss' : 'damage',
      `  ${z.spell} ${why}: ${bits.join(', ')} `
      + `(${r.save.automatic ? 'auto-fail' : r.save.roll.total} vs DC ${z.effect.dc}). `
      + `${victim.name}: ${victim.hp}/${victim.maxHp}.`,
      { roll: r.save.automatic ? undefined : r.save.roll,
        detail: { target: victim.id, damage: r.applied, zone: z.id } });
    if (r.applied > 0) checkConcentration(e, victim, r.applied);
    if (victim.hp <= 0) markDown(e, victim);
  }
}

/** Everyone a zone would act on right now, in initiative order for stable logs. */
const victimsIn = (e           , z      )              =>
  e.order.map(id => byId(e, id)).filter(c => c.hp > 0 && inZone(e, z, c));

/** A creature has just finished moving: anything it walked into acts on it. */
export function zonesEntered(e           , mover           , from       )       {
  for (const z of e.zones) {
    if (!z.trigger.onEnter) continue;
    if (inZone(e, z, mover, from)) continue;     // it was already inside
    if (!inZone(e, z, mover)) continue;
    triggerZone(e, z, mover, 'catches them as they enter');
  }
}

/** The turn of `c` is beginning or ending inside some area. */
export function zonesOnTurn(e           , c           , phase                 )       {
  for (const z of e.zones) {
    const wants = phase === 'start' ? z.trigger.onTurnStart : z.trigger.onTurnEnd;
    if (!wants || !inZone(e, z, c)) continue;
    triggerZone(e, z, c, phase === 'start' ? 'catches them as their turn begins'
      : 'catches them as their turn ends');
  }
}
