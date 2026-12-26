/**
 * Where creatures take up position (D115): the cover each one is standing
 * behind, and the way everybody runs in to their places when a fight opens.
 * Both are only for show. Nothing here rolls, spends movement or changes the
 * encounter; what cover is worth stays `coverFor`'s to say.
 */
import {
  canStand, costMap, creatureDistance, enterCost, groundLevel, idx, inBounds, jumpsIn, occupancyOf, pathTo, terrainAt, xy,
             
} from '../grid.js?v=my4ofzn0';
                                             
                                                 
import { coverFor } from './targeting.js?v=my4ofzn0';

                          
                                                                                   
                       
                                                                               
                
                                                                                              
                     
 

const living = (e           , c           ) => c.hp > 0 && Boolean(c.position);
/** Whoever is like this is in no state to press up against a wall. */
const UPSET = new Set(['prone', 'unconscious', 'paralyzed', 'petrified', 'stunned', 'restrained', 'grappled', 'incapacitated']);

/** What stands on a square to hide behind, seen from `level`: 'high', 'low' or nothing. */
function screen(e           , x        , y        , level        )                        {
  if (!inBounds(e.map, x, y)) return null;
  const i = idx(e.map, x, y), t = terrainAt(e.map, i), rise = groundLevel(e.map, { x, y }) - level;
  if (t.height === 'full') return 'high';   // a wall stands however low the ground drawn under it
  if (rise < 0) return null;
  if (t.cover === 'total' || t.cover === 'three-quarters' || rise >= 2) return 'high';
  const thing = e.objects.some(o => o.blocks && !o.broken && x >= o.position.x && y >= o.position.y && x < o.position.x + o.footprint && y < o.position.y + o.footprint);
  return t.cover === 'half' || thing || rise === 1 ? 'low' : null;
}

/** What `c` is sheltering behind from the nearest enemy it has cover from, or null in the open or toe to toe with one. */
export function shelterOf(e           , c           )                 {
  if (!living(e, c) || c.footprint !== 1 || c.band || c.conditions.some(k => UPSET.has(k.name.toLowerCase()))) return null;
  const foes = e.combatants.filter(f => f.side !== c.side && living(e, f)).map(f => ({ f, far: creatureDistance(c, f, e.map) })).sort((a, b) => a.far - b.far);
  if (!foes.length || foes[0].far <= 5) return null;
  const { x, y } = c.position , level = groundLevel(e.map, c.position );
  for (const { f } of foes) {
    if (coverFor(e, f, c) === 'none') continue;
    const mid = (f.footprint - 1) / 2, tx = f.position .x + mid - x, ty = f.position .y + mid - y, far = Math.hypot(tx, ty);
    let best                 = null, most = 0.6;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const what = screen(e, x + dx, y + dy, level);
      if (!what) continue;
      // Squarely between them counts most, then a straight side over a corner.
      const fit = (dx * tx + dy * ty) / far / Math.hypot(dx, dy) + (dx && dy ? 0 : 0.12);
      if (fit <= most) continue;
      const past = dx && dy ? [{ x: dx, y: 0 }, { x: 0, y: dy }] : [{ x: -dy, y: dx }, { x: dy, y: -dx }];
      // Round a corner one looks along its open side; past a wall, whichever end is nearer the enemy.
      const open = past.filter(p => (dx && dy ? !screen(e, x + p.x, y + p.y, level)
        : screen(e, x + p.x, y + p.y, level) !== 'high' && screen(e, x + dx + p.x, y + dy + p.y, level) !== 'high'));
      open.sort((a, b) => (b.x * tx + b.y * ty) - (a.x * tx + a.y * ty));
      best = { x: dx, y: dy, high: what === 'high', peek: open[0] ?? null };
      most = fit;
    }
    if (best) return best;
  }
  return null;
}

/** How far back a creature starts its run, in feet of walking. */
const RUN_UP = { least: 15, most: 35 };

/**
 * How everybody comes in when a fight opens: for each creature the squares from
 * where it starts running to its place, both included. It comes from behind its
 * own side, over ground it could walk; somebody with no room to is left out, and
 * is simply there.
 */
export function openingRoutes(e           )                                   {
  const out                                   = [], taken = new Set        (), things = occupancyOf(e.map, [], e.objects);
  const middle = (side        ) => {
    const all = e.combatants.filter(c => c.side === side && living(e, c));
    return all.length ? { x: all.reduce((s, c) => s + c.position .x, 0) / all.length, y: all.reduce((s, c) => s + c.position .y, 0) / all.length } : null;
  };
  for (const c of e.combatants) {
    const foes = living(e, c) ? middle(c.side === 'party' ? 'enemy' : 'party') : null;
    if (!foes) continue;
    const at = c.position , away = { x: at.x - foes.x, y: at.y - foes.y }, far = Math.hypot(away.x, away.y) || 1;
    const field = costMap(e.map, at, RUN_UP.most, c, things);
    let best                 = null, most = -Infinity;
    for (let i = 0; i < field.cost.length; i++) {
      if (!(field.cost[i] >= RUN_UP.least) || !Number.isFinite(field.cost[i]) || taken.has(i)) continue;
      // Straight behind it is best: they come on side by side, not out of the corners.
      const cell = xy(e.map, i), ox = cell.x - at.x, oy = cell.y - at.y, back = (ox * away.x + oy * away.y) / far, astray = Math.abs(ox * away.y - oy * away.x) / far;
      const worth = back - 0.5 * astray + field.cost[i] / 25;
      if (worth <= most || back < -1 || !canStand(e.map, cell, c, things)) continue;
      const path = pathTo(e.map, field, i);
      if (jumpsIn(at, path).length || path.some(p => enterCost(e.map, idx(e.map, p.x, p.y), 'ground') === Infinity)) continue;
      best = [at, ...path].reverse(); most = worth;
    }
    if (!best) continue;
    taken.add(idx(e.map, best[0].x, best[0].y));
    out.push({ id: c.id, route: best.map(p => ({ x: p.x, y: p.y })) });
  }
  return out;
}
