// A creature in the shape of a beast, in the fight (D129, 3e): what it takes to change,
// where the new body fits, and what ends it. What a form changes is in forms.ts.
//
// A bigger body needs room: its squares have to take in the one its owner stands on, as
// the rules have it appear where they are. Where there is none the change is refused
// before anything is spent, and `shapeProblem` says why.
import * as C from '../conditions.js?v=mydz9lb8';
import { monster } from '../content.js?v=mydz9lb8';
import { takeOff, takeOn } from '../forms.js?v=mydz9lb8';
import { flySpeed } from '../effects.js?v=mydz9lb8';
import { canStand, speedOf } from '../grid.js?v=mydz9lb8';
import { FOOTPRINT } from '../types.js?v=mydz9lb8';
                                                                  
                                                 
import { giveTemp, say, spiral } from './shared.js?v=mydz9lb8';
import { occupancy } from './targeting.js?v=mydz9lb8';

/** Where a body of this many squares can be, taking in where they are now: the top left of it, the nearest first. */
function roomFor(e           , c           , footprint        , speed                    )               {
  if (!c.position) return null;
  const body = { ...c, footprint, speed }, more = footprint - c.footprint, occ = occupancy(e);
  const steps = Array.from({ length: Math.abs(more) + 1 }, (_, i) => (more > 0 ? -i : i));
  for (const dy of steps) for (const dx of steps) {
    const at = { x: c.position.x + dx, y: c.position.y + dy };
    if (canStand(e.map, at, body, occ)) return at;
  }
  return null;
}

/** Why they cannot take this shape just now, or null. */
export function shapeProblem(e           , c           , name        )                {
  if (!c.forms?.includes(name)) return `${c.name} does not know the shape of ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
  const m = monster(name), size = (m.size ?? 'medium')                ;
  return roomFor(e, c, FOOTPRINT[size] ?? 1, m.speed) ? null : `no room for a ${size} ${name} here`;
}

/** The first of their shapes there is room for: what they take if nobody says which. */
export const usualShape = (e           , c           )                => (c.forms ?? []).find(f => !shapeProblem(e, c, f)) ?? null;

/** A body with other legs: what was left to walk goes up or down with the Speed, and no attack is left from the old one. */
function changed(e           , c           , before        )       {
  if (e.turn.id !== c.id) return;
  e.turn.movementRemaining = Math.max(0, e.turn.movementRemaining + speedOf(c, e.zones, e.map) - before);
  e.turn.attacksRemaining = 0;
  e.turn.lightSwing = false;
  delete e.turn.struck;
}

export function takeShape(e           , c           , name        )       {
  const m = monster(name), before = speedOf(c, e.zones, e.map);
  const at = roomFor(e, c, FOOTPRINT[(m.size ?? 'medium')                ] ?? 1, m.speed);
  takeOn(c, name);
  if (at) c.position = at;
  changed(e, c, before);
  say(e, c, 'note', `  ${c.name} takes the shape of a ${name}: AC ${c.ac}, ${speedOf(c, e.zones, e.map)} feet.`, { detail: { target: c.id, shape: name } });
  giveTemp(e, c, (c.level ?? 1) * (c.wilder?.temp ?? 1), name);
}

export function leaveShape(e           , c           )       {
  if (!c.shape) return;
  const was = c.shape.name, before = speedOf(c, e.zones, e.map), own = c.shape.was;
  const at = roomFor(e, c, own.footprint ?? 1, own.speed );
  takeOff(c);
  if (at) c.position = at;
  else if (c.position) {
    // Nowhere under the beast to stand, as over a chasm it flew across: the nearest place there is.
    const occ = occupancy(e);
    for (const p of spiral(e.map, c.position)) if (canStand(e.map, p, c, occ)) { c.position = p; break; }
  }
  if (e.over && !flySpeed(c)) c.band = 0;
  changed(e, c, before);
  say(e, c, 'note', `  ${c.name} is no longer a ${was}.`, { detail: { target: c.id, shape: null } });
}

/** Nobody stays a beast who cannot act, or once the fight is over. */
export function endShapes(e           )       {
  for (const c of e.combatants) if (c.shape && (e.over || c.hp <= 0 || !C.canAct(c))) leaveShape(e, c);
}
