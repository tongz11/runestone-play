// Moving a creature that did not choose to move: a Push, a blast, a hook on a
// chain. One place decides where the ground lets it go and when it goes over an
// edge, whatever did the pushing.
import { CELL_FEET, canStand, groundLevel, idx, inBounds, occupiedCells, terrainAt } from '../grid.js?v=my4ofzn0';
                                            
                                                                  
import { occupancy } from './targeting.js?v=my4ofzn0';
                                                 

export const SIZE_ORDER                 = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

/** Nothing bigger than Large is moved by a weapon or a flask. */
export const tooBig = (c           )          => SIZE_ORDER.indexOf(c.size) > SIZE_ORDER.indexOf('large');

/**
 * Shove a creature directly away from a point, as far as the distance allows
 * and the ground permits. A negative distance pulls it towards the point, and
 * stops beside it.
 *
 * Stepped one cell at a time rather than teleported the full distance: a push
 * that would end inside a wall stops at the wall instead of failing outright,
 * which is both the rule and the more legible outcome on the board.
 *
 * Rising ground stops it like a wall. A ledge does not: past one of 10 ft or
 * more the shove ends and the fall begins (`fell`, in feet, D100).
 *
 * `into` is set when a push was stopped short: by a creature, or by something solid (D116).
 */
export function shove(e           , from       , target           , feet        )                                                                               {
  if (!target.position) return { moved: 0, fell: 0 };
  const way = Math.sign(feet);
  let dx = 0, dy = 0;
  const aim = () => {
    dx = way * Math.sign(target.position .x - from.x);
    dy = way * Math.sign(target.position .y - from.y);
  };
  aim();

  const occ = occupancy(e);
  let moved = 0, into                                 ;
  for (let step = 0; step < Math.floor(Math.abs(feet) / CELL_FEET); step++) {
    // Away keeps its first direction. Towards has to go on looking, or it would slide past on a slant.
    if (way < 0) aim();
    if (dx === 0 && dy === 0) break;
    const next = { x: target.position.x + dx, y: target.position.y + dy };
    if (overTheEdge(e, target, next, occ)) { target.position = next; return { moved: moved + CELL_FEET, fell: 0, swept: true }; }
    if (!canStand(e.map, next, target, occ)) { if (way > 0) into = inTheWay(e, target, next); break; }
    const drop = groundLevel(e.map, target.position, target.footprint) - groundLevel(e.map, next, target.footprint);
    if (drop < 0) { if (way > 0) into = 'solid'; break; }
    target.position = next;
    moved += CELL_FEET;
    if (drop >= DEADLY && !target.speed.fly) return { moved, fell: 0, swept: true };
    if (drop >= 2) return { moved, fell: target.band > 0 ? 0 : drop * CELL_FEET };
  }
  return { moved, fell: 0, into };
}

/** A fall this far, in levels, is the end of anybody but a hero or a boss (D117). */
const DEADLY = 4;

/** A square that takes whoever is thrown into it: a gorge, or fast water. */
export function sweeps(m           , i        )          {
  const { height } = terrainAt(m, i);
  return height === 'chasm' || (height === 'water' && Boolean(m.torrent));
}

/** Whether one more step puts the whole of somebody where there is nothing to stand on. Swimmers and flyers do not mind. */
function overTheEdge(e           , t           , next       , occ                              )          {
  if (t.speed.fly || t.speed.swim || t.band > 0) return false;
  for (let dy = 0; dy < t.footprint; dy++) for (let dx = 0; dx < t.footprint; dx++) {
    if (!inBounds(e.map, next.x + dx, next.y + dy) || !sweeps(e.map, idx(e.map, next.x + dx, next.y + dy))) return false;
  }
  // A bridge is not the water under it, and nobody is swept through somebody else.
  return groundLevel(e.map, next) <= groundLevel(e.map, t.position , t.footprint) && !occupiedCells(e.map, next, t.footprint).some(i => occ.byCell.has(i) && occ.byCell.get(i) !== t.id);
}

/** What a push would come to, without anybody being pushed: for a card to say, and for the computer player to want. */
export function foreseen(e           , from       , target           , feet        )                           {
  if (tooBig(target)) return { moved: 0, fell: 0 };
  return shove(e, from, { ...target }, feet);
}

function inTheWay(e           , target           , next       )                      {
  const cells = new Set(occupiedCells(e.map, next, target.footprint));
  return e.combatants.find(x => x !== target && x.position && x.hp > 0 && occupiedCells(e.map, x.position, x.footprint).some(i => cells.has(i))) ?? 'solid';
}
